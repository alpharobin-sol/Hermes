import Decimal from 'decimal.js';
import axios from 'axios';
import {
  AddressLookupTableAccount,
  Connection,
  PublicKey,
  TransactionInstruction,
  VersionedTransaction,
} from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { Keypair } from '@solana/web3.js';
import { address, makeProvider, USD_STAR_MINT, USD_STAR_VAULT, USDC_MINT, VAULT_PROGRAM_IDS, VaultClient } from '@perena/vault-sdk';
import { logger } from '../utils/logger';
import { TOKENS, TokenInfo } from '../registry/routes';
import { budgetInstructions, priorityFeeMicroLamports } from './compute-budget';
import { compileMarked } from './hermes-mark';
import { DepositError, SimulationError } from './errors';

/**
 * Perena USD* (mainnet only), built with Perena's own vault SDK (@perena/vault-sdk, published by Perena's team).
 *
 * USD* is the share of Perena's USD* vault (program save8RQV…, vault ECJGrTZ6…): USDC goes in at the vault's share price
 * (`execute_deposit`, no mint fee today) and comes out at it (`execute_withdraw`, a 0.05% burn fee today). The vault pays
 * out from the USDC it holds and, past that, from its supply-only Kamino and Marginfi positions, which the SDK routes
 * through in the same transaction. USD* sits in the wallet. Its yield comes from where Perena puts the USDC: delta-neutral
 * positions on exchanges, lending and tokenized assets, so most of what backs it is off chain and Hermes can't check it.
 *
 * Jupiter's market for USD* held about $1,800 on 30 Dec 2026, so Hermes never sells USD* there: it always exits through
 * the vault.
 */

export const PERENA_PROGRAM = new PublicKey(VAULT_PROGRAM_IDS.prod);
export const PERENA_VAULT = new PublicKey(USD_STAR_VAULT);
export const USD_STAR: TokenInfo = { symbol: 'USD*', mint: USD_STAR_MINT, decimals: 6 };
const PERENA_API = process.env.PERENA_API_URL || 'https://api.perena.org';

// Measured on mainnet, 30 Dec 2026: a deposit 75,868 compute units, a withdrawal from the vault's own USDC 53,230
const DEPOSIT_UNITS = 140_000;
const WITHDRAW_UNITS = 400_000; // a withdrawal routed through Kamino or Marginfi takes more

let client: VaultClient | null = null;
function vaultClient(connection: Connection): VaultClient {
  // The SDK wants a payer for its provider; it never signs here: Hermes only builds instructions for the user's wallet
  if (!client) client = new VaultClient(makeProvider(connection, Keypair.generate()), address(PERENA_PROGRAM.toBase58()));
  return client;
}

export interface PerenaState {
  price: number; // USDC per USD*, from the vault's own accounting on chain
  apy: number; // in percent, from the vault's share price on chain
  apyDays: number | null; // how far back it looks. null: Perena's own 7-day APY, when the vault has no older price
  supply: number; // USD* in existence
  burnFeeBps: number;
  mintFeeBps: number;
  cash: number; // USDC the vault holds itself: what can leave at once
}

let last: { at: number; state: PerenaState } | null = null;

const DAY_S = 24 * 60 * 60;

/**
 * The APY the vault's share price earned since an older price the vault keeps on chain (its anchors, set a week apart),
 * compounded over a year, in percent. Null when neither is at least a week old.
 */
export function apyFromAnchors(
  price: number,
  nowS: number,
  anchors: { price: number; at: number }[]
): { apy: number; days: number } | null {
  const anchor = anchors
    .filter((a) => a.price > 0.5 && a.price < 10 && nowS - a.at >= 7 * DAY_S && nowS - a.at <= 30 * DAY_S)
    .sort((a, b) => b.at - a.at)[0];
  if (!anchor) return null;
  const days = (nowS - anchor.at) / DAY_S;
  return { apy: (Math.pow(price / anchor.price, 365 / days) - 1) * 100, days };
}

/**
 * USD*'s price, APY, supply and fees, all read on chain from Perena's vault and its mint. A failed read throws: Perena's
 * API never stands in for the price, since it can sit a unit off the vault's and read as a fall that never happened.
 */
export async function readPerena(connection: Connection): Promise<PerenaState> {
  if (last && Date.now() - last.at < 30_000) return last.state;
  const cashAccount = getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), PERENA_VAULT, true);
  const [mint, vault, cash] = await Promise.all([
    connection.getAccountInfo(new PublicKey(USD_STAR.mint)),
    vaultClient(connection).account.fetchVault(address(PERENA_VAULT.toBase58())),
    connection.getAccountInfo(cashAccount),
  ]);
  // The share price it mints and burns at, in USDC with 6 decimals
  const price = Number((vault as any)?.accounting?.mintSharePrice?.toString?.() ?? NaN) / 1e6;
  if (!(price > 0.5 && price < 10)) throw new Error(`unexpected USD* price ${price}`);
  // a mint's supply is the u64 at byte 36 (PublicNode refuses getTokenSupply without a token)
  const supply = mint ? Number(mint.data.readBigUInt64LE(36)) / 10 ** USD_STAR.decimals : 0;
  if (!(supply > 0)) throw new Error("USD*'s mint couldn't be read");

  const kept = (vault as any)?.config?.apy?.maxApyAnchor;
  const anchor = (p: unknown, at: unknown) => ({ price: Number(String(p ?? NaN)) / 1e6, at: Number(String(at ?? NaN)) });
  const measured = apyFromAnchors(price, Date.now() / 1000, [
    anchor(kept?.sharePrice, kept?.timestamp),
    anchor(kept?.previousSharePrice, kept?.previousTimestamp),
  ]);
  const apy = measured?.apy ?? Number((await axios.get(`${PERENA_API}/api/usdstar/apy`, { timeout: 10_000 })).data?.apy);
  if (!Number.isFinite(apy)) throw new Error(`unexpected USD* APY ${apy}`);

  const fees = (vault as any)?.config?.fees ?? {};
  const state: PerenaState = {
    price,
    apy,
    apyDays: measured?.days ?? null,
    supply,
    burnFeeBps: Number(fees.burnFeeBps ?? 0),
    mintFeeBps: Number(fees.mintFeeBps ?? 0),
    cash: cash && cash.data.length >= 72 ? Number(cash.data.readBigUInt64LE(64)) / 1e6 : 0,
  };
  last = { at: Date.now(), state };
  return state;
}

// The SDK builds @solana/kit instructions: role 0 readonly, 1 writable, 2 readonly signer, 3 writable signer
function toWeb3(ix: any): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programAddress),
    data: Buffer.from(ix.data ?? []),
    keys: (ix.accounts ?? []).map((a: any) => ({ pubkey: new PublicKey(a.address), isSigner: a.role >= 2, isWritable: a.role === 1 || a.role === 3 })),
  });
}

async function tables(connection: Connection, addresses: readonly string[] | undefined): Promise<AddressLookupTableAccount[]> {
  const out: AddressLookupTableAccount[] = [];
  for (const a of addresses ?? []) {
    const r = await connection.getAddressLookupTable(new PublicKey(a));
    if (r.value) out.push(r.value);
  }
  return out;
}

const PROGRAMS_ALLOWED = new Set([
  PERENA_PROGRAM.toBase58(),
  'ComputeBudget111111111111111111111111111111',
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
  '11111111111111111111111111111111',
]);

// Accept only the vault program, token programs and ATA creation, with the user as the only signer
function checkInstructions(ixs: TransactionInstruction[], user: PublicKey) {
  for (const ix of ixs) {
    if (!PROGRAMS_ALLOWED.has(ix.programId.toBase58())) throw new DepositError(`Perena's SDK returned an unexpected program (${ix.programId.toBase58()}).`, 502);
    for (const key of ix.keys) if (key.isSigner && !key.pubkey.equals(user)) throw new DepositError("Perena's SDK asked for another signer.", 502);
  }
}

export interface PerenaPlan {
  transaction: VersionedTransaction;
  lastValidBlockHeight: number;
  instructions: TransactionInstruction[];
  tables: AddressLookupTableAccount[];
  outAmount: string; // what the simulation shows landing in the wallet, in UI units
}

function describe(err: unknown, logs: string[], what: 'deposit' | 'withdrawal'): string {
  const text = `${JSON.stringify(err)} ${logs.join(' ')}`;
  if (/insufficient lamports|no record of a prior credit/i.test(text)) return 'Not enough SOL. Keep a little SOL for network fees and the one-time token account rent.';
  if (/insufficient funds|0x1\b/i.test(text)) return what === 'deposit' ? 'Insufficient USDC balance for this deposit.' : 'Insufficient USD* for this withdrawal.';
  if (/circuit|breaker|paused|Paused/i.test(text)) return `Perena has paused ${what === 'deposit' ? 'deposits' : 'withdrawals'} for now. Try again later.`;
  if (/tvl|TvlLimit|limit/i.test(text)) return 'Perena\'s vault is full right now. Try a smaller amount or try later.';
  if (/stale|Stale/i.test(text)) return "Perena's price is being updated. Try again in a few minutes.";
  return what === 'deposit'
    ? 'Perena rejected this deposit in simulation. Try a smaller amount or try again shortly.'
    : "Perena can't pay this out right now. Try a smaller amount or try later.";
}

async function assemble(
  connection: Connection,
  user: PublicKey,
  plan: { instructions: any[]; lookupTables?: readonly string[] },
  units: number,
  what: 'deposit' | 'withdrawal',
  lands: TokenInfo
): Promise<PerenaPlan> {
  const ixs = plan.instructions.map(toWeb3);
  checkInstructions(ixs, user);
  const luts = await tables(connection, plan.lookupTables);
  const budget = budgetInstructions(units, await priorityFeeMicroLamports(connection, [PERENA_VAULT]));
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const transaction = compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [...budget, ...ixs], lookupTables: luts });
  if (transaction.serialize().length > 1232) throw new DepositError(`This ${what} is too large for one transaction. Try a smaller amount.`, 422);
  const account = getAssociatedTokenAddressSync(new PublicKey(lands.mint), user, true);
  // PublicNode refuses getTokenAccountBalance without a token, so read the account itself (amount at byte 64)
  const held = await connection.getAccountInfo(account);
  const before = held && held.data.length >= 72 ? held.data.readBigUInt64LE(64) : 0n;
  const simulation = await connection.simulateTransaction(transaction, {
    sigVerify: false,
    replaceRecentBlockhash: true,
    accounts: { encoding: 'base64', addresses: [account.toBase58()] },
  });
  if (simulation.value.err) {
    const logs = simulation.value.logs ?? [];
    logger.warn(`Perena ${what} simulation failed: ${JSON.stringify(simulation.value.err)} ${logs.slice(-4).join(' | ')}`);
    throw new SimulationError(describe(simulation.value.err, logs, what));
  }
  const data = simulation.value.accounts?.[0]?.data?.[0];
  const after = data ? Buffer.from(data, 'base64').readBigUInt64LE(64) : 0n;
  const received = after - before;
  if (received <= 0n) throw new SimulationError(`Perena's ${what} would land nothing in this wallet.`);
  return {
    transaction,
    lastValidBlockHeight,
    instructions: ixs,
    tables: luts,
    outAmount: new Decimal(received.toString()).div(new Decimal(10).pow(lands.decimals)).toFixed(),
  };
}

/** USDC into USD*, at the vault's share price, checked against Perena's price by simulation. */
export async function buildPerenaDeposit(connection: Connection, usdcRaw: bigint, user: PublicKey): Promise<PerenaPlan> {
  const state = await readPerena(connection);
  const plan = await vaultClient(connection).tx.executeDeposit.getTx({
    user: address(user.toBase58()),
    vault: address(PERENA_VAULT.toBase58()),
    assetMint: address(USDC_MINT),
    shareMint: address(USD_STAR.mint),
    amount: usdcRaw,
  });
  const built = await assemble(connection, user, plan as any, DEPOSIT_UNITS, 'deposit', USD_STAR);
  // At the vault's price, less its mint fee, with 0.5% for the price moving between Perena's API and the chain
  const expected = new Decimal(usdcRaw.toString()).div(1e6).div(state.price).mul(1 - state.mintFeeBps / 10_000);
  if (new Decimal(built.outAmount).lt(expected.mul(0.995))) {
    throw new SimulationError(`Perena's vault would mint ${built.outAmount} USD* where its price gives ${expected.toFixed(6)}. Nothing was built.`);
  }
  return built;
}

/** USD* back into USDC through the vault, at its share price less its burn fee. */
export async function buildPerenaWithdraw(connection: Connection, sharesRaw: bigint, user: PublicKey): Promise<PerenaPlan> {
  const state = await readPerena(connection);
  const plan = await vaultClient(connection).tx.executeWithdraw.getTx({
    user: address(user.toBase58()),
    vault: address(PERENA_VAULT.toBase58()),
    assetMint: address(USDC_MINT),
    shareMint: address(USD_STAR.mint),
    shareAmount: sharesRaw,
  });
  const built = await assemble(connection, user, plan as any, WITHDRAW_UNITS, 'withdrawal', TOKENS.USDC);
  const expected = new Decimal(sharesRaw.toString()).div(1e6).mul(state.price).mul(1 - state.burnFeeBps / 10_000);
  if (new Decimal(built.outAmount).lt(expected.mul(0.995))) {
    throw new SimulationError(`Perena's vault would pay ${built.outAmount} USDC where its price gives ${expected.toFixed(6)}. Nothing was built.`);
  }
  return built;
}

/** What a USDC deposit mints, at Perena's price (the build then checks it by simulation). */
export async function quotePerenaDeposit(connection: Connection, usdcRaw: bigint): Promise<string> {
  const state = await readPerena(connection);
  return new Decimal(usdcRaw.toString())
    .div(1e6)
    .div(state.price)
    .mul(1 - state.mintFeeBps / 10_000)
    .toDecimalPlaces(6, Decimal.ROUND_DOWN)
    .toFixed();
}

/** Where every USD* mint and burn passes, for its supply history (services/supply-history.ts) */
export const PERENA_SUPPLY = {
  routeId: 'perena-usd-star',
  mint: USD_STAR.mint,
  decimals: USD_STAR.decimals,
  account: PERENA_VAULT.toBase58(),
};
