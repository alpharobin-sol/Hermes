import Decimal from 'decimal.js';
import { PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  unpackAccount,
} from '@solana/spl-token';
import { solanaNetwork } from '../config/runtime';
import { getRoute, HERMES_ROUTES, RouteConfig } from '../registry/routes';
import { connection } from './rates';
import { heldTokenValue, holdsToken } from './cross-token';
import { compileMarked, markInstruction, markOn, fitsPacket } from './hermes-mark';
import { usdPrice } from './usd-price';
import { DepositError, SimulationError } from './errors';

/**
 * Claim links: gift a position to anyone with a link (owner's ask, 19 Dec 2026, after Gloam's claim links).
 *
 * The sender's browser makes a one-time wallet, the link wallet, and keeps its key in the link after the `#`, which a
 * browser never sends to a server. Hermes only ever sees the link wallet's public address. Two transactions, both
 * built here, both carrying Hermes's mark so DefiLlama counts them (services/hermes-mark.ts):
 *
 * - The gift: the sender's wallet moves the tokens into the link wallet's token account and sends it a little SOL to
 *   pay for the claim. The sender signs.
 * - The claim: the link wallet moves everything it holds into the claimer's wallet, opens the claimer's token account
 *   if it has none, closes its own and sends its SOL on. The link wallet signs, in the claimer's browser, so the
 *   claimer needs no SOL. The same claim to the sender's own wallet takes a gift back.
 *
 * Only tokens that are a Hermes position can be gifted: staking tokens and Jupiter Lend's jl tokens, which keep
 * earning while they wait. A Kamino, Project 0 or vault position sits in the sender's own protocol account and can't
 * move. Hermes never holds the funds: until the claim they sit in a wallet whose key only the link carries.
 */

// The most one link may carry in beta, in dollars at the price when built
export const CLAIM_LINK_CAP_USD = Number(process.env.CLAIM_LINK_CAP_USD) > 0 ? Number(process.env.CLAIM_LINK_CAP_USD) : 250;
const FEE_LAMPORTS = 5_000; // one signature, no priority fee: the claim is a plain transfer
const TOKEN_ACCOUNT_BYTES = 165;

export interface Giftable {
  route: RouteConfig;
  mint: PublicKey;
  decimals: number;
  symbol: string;
}

/** The routes whose position is a token in the wallet, and so can be gifted */
export function giftableRoutes(): Giftable[] {
  return HERMES_ROUTES.filter((route) => holdsToken(route) && route.receipt && route.receipt.mint).map((route) => ({
    route,
    mint: new PublicKey(route.receipt!.mint),
    decimals: route.receipt!.decimals,
    symbol: route.receipt!.symbol,
  }));
}

function assertMainnet() {
  if (solanaNetwork() !== 'mainnet-beta') throw new DepositError('Claim links work on mainnet only.', 400);
}

async function tokenProgramOf(mint: PublicKey): Promise<PublicKey> {
  const program = (await programsFor([mint])).get(mint.toBase58());
  if (!program) throw new DepositError('That token could not be read on chain. Try again shortly.', 503);
  return program;
}

async function rentFor(bytes: number): Promise<number> {
  return connection.getMinimumBalanceForRentExemption(bytes);
}

/** What a position's tokens are worth in its route's own token, and in dollars */
async function valueOf(g: Giftable, amount: Decimal): Promise<{ inRouteToken: Decimal; usd: number | null }> {
  const inRouteToken = amount.mul(await heldTokenValue(g.route));
  const price = (await usdPrice(g.route.token))?.price ?? null;
  return { inRouteToken, usd: price !== null ? inRouteToken.mul(price).toNumber() : null };
}

export interface GiftBuild {
  transaction: string; // base64, for the sender to sign
  routeId: string;
  symbol: string;
  amount: string; // in the position's token
  value: string; // in the route's own token
  valueToken: string;
  usd: number | null;
  fundingSol: string; // SOL the link wallet gets to pay for the claim
  lastValidBlockHeight: number;
}

/**
 * The gift: `amount` of a position's token from the sender's wallet to the link wallet, and the SOL its claim needs
 */
export async function buildGift(request: { sender: string; link: string; routeId: string; amount?: string | number; all?: boolean }): Promise<GiftBuild> {
  assertMainnet();
  const sender = new PublicKey(request.sender);
  const link = new PublicKey(request.link);
  if (sender.equals(link)) throw new DepositError('The link wallet must be new.', 400);
  const g = giftableRoutes().find((x) => x.route.id === request.routeId);
  if (!g) throw new DepositError('Only a staking token or a Jupiter Lend position can be gifted.', 400);

  // The link wallet must be new: nothing in it yet, so a claim moves only this gift
  const existing = await connection.getAccountInfo(link);
  if (existing) throw new DepositError('That link wallet is already in use. Make a new link.', 409);

  const program = await tokenProgramOf(g.mint);
  const from = getAssociatedTokenAddressSync(g.mint, sender, true, program);
  const fromInfo = await connection.getAccountInfo(from);
  if (!fromInfo) throw new DepositError(`This wallet holds no ${g.symbol}.`, 400);
  const held = unpackAccount(from, fromInfo, program).amount;
  const unit = new Decimal(10).pow(g.decimals);
  const raw = request.all ? held : BigInt(new Decimal(request.amount ?? 0).mul(unit).floor().toFixed(0));
  if (raw <= 0n) throw new DepositError('Enter an amount to gift.', 400);
  if (raw > held) throw new DepositError(`This wallet holds ${new Decimal(held.toString()).div(unit).toFixed()} ${g.symbol}.`, 400);

  const amount = new Decimal(raw.toString()).div(unit);
  const { inRouteToken, usd } = await valueOf(g, amount);
  // The cap needs a price: without one the gift waits, rather than go out unchecked
  if (usd === null) throw new DepositError('Hermes couldn\'t price this gift just now. Try again in a minute.', 503);
  if (usd > CLAIM_LINK_CAP_USD)
    throw new DepositError(`A claim link carries up to $${CLAIM_LINK_CAP_USD} while in beta. This one is about $${usd.toFixed(2)}.`, 400);

  // What the claim needs: its fee, and the claimer's token account if they have none. The link wallet's own token
  // account closes in the claim and its rent goes to the claimer too.
  const accountRent = await rentFor(TOKEN_ACCOUNT_BYTES);
  const funding = FEE_LAMPORTS + accountRent;

  const linkAccount = getAssociatedTokenAddressSync(g.mint, link, true, program);
  const instructions: TransactionInstruction[] = [
    createAssociatedTokenAccountIdempotentInstruction(sender, linkAccount, link, g.mint, program),
    createTransferCheckedInstruction(from, g.mint, linkAccount, sender, raw, g.decimals, [], program),
    SystemProgram.transfer({ fromPubkey: sender, toPubkey: link, lamports: funding }),
  ];
  // Taking the whole position closes the sender's emptied account, its rent back, like a full withdrawal
  if (raw === held) instructions.push(createCloseAccountInstruction(from, sender, sender, [], program));

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const transaction = compileMarked({ payer: sender, recentBlockhash: blockhash, instructions });
  const simulated = await connection.simulateTransaction(transaction, { sigVerify: false, replaceRecentBlockhash: true });
  if (simulated.value.err) {
    const lacksSol = JSON.stringify(simulated.value.err).includes('InsufficientFundsForRent') || (simulated.value.logs ?? []).some((l) => /insufficient lamports/i.test(l));
    throw new SimulationError(
      lacksSol
        ? `Your wallet needs about ${((funding + accountRent + FEE_LAMPORTS) / 1e9).toFixed(4)} SOL for the link's accounts and the claim's fee.`
        : 'The gift failed in simulation. Nothing has moved.'
    );
  }
  return {
    transaction: Buffer.from(transaction.serialize()).toString('base64'),
    routeId: g.route.id,
    symbol: g.symbol,
    amount: amount.toFixed(),
    value: inRouteToken.toDecimalPlaces(6).toFixed(),
    valueToken: g.route.token,
    usd,
    fundingSol: new Decimal(funding).div(1e9).toFixed(),
    lastValidBlockHeight,
  };
}

export interface LinkContents {
  status: 'ready' | 'empty' | 'unknown';
  holdings: {
    routeId: string;
    routeName: string;
    symbol: string;
    amount: string;
    value: string;
    valueToken: string;
    usd: number | null;
    apy: number | null;
  }[];
}

interface LinkAccount {
  address: PublicKey;
  program: PublicKey;
  mint: PublicKey;
  amount: bigint;
  lamports: number;
  g: Giftable | undefined;
}

// Each giftable mint's token program, read once: staking tokens and jl tokens are classic SPL tokens today, but a
// mint's owner says for sure
const mintPrograms = new Map<string, PublicKey>();

async function programsFor(mints: PublicKey[]): Promise<Map<string, PublicKey>> {
  const missing = mints.filter((m) => !mintPrograms.has(m.toBase58()));
  if (missing.length) {
    const infos = await connection.getMultipleAccountsInfo(missing);
    infos.forEach((info, i) => {
      if (info && (info.owner.equals(TOKEN_PROGRAM_ID) || info.owner.equals(TOKEN_2022_PROGRAM_ID))) mintPrograms.set(missing[i].toBase58(), info.owner);
    });
  }
  return mintPrograms;
}

/**
 * The link wallet's token account for each giftable mint, read by address: the link wallet only ever holds the gift's
 * associated token account, and public RPCs refuse a search of an owner's accounts
 */
async function linkAccounts(link: PublicKey): Promise<LinkAccount[]> {
  const giftable = giftableRoutes();
  const programs = await programsFor(giftable.map((g) => g.mint));
  const candidates = giftable
    .filter((g) => programs.has(g.mint.toBase58()))
    .map((g) => {
      const program = programs.get(g.mint.toBase58())!;
      return { g, program, address: getAssociatedTokenAddressSync(g.mint, link, true, program) };
    });
  const infos = await connection.getMultipleAccountsInfo(candidates.map((c) => c.address));
  const found: LinkAccount[] = [];
  infos.forEach((info, i) => {
    if (!info) return;
    const c = candidates[i];
    const parsed = unpackAccount(c.address, info, c.program);
    found.push({ address: c.address, program: c.program, mint: parsed.mint, amount: parsed.amount, lamports: info.lamports, g: c.g });
  });
  return found;
}

/** What a link holds, read from the chain by the link wallet's public address */
export async function linkContents(linkAddress: string, apyOf: (routeId: string) => number | null): Promise<LinkContents> {
  assertMainnet();
  const link = new PublicKey(linkAddress);
  const accounts = (await linkAccounts(link)).filter((a) => a.amount > 0n && a.g);
  if (!accounts.length) return { status: 'empty', holdings: [] };
  const holdings = await Promise.all(
    accounts.map(async (a) => {
      const amount = new Decimal(a.amount.toString()).div(new Decimal(10).pow(a.g!.decimals));
      const { inRouteToken, usd } = await valueOf(a.g!, amount).catch(() => ({ inRouteToken: new Decimal(0), usd: null }));
      return {
        routeId: a.g!.route.id,
        routeName: a.g!.route.name,
        symbol: a.g!.symbol,
        amount: amount.toFixed(),
        value: inRouteToken.toDecimalPlaces(6).toFixed(),
        valueToken: a.g!.route.token,
        usd,
        apy: apyOf(a.g!.route.id),
      };
    })
  );
  return { status: 'ready', holdings };
}

export interface ClaimBuild {
  transaction: string; // base64, for the link wallet to sign in the claimer's browser
  routeId: string;
  symbol: string;
  amount: string;
  value: string; // in the route's own token
  valueToken: string;
  reclaim: boolean;
  lastValidBlockHeight: number;
}

/**
 * The claim: everything the link wallet holds to the claimer, its own accounts closed and its SOL sent on. The link
 * wallet pays the fee, so the claimer needs no SOL.
 */
export async function buildClaim(request: { link: string; recipient: string }): Promise<ClaimBuild> {
  assertMainnet();
  const link = new PublicKey(request.link);
  const recipient = new PublicKey(request.recipient);
  if (link.equals(recipient)) throw new DepositError('Claim into your own wallet.', 400);
  const accounts = await linkAccounts(link);
  const gifts = accounts.filter((a) => a.amount > 0n && a.g);
  if (!gifts.length) throw new DepositError('This link has already been claimed, or it holds nothing Hermes can claim.', 410);
  if (gifts.length > 1) throw new DepositError('This link holds more than one position. Make a new link for each gift.', 400);
  const gift = gifts[0];
  const g = gift.g!;

  const linkLamports = await connection.getBalance(link, 'confirmed');
  const to = getAssociatedTokenAddressSync(gift.mint, recipient, true, gift.program);
  const toExists = !!(await connection.getAccountInfo(to));
  const accountRent = await rentFor(TOKEN_ACCOUNT_BYTES);
  // What reaches the claimer as SOL: what the link wallet holds, plus its token accounts' rent as they close, less
  // the fee and the claimer's new token account
  const closing = accounts.reduce((sum, a) => sum + a.lamports, 0);
  const sweep = linkLamports + closing - FEE_LAMPORTS - (toExists ? 0 : accountRent);
  if (sweep < 0) throw new DepositError('This link lacks the SOL to pay for its claim. Ask the sender to make a new one.', 400);

  const instructions: TransactionInstruction[] = [];
  if (!toExists) instructions.push(createAssociatedTokenAccountIdempotentInstruction(link, to, recipient, gift.mint, gift.program));
  instructions.push(createTransferCheckedInstruction(gift.address, gift.mint, to, link, gift.amount, g.decimals, [], gift.program));
  // Close every token account of the link wallet: the gift's, now empty, and any empty one left behind
  for (const a of accounts) {
    if (a.address.equals(gift.address) || a.amount === 0n) instructions.push(createCloseAccountInstruction(a.address, link, link, [], a.program));
  }
  // Hermes's mark, before the link wallet's SOL leaves it (services/hermes-mark.ts)
  if (markOn()) instructions.push(markInstruction(link));
  if (sweep > 0) instructions.push(SystemProgram.transfer({ fromPubkey: link, toPubkey: recipient, lamports: sweep }));

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const compile = (ixs: TransactionInstruction[]) =>
    new VersionedTransaction(new TransactionMessage({ payerKey: link, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message());
  let transaction = compile(instructions);
  if (!fitsPacket(transaction)) throw new DepositError('This claim is too large to send. Contact Hermes.', 500);
  const simulated = await connection.simulateTransaction(transaction, { sigVerify: false, replaceRecentBlockhash: true });
  if (simulated.value.err) {
    // Without the mark, in case a node refuses a transfer of 0 from the link wallet; the mark is never worth a failed claim
    const unmarked = instructions.filter((ix) => !ix.keys.some((k) => k.pubkey.toBase58() === 'HermesAgg11111111111111111111111111111111111'));
    const retry = compile(unmarked);
    const second = await connection.simulateTransaction(retry, { sigVerify: false, replaceRecentBlockhash: true });
    if (second.value.err) throw new SimulationError('The claim failed in simulation. Nothing has moved. Try again shortly.');
    transaction = retry;
  }
  const amount = new Decimal(gift.amount.toString()).div(new Decimal(10).pow(g.decimals));
  const { inRouteToken } = await valueOf(g, amount).catch(() => ({ inRouteToken: new Decimal(0) }));
  return {
    transaction: Buffer.from(transaction.serialize()).toString('base64'),
    routeId: g.route.id,
    symbol: g.symbol,
    amount: amount.toFixed(),
    value: inRouteToken.toDecimalPlaces(6).toFixed(),
    valueToken: g.route.token,
    reclaim: false,
    lastValidBlockHeight,
  };
}

export function routeName(routeId: string): string | null {
  return getRoute(routeId)?.name ?? null;
}
