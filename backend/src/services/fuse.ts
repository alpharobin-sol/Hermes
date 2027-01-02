import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { logger } from '../utils/logger';
import { DirectDeposit, RouteConfig, TOKENS } from '../registry/routes';
import { connection } from './rates';
import { dbReady, pool } from './db';
import { DepositError, SimulationError } from './errors';
import { feeSol, lacksSol, noSolError } from './fee-sol';
import { capPrice, priorityFeeMicroLamports } from './compute-budget';
import { tokenAmount } from './jupiter-lend-deposit';
import { carriesMark, markInstruction, markOn } from './hermes-mark';
import { DONT_FRONT, mevProtection, tipInstruction } from './jito';
import { kaminoDepositInstructions } from './kamino-deposit';
import { KaminoVault, kaminoVaultInstructions } from './kamino-vault';
import { Project0Deposit, project0DepositInstructions } from './project0';
import { assertUserOnlySigner, fits, MAX_COMPUTE_UNITS, MAX_PRIORITY_FEE_LAMPORTS, quoteSwap, SwapQuote, swapParts, swapTiming } from './swap';

/**
 * ONE SIGNATURE (Engine III, the rest, 7 Dec 2026)
 *
 * A deposit paid in another token, a withdrawal paid out in one and a Reroute are chains of steps: a protocol's
 * withdrawal, a Jupiter swap, a protocol's deposit. Each step used to be its own transaction, built once the one before
 * landed. Here Hermes puts the steps of a chain into one transaction when they fit Solana's 1,232 bytes, so the wallet
 * signs once and nothing waits half done in the wallet between steps.
 *
 * Each step's amount comes from the one before: a swap sells what the withdrawal pays out (read by simulating the
 * withdrawal first, less a hair so a rounding unit can't make it fail), and a deposit puts in the swap's minimum, the
 * least the swap can pay. What lands above that minimum stays in the wallet. The whole transaction is then simulated,
 * and Hermes checks what it does to the wallet: no token leaves beyond what the user asked to spend, and SOL leaves
 * only for fees, the Jito tip and the rent of the accounts the steps open (read from the simulation).
 *
 * When the steps don't fit, Hermes asks Jupiter for a route with fewer accounts, and takes it only when it returns
 * nearly as much (ROUTE_TOLERANCE). A swap keeps its Jito tip and DontFront marker: if the chain fits only without them,
 * it stays in steps. Anything that doesn't fit, fails in simulation or breaks a check falls back to the steps as before.
 */

// What a smaller route may return less than the best one, to save a signature: a second transaction's own network and
// priority fees, and the price moving between two steps, cost about this much on a deposit of a few SOL
export const ROUTE_TOLERANCE_BPS = 5;
// Smaller routes Jupiter is asked for, in order, when the best one doesn't fit beside the other steps. Measured on 7 Dec:
// a Kamino Lend withdrawal and a swap fit at 30 or 20 accounts (1,228 bytes of 1,232), a Project 0 deposit at 40
const SMALLER_ROUTES = [30, 20];
// A step paid from the one before keeps back this share, at least one base unit, so rounding in the protocol can't make
// the next step ask for more than arrived. It stays in the wallet.
export const MARGIN_BPS = 1n;

export interface FusePart {
  instructions: TransactionInstruction[];
  tables: AddressLookupTableAccount[];
}

export interface FuseLimits {
  // Tokens the wallet holds that the chain may spend, and how much (base units). Any other watched token may not fall.
  spend: { mint: string; amount: bigint }[];
  watch: string[]; // mints whose balance must not fall below where it started, beyond `spend`
  solSpend: bigint; // lamports the chain spends on purpose (a payment in SOL), beyond fees, tip and rent
  maxRentLamports: bigint; // the most the accounts the chain opens may take in rent
}

export interface Fused {
  transaction: string; // base64, unsigned
  lastValidBlockHeight: number;
  prioritizationFeeLamports: number;
  tipLamports: number;
  rentLamports: bigint; // rent of the accounts the chain opens and keeps
}

export const keepBack = (amount: bigint): bigint => {
  const margin = (amount * MARGIN_BPS) / 10_000n;
  return amount - (margin > 1n ? margin : 1n);
};

// Writable accounts of a message that don't exist yet: the ones the chain opens
async function newAccounts(message: VersionedTransaction['message'], tables: AddressLookupTableAccount[]): Promise<PublicKey[]> {
  const keys = message.getAccountKeys({ addressLookupTableAccounts: tables });
  const writable: PublicKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys.get(i)!;
    if (i > 0 && message.isAccountWritable(i)) writable.push(key);
  }
  const found: PublicKey[] = [];
  for (let i = 0; i < writable.length; i += 100) {
    const batch = writable.slice(i, i + 100);
    const infos = await connection.getMultipleAccountsInfo(batch);
    infos.forEach((info, j) => {
      if (!info) found.push(batch[j]);
    });
  }
  return found;
}

/**
 * Put the parts into one transaction for `user`: compute budget, each part in order, then the Jito tip when a swap is in
 * it. Null when it doesn't fit (a swap's tip included). `simulate: false` only checks the size, for a quote.
 */
export async function fuse(
  user: PublicKey,
  parts: (FusePart | SwapQuote)[],
  limits: FuseLimits,
  describe: (logs: string[]) => string,
  opts: { simulate: boolean }
): Promise<Fused | null> {
  const swaps = parts.filter((part): part is SwapQuote => 'build' in part);
  const pieces = parts.map((part) => ('build' in part ? swapParts(part) : { instructions: part.instructions, tables: part.tables }));
  const instructions = pieces.flatMap((piece) => piece.instructions);
  // Lookup tables by address, once each
  const tables = [...new Map(pieces.flatMap((piece) => piece.tables).map((table) => [table.key.toBase58(), table])).values()];

  let recentBlockhash: string;
  let lastValidBlockHeight: number;
  let microLamports: number;
  if (swaps.length > 0) {
    ({ recentBlockhash, lastValidBlockHeight, microLamports } = swapTiming(swaps[0]));
  } else {
    const latest = await connection.getLatestBlockhash('confirmed');
    recentBlockhash = latest.blockhash;
    lastValidBlockHeight = latest.lastValidBlockHeight;
    const writable = [...new Set(instructions.flatMap((ix) => ix.keys.filter((key) => key.isWritable && !key.isSigner).map((key) => key.pubkey.toBase58())))]
      .slice(0, 8)
      .map((key) => new PublicKey(key));
    microLamports = await priorityFeeMicroLamports(connection, writable);
  }

  // A swap carries its Jito tip, as a plain swap does: a chain that fits only without it stays in steps
  const tipLamports = swaps.length > 0 && mevProtection() ? Math.max(...swaps.map((swap) => swap.tipLamports)) : 0;
  const inTables = new Set(tables.flatMap((table) => table.state.addresses.map((address) => address.toBase58())));
  const tip = tipLamports > 0 ? await tipInstruction(user, tipLamports, inTables) : null;
  if (swaps.length > 0 && mevProtection() && !tip) return null;

  // `mark`: Hermes's mark (services/hermes-mark.ts) on a chain with no swap, so no tip, set once the chain fits
  let mark = false;
  const assemble = (limit: number, price: number) =>
    new VersionedTransaction(
      new TransactionMessage({
        payerKey: user,
        recentBlockhash,
        instructions: [
          ComputeBudgetProgram.setComputeUnitLimit({ units: limit }),
          ...(price > 0 ? [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: price })] : []),
          ...instructions,
          ...(tip ? [tip] : mark ? [markInstruction(user)] : []),
        ],
      }).compileToV0Message(tables)
    );

  // Sized with a price set, so the final transaction (same instructions, new numbers of the same size) fits too.
  // Whether the chain fits is decided with its mark (2 Jan 2027, the owner: everything Hermes builds carries it): a
  // chain that fits only without the mark goes in steps, each step carrying its own.
  mark = !tip && markOn() && !carriesMark(instructions);
  if (!fits(assemble(MAX_COMPUTE_UNITS, Math.max(1, microLamports)))) {
    if (mark) logger.info('One-signature chain fits only without Hermes\'s mark: built in steps');
    return null;
  }
  if (!opts.simulate) {
    return { transaction: '', lastValidBlockHeight, prioritizationFeeLamports: 0, tipLamports, rentLamports: 0n };
  }
  // The simulation runs at Solana's most compute, priced within the fee cap, so it never asks the wallet for more than a
  // real fee could be. Its fee is what the simulation takes off the wallet's SOL.
  const trialPrice = Math.max(1, capPrice(microLamports, MAX_COMPUTE_UNITS));
  const trial = assemble(MAX_COMPUTE_UNITS, trialPrice);

  // What to read before and after: the wallet, the watched token accounts, and every account the chain opens
  const tokenAccount = (mint: string) => getAssociatedTokenAddressSync(new PublicKey(mint), user, true, TOKEN_PROGRAM_ID);
  const mints = [...new Set([...limits.watch, ...limits.spend.map((spend) => spend.mint)])].filter((mint) => mint !== TOKENS.SOL.mint);
  const watched = mints.map(tokenAccount);
  const opened = (await newAccounts(trial.message, tables)).filter((key) => !watched.some((account) => account.equals(key)));
  const read = [user, ...watched, ...opened];
  const [lamportsBefore, before, simulation, trialFeeAnswer] = await Promise.all([
    connection.getBalance(user),
    connection.getMultipleAccountsInfo(watched),
    connection.simulateTransaction(trial, {
      sigVerify: false,
      replaceRecentBlockhash: true,
      accounts: { encoding: 'base64', addresses: read.map((key) => key.toBase58()) },
    }),
    connection.getFeeForMessage(trial.message).catch(() => ({ value: null })),
  ]);
  if (simulation.value.err) {
    const logs = simulation.value.logs ?? [];
    logger.warn(`One-signature chain failed simulation: ${JSON.stringify({ err: simulation.value.err, logs: logs.slice(-4) })}`);
    // The wallet couldn't pay the fee: say what to send (services/fee-sol.ts)
    if (lacksSol(simulation.value.err, logs)) throw noSolError(await feeSol(user, []));
    throw new SimulationError(describe(logs.concat(JSON.stringify(simulation.value.err))), 422);
  }
  const after = simulation.value.accounts ?? [];
  const lamportsAfter = after[0]?.lamports;
  if (lamportsAfter == null) throw new DepositError('The transaction could not be checked. Try again shortly.', 503);

  // Rent: what the accounts the chain opens hold once it ends (a token account it opened for what lands counts too)
  let rentLamports = 0n;
  watched.forEach((_, i) => {
    if (!before[i] && after[1 + i]) rentLamports += BigInt(after[1 + i]!.lamports);
  });
  opened.forEach((_, i) => {
    const account = after[1 + watched.length + i];
    if (account) rentLamports += BigInt(account.lamports);
  });

  const used = simulation.value.unitsConsumed ?? MAX_COMPUTE_UNITS;
  const limit = Math.min(MAX_COMPUTE_UNITS, Math.ceil(used * 1.2) + 2_000);
  const price = Math.min(microLamports, Math.floor((MAX_PRIORITY_FEE_LAMPORTS * 1_000_000) / limit));
  const transaction = assemble(limit, price);
  // The fee the simulation paid: one signature and the trial's priority fee. The transaction sent asks for less compute at
  // no higher a price, so it pays no more. Checking against its smaller fee refused every chain whose trial paid more
  // (a Reroute from Kamino Lend USDC to Project 0 USDC, 17 Dec 2026: its trial paid 33,000 lamports, the check allowed 13,519).
  const trialFee = BigInt(trialFeeAnswer.value ?? 5_000 + Math.ceil((trialPrice * MAX_COMPUTE_UNITS) / 1_000_000));

  // The checks: tokens leave only as asked, SOL only for what was asked, fees, the tip and rent
  const refuse = (why: string): never => {
    logger.warn(`One-signature chain for ${user.toBase58()} refused: ${why}`);
    throw new DepositError('The transaction could not be checked. Try again shortly.', 502);
  };
  mints.forEach((mint, i) => {
    const was = before[i] ? tokenAmount(before[i]!.data) : 0n;
    const now = after[1 + i] ? tokenAmount(Buffer.from(after[1 + i]!.data[0], 'base64')) : 0n;
    const allowed = limits.spend.find((spend) => spend.mint === mint)?.amount ?? 0n;
    if (was - now > allowed) refuse(`${mint}: ${was - now} out, ${allowed} allowed`);
  });
  if (rentLamports > limits.maxRentLamports) refuse(`rent ${rentLamports}`);
  const solOut = BigInt(lamportsBefore) - BigInt(lamportsAfter);
  if (solOut > limits.solSpend + trialFee + BigInt(tipLamports) + rentLamports) {
    refuse(`SOL out ${solOut}, allowed ${limits.solSpend} + fee ${trialFee} + tip ${tipLamports} + rent ${rentLamports}`);
  }

  const serialized = Buffer.from(transaction.serialize());
  assertUserOnlySigner(serialized.toString('base64'), user.toBase58());
  if (tip && !transaction.message.staticAccountKeys.some((key) => key.equals(DONT_FRONT))) {
    throw new Error('the DontFront marker ended up outside the static accounts');
  }
  return {
    transaction: serialized.toString('base64'),
    lastValidBlockHeight,
    prioritizationFeeLamports: Math.ceil((price * limit) / 1_000_000),
    tipLamports: tip ? tipLamports : 0,
    rentLamports,
  };
}

/**
 * A chain with a swap in it: the best route first, then routes with fewer accounts while the chain doesn't fit, each
 * taken only when it returns within ROUTE_TOLERANCE_BPS of the best. `around` gives the parts before and after the
 * swap for a quote (the deposit after it is sized from the quote's minimum). Null when nothing fits.
 */
export async function fuseSwap(opts: {
  user: PublicKey;
  inputMint: string;
  outputMint: string;
  amount: bigint;
  best?: SwapQuote; // the route already quoted for this wallet, when there is one
  around: (swap: SwapQuote) => Promise<{ before: FusePart[]; after: FusePart[]; limits: FuseLimits } | null>;
  describe: (logs: string[]) => string;
  simulate: boolean;
}): Promise<{ fused: Fused; swap: SwapQuote } | null> {
  const taker = opts.user.toBase58();
  const best = opts.best ?? (await quoteSwap(opts.inputMint, opts.outputMint, opts.amount, { taker, slippage: 'rtse' }));
  const floor = (best.outAmount * (10_000n - BigInt(ROUTE_TOLERANCE_BPS))) / 10_000n;
  for (const maxAccounts of [undefined, ...SMALLER_ROUTES]) {
    const swap = maxAccounts
      ? await quoteSwap(opts.inputMint, opts.outputMint, opts.amount, { taker, slippage: 'rtse', maxAccounts })
      : best;
    if (swap.outAmount < floor) {
      logger.info(`One signature skipped: a ${maxAccounts}-account route returns ${swap.outAmount} against ${best.outAmount}`);
      return null;
    }
    const parts = await opts.around(swap);
    if (!parts) return null;
    const fused = await fuse(opts.user, [...parts.before, swap, ...parts.after], parts.limits, opts.describe, { simulate: opts.simulate });
    if (fused) return { fused, swap };
  }
  return null;
}

// Rent a position's first deposit may open (the bounds its plain deposit checks), and a token account for what lands
const POSITION_RENT_SOL: Partial<Record<DirectDeposit['kind'], number>> = { 'kamino-lend': 0.05, 'kamino-vault': 0.02, project0: 0.02 };
export const TOKEN_ACCOUNT_RENT_LAMPORTS = 3_000_000n; // a token account is 0.0015 SOL at 7 Dec's rent: room for two

/**
 * A deposit into a position (Kamino Lend, a Kamino vault, Project 0) as a part, `raw` base units of the route's token,
 * with the most rent it may open. Null for a route that isn't a position.
 */
export async function positionDepositPart(route: RouteConfig, raw: bigint, user: PublicKey): Promise<{ part: FusePart; maxRentLamports: bigint } | null> {
  const direct = route.direct;
  const bound = direct ? POSITION_RENT_SOL[direct.kind] : undefined;
  if (!direct || bound === undefined || raw <= 0n) return null;
  const token = TOKENS[route.token];
  const amount = (Number(raw) / 10 ** token.decimals).toFixed(token.decimals);
  const maxRentLamports = BigInt(Math.round(bound * 1e9)) + TOKEN_ACCOUNT_RENT_LAMPORTS;
  if (direct.kind === 'kamino-lend') {
    const { instructions, lookupTables } = await kaminoDepositInstructions(connection, { market: direct.market, reserve: direct.reserve, token, amount, user });
    return { part: { instructions, tables: lookupTables }, maxRentLamports };
  }
  if (direct.kind === 'kamino-vault') {
    const { instructions, lookupTables } = await kaminoVaultInstructions(connection, direct as KaminoVault, token, user, 'deposit', amount, raw);
    return { part: { instructions, tables: lookupTables }, maxRentLamports };
  }
  if (direct.kind === 'project0') {
    const { instructions } = await project0DepositInstructions(connection, direct as Project0Deposit, token, raw, user);
    return { part: { instructions, tables: [] }, maxRentLamports };
  }
  return null;
}

// Measured on 7 Dec: Kamino Lend's deposit is eight instructions and about 760 bytes on its own, so beside a swap it fits
// only with a one-pool route and no Jito tip. Hermes keeps the tip and the best route, so these stay two signatures.
// Perena's USD* deposit comes from Perena's SDK as a whole plan, not a part Hermes chains, so it stays its own step.
export const DEPOSIT_NEVER_FITS_AFTER_SWAP = new Set<DirectDeposit['kind']>(['kamino-lend', 'perena']);

// ---------- What Hermes learned about fitting ----------

// Whether a kind of chain fit in one transaction at its last build (a route and the token on the other end), kept a
// day: a quote says how many signatures to expect from it, and the build decides. Before any build, the prior comes
// from the 7 Dec measurements.
const FIT_MEMO_MS = 24 * 60 * 60 * 1000;
const fitMemo = new Map<string, { fits: boolean; at: number }>();

export function expectOne(key: string, prior: boolean): boolean {
  const seen = fitMemo.get(key);
  return seen && Date.now() - seen.at < FIT_MEMO_MS ? seen.fits : prior;
}

export function learnFit(key: string, fits: boolean): void {
  fitMemo.set(key, { fits, at: Date.now() });
  // Kept in the database too, so a restart (every deploy) keeps what the builds found
  void (async () => {
    try {
      if (!pool || !(await dbReady())) return;
      await pool.query(
        `insert into engine_fits (key, fits, at) values ($1, $2, now()) on conflict (key) do update set fits = excluded.fits, at = excluded.at`,
        [key, fits]
      );
    } catch (error) {
      logger.warn(`Fit not kept: ${error instanceof Error ? error.message : error}`);
    }
  })();
}

/**
 * Read back what builds found in the last day, at start. A build later the same run wins over what was read.
 */
export async function loadFits(): Promise<number> {
  try {
    if (!pool || !(await dbReady())) return 0;
    const { rows } = await pool.query(`select key, fits, at from engine_fits where at > now() - interval '1 day'`);
    for (const row of rows) {
      const at = new Date(row.at).getTime();
      const seen = fitMemo.get(row.key);
      if (!seen || seen.at < at) fitMemo.set(row.key, { fits: row.fits, at });
    }
    await pool.query(`delete from engine_fits where at < now() - interval '1 day'`);
    return rows.length;
  } catch (error) {
    logger.warn(`Fits not read: ${error instanceof Error ? error.message : error}`);
    return 0;
  }
}

// Every kind seen, for the admin's Data health and the public API: which chains go in one signature today
export function fitsLearned(): { key: string; fits: boolean; at: string }[] {
  return [...fitMemo.entries()]
    .filter(([, seen]) => Date.now() - seen.at < FIT_MEMO_MS)
    .map(([key, seen]) => ({ key, fits: seen.fits, at: new Date(seen.at).toISOString() }));
}
