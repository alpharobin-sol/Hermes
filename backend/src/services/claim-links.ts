import Decimal from 'decimal.js';
import { Connection, PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createTransferCheckedInstruction,
  createSyncNativeInstruction,
  getAssociatedTokenAddressSync,
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  unpackAccount,
} from '@solana/spl-token';
import { solanaNetwork } from '../config/runtime';
import { getRoute, HERMES_ROUTES, InputToken, RouteConfig, TOKENS } from '../registry/routes';
import { connection } from './rates';
import { heldTokenValue, holdsToken } from './cross-token';
import { compileMarked, fitsPacket } from './hermes-mark';
import { budgetInstructions, capPrice } from './compute-budget';

// Compute limits for a gift and a claim, measured well under these
const GIFT_UNITS = 80_000;
const CLAIM_UNITS = 120_000;

const historyUrl = process.env.SOLANA_HISTORY_RPC_URL;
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
 * What can be gifted: a position that is a token in the wallet (staking tokens and Jupiter Lend's jl tokens, which keep
 * earning while they wait), and since 19 Dec 2026 the wallet's own SOL, USDC and JupUSD (owner's ask: "send any token
 * I'm holding in my portfolio like USDC and Solana asides the yield part"), each under an id of its own, token-SOL and
 * the like. SOL waits in the link as wrapped SOL and reaches the claimer as plain SOL. A Kamino, Project 0 or vault
 * position sits in the sender's own protocol account and can't move. Hermes never holds the funds: until the claim
 * they sit in a wallet whose key only the link carries.
 */

// The most one link may carry, in dollars at the price when built. None by default (owner's call, 19 Dec 2026: "remove
// the beta cap"); CLAIM_LINK_CAP_USD on Render sets one again.
export const CLAIM_LINK_CAP_USD: number | null = Number(process.env.CLAIM_LINK_CAP_USD) > 0 ? Number(process.env.CLAIM_LINK_CAP_USD) : null;
const FEE_LAMPORTS = 10_000; // two signatures (the claimer's and the link wallet's), no priority fee
const TOKEN_ACCOUNT_BYTES = 165;
const ONE_SIGNATURE_FEE = 5_000; // a sponsored claim: the link wallet alone signs and pays

/**
 * What a sponsored link carries in SOL (owner's ask, 19 Dec 2026: "Sponsor gas", a toggle the sender sets): the claim's
 * fee and the claimer's token account, so the claimer needs no SOL at all, and never less than a wallet's own minimum,
 * so the link wallet is a valid account until it is emptied. What the claim doesn't spend goes back to the sender.
 */
async function sponsorLamports(): Promise<{ lamports: number; accountRent: number }> {
  const [accountRent, walletMinimum] = await Promise.all([rentFor(TOKEN_ACCOUNT_BYTES), rentFor(0)]);
  return { lamports: Math.max(walletMinimum, ONE_SIGNATURE_FEE + accountRent), accountRent };
}

export interface Giftable {
  id: string; // the route's id, or token-SOL for a wallet's own SOL
  name: string;
  token: InputToken; // what its value is counted in
  route: RouteConfig | null; // null for a wallet token
  native: boolean; // SOL: wrapped in the link, plain SOL to the claimer
  mint: PublicKey;
  decimals: number;
  symbol: string;
}

// The wallet's own tokens that can be gifted, beside its positions
const WALLET_TOKENS: { token: InputToken; name: string }[] = [
  { token: 'SOL', name: 'Solana' },
  { token: 'USDC', name: 'USD Coin' },
  { token: 'JupUSD', name: 'Jupiter USD' },
];

/** Everything that can be gifted: positions that are a token in the wallet, then the wallet's own tokens */
export function giftableRoutes(): Giftable[] {
  const positions = HERMES_ROUTES.filter((route) => holdsToken(route) && route.receipt && route.receipt.mint).map((route) => ({
    id: route.id,
    name: route.name,
    token: route.token,
    route,
    native: false,
    mint: new PublicKey(route.receipt!.mint),
    decimals: route.receipt!.decimals,
    symbol: route.receipt!.symbol,
  }));
  const tokens = WALLET_TOKENS.map(({ token, name }) => ({
    id: `token-${token}`,
    name,
    token,
    route: null,
    native: token === 'SOL',
    mint: token === 'SOL' ? NATIVE_MINT : new PublicKey(TOKENS[token].mint),
    decimals: TOKENS[token].decimals,
    symbol: TOKENS[token].symbol,
  }));
  return [...positions, ...tokens];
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
  const inRouteToken = g.route ? amount.mul(await heldTokenValue(g.route)) : amount;
  const price = (await usdPrice(g.token))?.price ?? null;
  return { inRouteToken, usd: price !== null ? inRouteToken.mul(price).toNumber() : null };
}

export interface GiftBuild {
  transaction: string; // base64, for the sender to sign
  routeId: string;
  symbol: string;
  amount: string; // in the position's token
  value: string; // in the route's own token
  valueToken: InputToken;
  usd: number | null;
  fundingSol: string; // SOL the link wallet gets to pay for the claim
  lastValidBlockHeight: number;
}

/**
 * The base fee first (owner's call, 19 Dec 2026): a priority fee only when Solana is busy for these accounts, that is
 * when most recent transactions touching them paid one; then their 75th percentile, capped at 0.0002 SOL. A wallet
 * that can't cover it still goes at the base fee (`withFee` in the builders).
 */
async function busyFee(accounts: PublicKey[], units: number): Promise<TransactionInstruction[]> {
  try {
    const fees = (await connection.getRecentPrioritizationFees({ lockedWritableAccounts: accounts })).map((f) => f.prioritizationFee).sort((a, b) => a - b);
    if (!fees.length || fees[Math.floor(fees.length / 2)] === 0) return [];
    const price = capPrice(fees[Math.floor(fees.length * 0.75)], units);
    return price > 0 ? budgetInstructions(units, price) : [];
  } catch {
    return [];
  }
}

/** A simulation that failed for want of SOL */
function shortOfSol(err: unknown, logs: string[] | null): boolean {
  return /InsufficientFunds/.test(JSON.stringify(err)) || (logs ?? []).some((l) => /insufficient lamports/i.test(l));
}

/**
 * The gift: `amount` of a position's token from the sender's wallet to the link wallet, and the SOL its claim needs
 */
export async function buildGift(request: { sender: string; link: string; routeId: string; amount?: string | number; all?: boolean; sponsor?: boolean }): Promise<GiftBuild> {
  assertMainnet();
  const sender = new PublicKey(request.sender);
  const link = new PublicKey(request.link);
  if (sender.equals(link)) throw new DepositError('The link wallet must be new.', 400);
  const g = giftableRoutes().find((x) => x.id === request.routeId);
  if (!g) throw new DepositError('Only SOL, USDC, JupUSD, a staking token or a Jupiter Lend position can be gifted.', 400);

  // The link wallet must be new: nothing in it yet, so a claim moves only this gift
  const existing = await connection.getAccountInfo(link);
  if (existing) throw new DepositError('That link wallet is already in use. Make a new link.', 409);

  const program = await tokenProgramOf(g.mint);
  const from = getAssociatedTokenAddressSync(g.mint, sender, true, program);
  const accountRent = await rentFor(TOKEN_ACCOUNT_BYTES);
  // Sponsored: the gift also carries the claim's SOL, so the person claiming needs none
  const sponsored = request.sponsor ? (await sponsorLamports()).lamports : 0;
  let held: bigint;
  if (g.native) {
    // Plain SOL: what the wallet can give after the link's account, a sponsored claim's SOL, the fee and its own minimum
    const [balance, walletMinimum] = await Promise.all([connection.getBalance(sender, 'confirmed'), rentFor(0)]);
    held = BigInt(Math.max(0, balance - accountRent - sponsored - FEE_LAMPORTS - walletMinimum));
  } else {
    const fromInfo = await connection.getAccountInfo(from);
    if (!fromInfo) throw new DepositError(`This wallet holds no ${g.symbol}.`, 400);
    held = unpackAccount(from, fromInfo, program).amount;
  }
  const unit = new Decimal(10).pow(g.decimals);
  const raw = request.all ? held : BigInt(new Decimal(request.amount ?? 0).mul(unit).floor().toFixed(0));
  if (raw <= 0n) throw new DepositError('Enter an amount to gift.', 400);
  if (raw > held)
    throw new DepositError(
      g.native
        ? `This wallet can gift up to ${new Decimal(held.toString()).div(unit).toFixed()} SOL, keeping enough for the fee and the link's account.`
        : `This wallet holds ${new Decimal(held.toString()).div(unit).toFixed()} ${g.symbol}.`,
      400
    );

  const amount = new Decimal(raw.toString()).div(unit);
  const { inRouteToken, usd } = await valueOf(g, amount);
  // A cap, when one is set, needs a price: without one the gift waits, rather than go out unchecked
  if (CLAIM_LINK_CAP_USD !== null) {
    if (usd === null) throw new DepositError('Hermes couldn\'t price this gift just now. Try again in a minute.', 503);
    if (usd > CLAIM_LINK_CAP_USD)
      throw new DepositError(`A claim link carries up to $${CLAIM_LINK_CAP_USD}. This one is about $${usd.toFixed(2)}.`, 400);
  }

  // The claimer pays the claim (owner's call, 19 Dec 2026), so the gift sends no SOL: only the link wallet's token
  // account, whose rent goes back to the sender when the link is claimed or taken back
  const linkAccount = getAssociatedTokenAddressSync(g.mint, link, true, program);
  const instructions: TransactionInstruction[] = [createAssociatedTokenAccountIdempotentInstruction(sender, linkAccount, link, g.mint, program)];
  if (g.native) {
    // SOL waits in the link wallet's wrapped SOL account
    instructions.push(SystemProgram.transfer({ fromPubkey: sender, toPubkey: linkAccount, lamports: raw }), createSyncNativeInstruction(linkAccount, program));
  } else {
    instructions.push(createTransferCheckedInstruction(from, g.mint, linkAccount, sender, raw, g.decimals, [], program));
    // Taking the whole position closes the sender's emptied account, its rent back, like a full withdrawal
    if (raw === held) instructions.push(createCloseAccountInstruction(from, sender, sender, [], program));
  }
  if (sponsored > 0) instructions.push(SystemProgram.transfer({ fromPubkey: sender, toPubkey: link, lamports: sponsored }));

  const fee = await busyFee([sender, linkAccount], GIFT_UNITS);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  let transaction = compileMarked({ payer: sender, recentBlockhash: blockhash, instructions: [...fee, ...instructions] });
  let simulated = await connection.simulateTransaction(transaction, { sigVerify: false, replaceRecentBlockhash: true });
  if (simulated.value.err && fee.length && shortOfSol(simulated.value.err, simulated.value.logs)) {
    // Not enough SOL for the priority fee: the base fee alone
    transaction = compileMarked({ payer: sender, recentBlockhash: blockhash, instructions });
    simulated = await connection.simulateTransaction(transaction, { sigVerify: false, replaceRecentBlockhash: true });
  }
  if (simulated.value.err) {
    const lacksSol = shortOfSol(simulated.value.err, simulated.value.logs);
    throw new SimulationError(
      lacksSol
        ? `Your wallet needs about ${((accountRent + FEE_LAMPORTS + sponsored) / 1e9).toFixed(4)} SOL for the link's token account${sponsored ? ', the claim\'s fee' : ''} and the network fee. What the claim doesn't use comes back to you.`
        : 'The gift failed in simulation. Nothing has moved.'
    );
  }
  return {
    transaction: Buffer.from(transaction.serialize()).toString('base64'),
    routeId: g.id,
    symbol: g.symbol,
    amount: amount.toFixed(),
    value: inRouteToken.toDecimalPlaces(6).toFixed(),
    valueToken: g.token,
    usd,
    fundingSol: new Decimal(sponsored).div(1e9).toFixed(),
    lastValidBlockHeight,
  };
}

export interface LinkContents {
  status: 'ready' | 'empty' | 'unknown';
  sponsored?: boolean; // the sender covered the claim's fee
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
    const infos = await accountsInfo(missing);
    infos.forEach((info, i) => {
      if (info && (info.owner.equals(TOKEN_PROGRAM_ID) || info.owner.equals(TOKEN_2022_PROGRAM_ID))) mintPrograms.set(missing[i].toBase58(), info.owner);
    });
  }
  return mintPrograms;
}

/** Accounts read 10 to a call: PublicNode refuses more in one */
async function accountsInfo(keys: PublicKey[]) {
  const chunks: PublicKey[][] = [];
  for (let i = 0; i < keys.length; i += 10) chunks.push(keys.slice(i, i + 10));
  return (await Promise.all(chunks.map((c) => connection.getMultipleAccountsInfo(c)))).flat();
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
  const infos = await accountsInfo(candidates.map((c) => c.address));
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
        routeId: a.g!.id,
        routeName: a.g!.name,
        symbol: a.g!.symbol,
        amount: amount.toFixed(),
        value: inRouteToken.toDecimalPlaces(6).toFixed(),
        valueToken: a.g!.token,
        usd,
        apy: a.g!.route ? apyOf(a.g!.id) : null,
      };
    })
  );
  const [lamports, sponsor] = await Promise.all([connection.getBalance(link, 'confirmed'), sponsorLamports()]);
  return { status: 'ready', sponsored: lamports >= sponsor.lamports, holdings };
}

export interface ClaimBuild {
  transaction: string; // base64, for the link wallet to sign in the claimer's browser
  routeId: string;
  symbol: string;
  amount: string;
  value: string; // in the route's own token
  valueToken: InputToken;
  reclaim: boolean;
  sponsored: boolean; // the link pays the claim: only its key signs
  solNeeded: string; // SOL the claimer's wallet spends: the fee and, if it has none, its token account
  lastValidBlockHeight: number;
}

/**
 * Who made a link: the fee payer of the link wallet's first transaction that landed and funded it, its gift. The link's
 * token account rent goes back there. Anyone can send the link wallet transactions once its address is on chain, so the
 * whole history is paged to its true start (a window of the latest would let 50 dust transfers name someone else),
 * failed transactions are skipped, and the first one must have paid the link SOL or tokens. Null when the history can't
 * be read, runs too long or its first transaction funded nothing; the rent then goes to the claimer.
 */
const SENDER_HISTORY_PAGES = 5;
async function senderOf(link: PublicKey): Promise<PublicKey | null> {
  try {
    const history = historyUrl ? new Connection(historyUrl, 'confirmed') : connection;
    let oldest: string | null = null;
    let before: string | undefined;
    for (let page = 0; ; page++) {
      const batch = await history.getSignaturesForAddress(link, { limit: 1000, ...(before ? { before } : {}) }, 'confirmed');
      if (batch.length === 0) break;
      for (const entry of batch) if (!entry.err) oldest = entry.signature;
      if (batch.length < 1000) break;
      if (page + 1 >= SENDER_HISTORY_PAGES) return null;
      before = batch[batch.length - 1].signature;
    }
    if (!oldest) return null;
    const tx = await history.getTransaction(oldest, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' });
    if (!tx?.meta || tx.meta.err) return null;
    const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses });
    const payer = keys.get(0);
    if (!payer || payer.equals(link)) return null;
    const at = keys.staticAccountKeys.findIndex((key) => key.equals(link));
    const gotSol = at >= 0 && (tx.meta.postBalances[at] ?? 0) > (tx.meta.preBalances[at] ?? 0);
    const owner = link.toBase58();
    const before0 = (index: number, mint: string) =>
      Number(tx.meta!.preTokenBalances?.find((b) => b.accountIndex === index && b.mint === mint)?.uiTokenAmount.amount ?? 0);
    const gotTokens = (tx.meta.postTokenBalances ?? []).some(
      (b) => b.owner === owner && Number(b.uiTokenAmount.amount) > before0(b.accountIndex, b.mint)
    );
    return gotSol || gotTokens ? payer : null;
  } catch {
    return null;
  }
}

/**
 * The claim: everything the link wallet holds to the claimer. The claimer's wallet pays the fee and, if it has none,
 * its own token account (owner's call, 19 Dec 2026: the claimer pays, not the sender); the link wallet signs for its
 * tokens in the claimer's browser. The link's emptied token account closes with its rent back to the sender. A link
 * made before then also holds SOL for its claim: that goes to the claimer.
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

  const [linkLamports, toInfo, recipientLamports, accountRent, sender] = await Promise.all([
    connection.getBalance(link, 'confirmed'),
    connection.getAccountInfo(getAssociatedTokenAddressSync(gift.mint, recipient, true, gift.program)),
    connection.getBalance(recipient, 'confirmed'),
    rentFor(TOKEN_ACCOUNT_BYTES),
    senderOf(link),
  ]);
  const to = getAssociatedTokenAddressSync(gift.mint, recipient, true, gift.program);
  // SOL reaches the claimer as plain SOL, so it needs no token account
  const toExists = !!toInfo || g.native;
  // What the claimer's wallet spends: the fee, and its token account if it has none. A link made before 19 Dec carries
  // SOL for this, swept to the claimer in the same transaction, so only what it lacks must already be there.
  // A sponsored link carries the claim's SOL: it pays the fee and the claimer's token account, it alone signs, and
  // what it doesn't spend goes back to the sender. The claimer needs no SOL.
  const sponsoredCost = ONE_SIGNATURE_FEE + (toExists ? 0 : accountRent);
  const sponsored = linkLamports >= sponsoredCost;
  const solNeeded = sponsored ? 0 : FEE_LAMPORTS + (toExists ? 0 : accountRent);
  if (!sponsored && recipientLamports + linkLamports < solNeeded) {
    throw new DepositError(
      `Claiming takes about ${(solNeeded / 1e9).toFixed(5)} SOL from your wallet for the network fee${toExists ? '' : ` and your ${g.symbol} account`}. Add a little SOL, then claim again.`,
      400
    );
  }
  // When the claimer's wallet signs, every lamport the claim frees goes to that wallet: a wallet's scanner then sees a
  // transaction that only adds to the signer, never one that sends rent to an address it doesn't know, which is how
  // drainers close accounts. A sponsored claim is signed by the link alone, so its rent and leftover SOL go home.
  const refund = sponsored ? (sender ?? recipient) : recipient;
  const payer = sponsored ? link : recipient;

  const instructions: TransactionInstruction[] = [];
  if (!toExists) instructions.push(createAssociatedTokenAccountIdempotentInstruction(payer, to, recipient, gift.mint, gift.program));
  // SOL: the wrapped account closes into the link wallet, which then sends the gift on as plain SOL and the account's
  // rent back to the sender, so the claimer gets exactly the gift and the link wallet still ends empty
  if (g.native) {
    instructions.push(createCloseAccountInstruction(gift.address, link, link, [], gift.program));
    instructions.push(SystemProgram.transfer({ fromPubkey: link, toPubkey: recipient, lamports: gift.amount }));
    const rent = gift.lamports - Number(gift.amount);
    if (rent > 0) instructions.push(SystemProgram.transfer({ fromPubkey: link, toPubkey: refund, lamports: rent }));
  } else {
    instructions.push(createTransferCheckedInstruction(gift.address, gift.mint, to, link, gift.amount, g.decimals, [], gift.program));
  }
  // Close every token account of the link wallet: the gift's, now empty, and any empty one left behind
  for (const a of accounts) {
    if (a.address.equals(gift.address) && g.native) continue;
    if (a.address.equals(gift.address) || a.amount === 0n) instructions.push(createCloseAccountInstruction(a.address, refund, link, [], a.program));
  }
  if (sponsored) {
    // Everything the claim didn't spend, back to the sender, so the link wallet ends empty
    const left = linkLamports - sponsoredCost;
    if (left > 0) instructions.push(SystemProgram.transfer({ fromPubkey: link, toPubkey: refund, lamports: left }));
  } else if (linkLamports > 0) {
    instructions.push(SystemProgram.transfer({ fromPubkey: link, toPubkey: recipient, lamports: linkLamports }));
  }

  // A priority fee only when Solana is busy and the claimer pays; a sponsored claim keeps to the base fee the sponsor sent
  const fee = sponsored ? [] : await busyFee([payer, link], CLAIM_UNITS);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  let transaction = compileMarked({ payer, recentBlockhash: blockhash, instructions: [...fee, ...instructions] });
  if (!fitsPacket(transaction)) throw new DepositError('This claim is too large to send. Contact Hermes.', 500);
  let simulated = await connection.simulateTransaction(transaction, { sigVerify: false, replaceRecentBlockhash: true });
  if (simulated.value.err && fee.length && shortOfSol(simulated.value.err, simulated.value.logs)) {
    // Not enough SOL for the priority fee: the base fee alone
    transaction = compileMarked({ payer, recentBlockhash: blockhash, instructions });
    simulated = await connection.simulateTransaction(transaction, { sigVerify: false, replaceRecentBlockhash: true });
  }
  if (simulated.value.err) {
    const short = /InsufficientFunds|AccountNotFound/.test(JSON.stringify(simulated.value.err)) || (simulated.value.logs ?? []).some((l) => /insufficient lamports/i.test(l));
    throw new SimulationError(
      short && !sponsored
        ? `Claiming takes about ${(solNeeded / 1e9).toFixed(5)} SOL from your wallet. Add a little SOL, then claim again.`
        : 'The claim failed in simulation. Nothing has moved. Try again shortly.'
    );
  }
  const amount = new Decimal(gift.amount.toString()).div(new Decimal(10).pow(g.decimals));
  const { inRouteToken } = await valueOf(g, amount).catch(() => ({ inRouteToken: new Decimal(0) }));
  return {
    transaction: Buffer.from(transaction.serialize()).toString('base64'),
    routeId: g.id,
    symbol: g.symbol,
    amount: amount.toFixed(),
    value: inRouteToken.toDecimalPlaces(6).toFixed(),
    valueToken: g.token,
    reclaim: false,
    sponsored,
    solNeeded: new Decimal(solNeeded).div(1e9).toFixed(),
    lastValidBlockHeight,
  };
}

export function routeName(routeId: string): string | null {
  return getRoute(routeId)?.name ?? giftableRoutes().find((g) => g.id === routeId)?.name ?? null;
}
