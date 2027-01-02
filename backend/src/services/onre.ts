import Decimal from 'decimal.js';
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  VersionedTransaction,
} from '@solana/web3.js';
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { logger } from '../utils/logger';
import { TOKENS, TokenInfo } from '../registry/routes';
import { depositBudgetInstructions } from './compute-budget';
import { compileMarked, firstMarked, fitsPacket } from './hermes-mark';
import { DepositError, SimulationError } from './errors';
import { tokenAmount } from './jupiter-lend-deposit';

/**
 * OnRe ONyc (mainnet only), built from OnRe's own Anchor program and its published IDL (onre-finance/onre-sol,
 * target/idl/onreapp.json; accounts and seeds from programs/onreapp). OnRe publishes no TypeScript SDK, so Hermes builds
 * the one instruction itself, the way it builds Hastra's and Project 0's.
 *
 * A deposit is `take_offer_permissionless_v2` on OnRe's USDC → ONyc offer: USDC in, ONyc minted at the offer's price
 * (NAV), into the wallet. The offer must allow permissionless execution and not be disabled: the program checks no
 * wallet, no approval signature and no KYC on this path (checked in its code and on chain, 28 Dec 2026). The instruction
 * has no minimum out, so Hermes reads the price first and checks the simulation's ONyc against it.
 *
 * ONyc comes out by selling it on Jupiter. OnRe's own redemption is a request its backend fulfils later, so Hermes
 * doesn't use it.
 */

export const ONRE_PROGRAM = new PublicKey('onreuGhHHgVzMWSkj2oQDLDtvvGvoepBPkqyaubFcwe');
export const ONYC: TokenInfo = { symbol: 'ONyc', mint: '5Y8NV33Vv7WbnLfq3zBcKSdYPrk7g2KoiQoe7M2tcxp5', decimals: 9 };

// Measured on mainnet, 28 Dec 2026: 185k compute units, its ONyc account opened by the program
const ONRE_COMPUTE_UNITS = 240_000;
// The offer's price moves each second by its APR; the simulation may land a moment after the quote
const PRICE_SLACK = 0.002;

const pda = (...seeds: (string | PublicKey)[]) =>
  PublicKey.findProgramAddressSync(seeds.map((seed) => (typeof seed === 'string' ? Buffer.from(seed) : seed.toBuffer())), ONRE_PROGRAM)[0];
const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);
const vault = (kind: string) => pda('configurable_vault', kind);

const USDC_MINT = new PublicKey(TOKENS.USDC.mint);
const ONYC_MINT = new PublicKey(ONYC.mint);
const STATE = pda('state');
export const ONRE_OFFER = pda('offer', USDC_MINT, ONYC_MINT);
export const ONRE_MARKET_STATS = pda('market_stats');
const OFFER_VAULT_AUTHORITY = pda('offer_vault_authority');
const PERMISSIONLESS_AUTHORITY = pda('permissionless-1');
const REDEMPTION_OFFER = pda('redemption_offer', ONYC_MINT, USDC_MINT);
const REDEMPTION_VAULT_AUTHORITY = pda('redemption_offer_vault_authority');
const OFFER_PROCEEDS = vault('offer_proceeds');
const PERMISSIONLESS_FEE = vault('permissionless_offer_fee');
const RESERVE_AUTHORITY = pda('reserve_vault_authority');
const MANAGEMENT_FEE = vault('management_fee');
const PERFORMANCE_FEE = vault('performance_fee');
// OnRe's redemption vault: the USDC that pays requests and instant sales back
export const ONRE_REDEMPTION_USDC = ata(USDC_MINT, REDEMPTION_VAULT_AUTHORITY);

// Offer (zero copy, after the discriminator): two mints, 10 pricing vectors of 40 bytes, then fee u16, bump, flags
const OFFER_FLAGS = 8 + 64 + 10 * 40;

export interface OnreState {
  nav: number; // USDC per ONyc, OnRe's market stats
  apy: number; // OnRe's own APY, from the offer's APR
  supply: number; // ONyc in circulation
  tvl: number; // USD
  updatedAt: number; // ms
  open: boolean; // the USDC offer takes permissionless deposits
  feeBps: number; // its permissionless fee
  redemptionUsdc: number; // USDC in OnRe's redemption vault
}

/** OnRe's MarketStats account (apy u64 scale 1e6, supply u64, nav u64 scale 1e9, nav_adjustment i64, tvl u64 scale 1e9,
 * last_updated_at i64) and the USDC offer's flags. */
export async function readOnre(connection: Connection): Promise<OnreState> {
  const [stats, offer, redemption] = await connection.getMultipleAccountsInfo([ONRE_MARKET_STATS, ONRE_OFFER, ONRE_REDEMPTION_USDC]);
  if (!stats || stats.data.length < 56 || !offer || offer.data.length < OFFER_FLAGS + 8) throw new Error('OnRe accounts unavailable');
  const d = stats.data.subarray(8);
  const nav = Number(d.readBigUInt64LE(16)) / 1e9;
  if (!(nav > 0)) throw new Error('OnRe has no NAV');
  const flags = offer.data;
  return {
    apy: Number(d.readBigUInt64LE(0)) / 1e6,
    supply: Number(d.readBigUInt64LE(8)) / 10 ** ONYC.decimals,
    nav,
    tvl: Number(d.readBigUInt64LE(32)) / 1e9,
    updatedAt: Number(d.readBigInt64LE(40)) * 1000,
    feeBps: flags.readUInt16LE(OFFER_FLAGS),
    open: flags[OFFER_FLAGS + 3] === 0 && flags[OFFER_FLAGS + 4] === 1 && flags[OFFER_FLAGS + 5] === 0,
    redemptionUsdc: Number(tokenAmount(redemption?.data)) / 10 ** TOKENS.USDC.decimals,
  };
}

// ONyc a deposit mints at a price, in base units, fee taken first
export function onycFor(state: Pick<OnreState, 'nav' | 'feeBps'>, usdcRaw: bigint): bigint {
  const afterFee = (usdcRaw * BigInt(10_000 - state.feeBps)) / 10_000n;
  return BigInt(new Decimal(afterFee.toString()).mul(10 ** (ONYC.decimals - TOKENS.USDC.decimals)).div(state.nav).floor().toFixed(0));
}

export function onreDepositInstruction(usdcRaw: bigint, user: PublicKey): TransactionInstruction {
  const w = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: true });
  const r = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });
  const data = Buffer.alloc(16);
  Buffer.from([250, 180, 68, 89, 124, 124, 31, 250]).copy(data);
  data.writeBigUInt64LE(usdcRaw, 8);
  return new TransactionInstruction({
    programId: ONRE_PROGRAM,
    data,
    keys: [
      w(ONRE_OFFER),
      r(STATE),
      r(OFFER_VAULT_AUTHORITY),
      w(ata(USDC_MINT, OFFER_VAULT_AUTHORITY)),
      w(ata(ONYC_MINT, OFFER_VAULT_AUTHORITY)),
      r(PERMISSIONLESS_AUTHORITY),
      w(ata(USDC_MINT, PERMISSIONLESS_AUTHORITY)),
      w(ata(ONYC_MINT, PERMISSIONLESS_AUTHORITY)),
      w(USDC_MINT),
      r(TOKEN_PROGRAM_ID),
      w(ONYC_MINT),
      r(TOKEN_PROGRAM_ID),
      w(ata(USDC_MINT, user)),
      w(ata(ONYC_MINT, user)),
      r(REDEMPTION_OFFER),
      r(REDEMPTION_VAULT_AUTHORITY),
      w(ONRE_REDEMPTION_USDC),
      w(OFFER_PROCEEDS),
      w(ata(USDC_MINT, OFFER_PROCEEDS)),
      w(PERMISSIONLESS_FEE),
      w(ata(USDC_MINT, PERMISSIONLESS_FEE)),
      r(pda('mint_authority')),
      // buffer accrual accounts
      w(pda('buffer_state')),
      w(ata(ONYC_MINT, RESERVE_AUTHORITY)),
      w(ata(ONYC_MINT, MANAGEMENT_FEE)),
      w(ata(ONYC_MINT, PERFORMANCE_FEE)),
      w(ONRE_MARKET_STATS),
      r(pda('circ_supply_excl_balance')),
      { pubkey: user, isSigner: true, isWritable: true },
      r(ASSOCIATED_TOKEN_PROGRAM_ID),
      r(SystemProgram.programId),
      // the main offer, the same USDC offer (State.main_offer, read 28 Dec 2026)
      r(ONRE_OFFER),
    ],
  });
}

function describeOnreError(err: unknown, logs: string[]): string {
  const text = `${JSON.stringify(err)} ${logs.join(' ')}`;
  if (/insufficient lamports|no record of a prior credit/i.test(text)) return 'Not enough SOL. Keep SOL for network fees and the one-time token account rent.';
  if (/KillSwitch|Disabled|Permissionless/i.test(text)) return 'OnRe has paused deposits into ONyc. Try again later.';
  if (/frozen|0x11\b/i.test(text)) return 'A token account in this wallet is frozen, so the deposit cannot go through.';
  if (/insufficient funds|0x1\b/i.test(text)) return 'Insufficient USDC balance for this deposit.';
  return 'OnRe rejected this deposit in simulation. Try a smaller amount or try again shortly.';
}

export interface OnreDepositPlan {
  transaction: VersionedTransaction;
  lastValidBlockHeight: number;
  outAmount: string; // ONyc minted in simulation, UI units
}

export async function buildOnreDeposit(connection: Connection, usdcRaw: bigint, user: PublicKey): Promise<OnreDepositPlan> {
  const usdc = ata(USDC_MINT, user);
  const onyc = ata(ONYC_MINT, user);
  const [state, usdcInfo, onycInfo] = await Promise.all([readOnre(connection), connection.getAccountInfo(usdc), connection.getAccountInfo(onyc)]);
  if (!state.open) throw new DepositError('OnRe has paused deposits into ONyc. Try again later.', 503);
  if (tokenAmount(usdcInfo?.data) < usdcRaw) throw new DepositError('Insufficient USDC balance for this deposit.', 422);
  const expected = onycFor(state, usdcRaw);
  if (expected <= 0n) throw new DepositError('This amount is too small to mint any ONyc.', 422);

  const budget = await depositBudgetInstructions(connection, [onyc, ONRE_OFFER], ONRE_COMPUTE_UNITS);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  // Without a priority fee (the compute limit alone) when only then it fits, or only then it carries Hermes's mark
  const transaction = firstMarked([
    () => compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [...budget, onreDepositInstruction(usdcRaw, user)] }),
    () =>
      compileMarked({
        payer: user,
        recentBlockhash: blockhash,
        instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: ONRE_COMPUTE_UNITS }), onreDepositInstruction(usdcRaw, user)],
      }),
  ]);
  if (!fitsPacket(transaction)) throw new DepositError('This deposit is too large to send. Contact Hermes.', 500);

  // Simulate: exactly the deposit leaves, and no less ONyc lands than OnRe's price gives (the instruction has no minimum)
  const simulation = await connection.simulateTransaction(transaction, {
    sigVerify: false,
    accounts: { encoding: 'base64', addresses: [onyc.toBase58(), usdc.toBase58()] },
  });
  if (simulation.value.err) {
    const logs = simulation.value.logs ?? [];
    logger.warn(`OnRe ONyc deposit failed simulation: ${JSON.stringify(simulation.value.err)} ${logs.slice(-4).join(' | ')}`);
    throw new SimulationError(describeOnreError(simulation.value.err, logs), 422);
  }
  const [onycAfter, usdcAfter] = simulation.value.accounts ?? [];
  const minted = onycAfter ? tokenAmount(Buffer.from(onycAfter.data[0], 'base64')) - tokenAmount(onycInfo?.data) : 0n;
  const spent = usdcAfter ? tokenAmount(usdcInfo?.data) - tokenAmount(Buffer.from(usdcAfter.data[0], 'base64')) : -1n;
  const floor = BigInt(new Decimal(expected.toString()).mul(1 - PRICE_SLACK).floor().toFixed(0));
  if (spent !== usdcRaw || minted < floor) {
    logger.warn(`OnRe ONyc deposit refused: spent ${spent} of ${usdcRaw}, minted ${minted} against ${expected}`);
    throw new SimulationError('OnRe would mint less ONyc than its price gives. Nothing has moved. Try again shortly.', 422);
  }
  return { transaction, lastValidBlockHeight, outAmount: new Decimal(minted.toString()).div(10 ** ONYC.decimals).toFixed() };
}

// ONyc a deposit would mint, in UI units, at OnRe's NAV
export async function quoteOnreDeposit(connection: Connection, usdcRaw: bigint): Promise<string> {
  const state = await readOnre(connection);
  if (!state.open) throw new DepositError('OnRe has paused deposits into ONyc. Try again later.', 503);
  return new Decimal(onycFor(state, usdcRaw).toString()).div(10 ** ONYC.decimals).toFixed();
}
