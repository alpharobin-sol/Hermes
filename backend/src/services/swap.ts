import bs58 from 'bs58';
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Connection,
  PACKET_DATA_SIZE,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { logger } from '../utils/logger';
import { MAX_COMPUTE_UNITS, PRIORITY_FEE_CAP_LAMPORTS } from './compute-budget';
import { DepositError, SimulationError } from './errors';
import { feeSol, lacksSol, noSolError } from './fee-sol';
import { carriesMark, leanMarked, markInstruction, markOn } from './hermes-mark';
import { DONT_FRONT, mevProtection, tipInstruction, tipLamports } from './jito';
import { createJupiterClient, JupiterLane } from './jupiter';
import { dflowBuild, dflowOut } from './dflow';
import { expectSwap, feeLevels, inputSize, learnedSlippageBps, SwapFee, swapSize } from './fills';

/**
 * SWAP ROUTER (Engine II, 7 Dec 2026)
 *
 * Every swap Hermes builds (SOL into a staking token, a staking token back to SOL, one staking token into another for
 * Reroute) and every swap quote it takes (exit costs, the Safety Score's exit, the price impact curves) comes from
 * Jupiter's Swap API V2 `/build`. Jupiter's router returns the swap's instructions and Hermes puts the transaction
 * together itself, so Hermes:
 * - makes the user the fee payer and the only signer, and checks it on the finished transaction
 * - simulates it before the wallet sees it, and sets the compute limit from that simulation
 * - caps the priority fee at 0.0002 SOL (the SOL hold-back counts on that cap), at Jupiter's `high` level, or its
 *   `veryHigh` level while Hermes's own swaps sent the usual way land slowly or not at all (Engine IV, fills.ts)
 * - takes Jupiter's real-time slippage estimate, never looser than 0.5% (the fixed figure Hermes used before)
 * - adds a small Jito tip carrying Jito's DontFront marker, so the browser can send it through Jito's block engine,
 *   where no one may bundle a trade in front of it (services/jito.ts)
 *
 * A second router, DFlow, is asked too for every swap a wallet will sign (services/dflow.ts).
 *
 * Why not `/order`, Jupiter's meta-aggregator (its router, DFlow, OKX and JupiterZ): measured on 7 Dec for all ten
 * staking tokens, in and out at 1 and 10 SOL, with JupiterZ excluded, it picked Jupiter's own router every time and
 * returned the same amount as `/build`. Its transactions are made for Jupiter's `/execute`, which sends them itself,
 * and by default it reaches JupiterZ, whose market maker signs too: the owner's rule keeps the user the only signer.
 */

const MAX_SLIPPAGE_BPS = 50;
const FIXED_SLIPPAGE_BPS = 50;
// 0.0002 SOL, the cap every transaction Hermes builds shares (0.001 SOL until 11 Dec 2026, when Hermes's swaps paid
// 0.000013 to 0.000021 SOL in priority fees)
export const MAX_PRIORITY_FEE_LAMPORTS = PRIORITY_FEE_CAP_LAMPORTS;
export { MAX_COMPUTE_UNITS };
// A quote with no wallet still needs a taker on /build. The system program's address stands in: nothing is built for it.
const QUOTE_TAKER = '11111111111111111111111111111111';

const clients: Record<JupiterLane, ReturnType<typeof createJupiterClient>> = {
  user: createJupiterClient('swap/v2', { lane: 'user' }),
  background: createJupiterClient('swap/v2', { lane: 'background' }),
};

interface JupiterInstruction {
  programId: string;
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string; // base64
}

interface BuildResponse {
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string; // a ratio: "0.001" is 0.1%
  routePlan?: { percent?: number; swapInfo?: { label?: string } }[];
  computeBudgetInstructions?: JupiterInstruction[];
  setupInstructions?: JupiterInstruction[];
  swapInstruction: JupiterInstruction;
  cleanupInstruction?: JupiterInstruction | null;
  otherInstructions?: JupiterInstruction[];
  tipInstruction?: JupiterInstruction | null;
  addressesByLookupTableAddress?: Record<string, string[]> | null;
  blockhashWithMetadata: { blockhash: number[]; lastValidBlockHeight: number };
}

export interface SwapQuote {
  inputMint: string;
  outputMint: string;
  taker: string | null; // the wallet the instructions were built for, null for a quote alone
  inAmount: bigint;
  outAmount: bigint;
  minOutAmount: bigint; // after slippage
  slippageBps: number;
  priceImpactPct: number; // in percent
  routeLabels: string[];
  // The other router's price for the same swap, when Hermes asked it: what the next best route Hermes checked would pay
  alt: { label: string; outAmount: bigint } | null;
  tipLamports: number; // the Jito tip a build adds, 0 for a quote no wallet will sign (swap depth)
  fee: SwapFee | null; // the fee levels it was quoted at, null for a background quote
  build: BuildResponse;
}

export interface BuiltSwap {
  transaction: string; // base64, unsigned
  lastValidBlockHeight: number;
  prioritizationFeeLamports: number;
  tipLamports: number; // the Jito tip in it, 0 without one
}

/**
 * Quote a swap of `amount` (base units). With a taker, the quote carries the instructions to build it for that wallet.
 * `slippage: 'rtse'` takes Jupiter's real-time estimate, capped at 0.5%.
 */
export async function quoteSwap(
  inputMint: string,
  outputMint: string,
  amount: bigint,
  options: { taker?: string; lane?: JupiterLane; slippage?: 'rtse' | 'fixed'; maxAccounts?: number } = {}
): Promise<SwapQuote> {
  const lane = options.lane ?? 'user';
  // The fee levels from how Hermes's own swaps landed (Engine IV): Jupiter's priority fee level and Jito's tip percentile
  const levels = lane === 'user' ? await feeLevels() : null;
  const protect = lane === 'user' && mevProtection();
  // A swap a wallet may sign carries a Jito tip. Read now, so the quote shows the tip its build will pay.
  const tip = protect ? tipLamports(levels?.tip) : Promise.resolve(0);
  const fee: SwapFee | null = levels ? { cu: levels.cu, tip: protect ? levels.tip : null } : null;
  const params = {
    inputMint,
    outputMint,
    amount: amount.toString(),
    taker: options.taker ?? QUOTE_TAKER,
    computeUnitPricePercentile: levels?.cu ?? 'high',
    // A swap that shares its transaction with a deposit or a withdrawal (Engine III) asks for a route with fewer
    // accounts, so both fit in Solana's 1,232 bytes
    ...(options.maxAccounts ? { maxAccounts: options.maxAccounts } : {}),
  };
  // A swap a wallet will sign takes the slippage Hermes's own fills support for its pair and size, once there are enough
  // of them (Engine IV, services/fills.ts), else Jupiter's live estimate
  const signed = !!options.taker && lane === 'user';
  const learns = signed && options.slippage === 'rtse';
  let size = learns ? await inputSize(inputMint, amount) : null;
  let learned = size ? await learnedSlippageBps(inputMint, outputMint, size, MAX_SLIPPAGE_BPS) : null;
  const build = (slippageBps: number | 'rtse') => clients[lane].get<BuildResponse>('/build', { params: { ...params, slippageBps } });
  // DFlow's price, asked alongside Jupiter's build (services/dflow.ts): for a swap a wallet will sign, to build the better
  // route, and for a quote a wallet reviews, to say what the next best route would pay
  const asksDflow = signed && !options.maxAccounts;
  const dflowPrice = lane === 'user' && !options.maxAccounts ? dflowOut(inputMint, outputMint, amount) : Promise.resolve(null);
  const jupiterOut = (d: BuildResponse) => BigInt(d.outAmount);
  let alt: SwapQuote['alt'] = null;
  let { data } = await build(learned ?? (options.slippage === 'rtse' ? 'rtse' : FIXED_SLIPPAGE_BPS));
  // The estimate looser than Hermes allows: build again at the cap
  if (learned === null && options.slippage === 'rtse' && Number(data?.slippageBps) > MAX_SLIPPAGE_BPS) {
    ({ data } = await build(MAX_SLIPPAGE_BPS));
  }
  if (!data?.outAmount || !data.swapInstruction) throw new DepositError('Jupiter returned no route for this swap. Try again shortly.', 502);
  // An input priced only through its output (a staking token, a jl token): the size is known now
  if (learns && !size) {
    size = await swapSize(inputMint, outputMint, BigInt(data.inAmount), BigInt(data.outAmount));
    learned = await learnedSlippageBps(inputMint, outputMint, size, MAX_SLIPPAGE_BPS);
    if (learned !== null && learned !== Number(data.slippageBps)) {
      const again = (await build(learned)).data;
      if (again?.outAmount && again.swapInstruction) data = again;
      else learned = null;
    }
  }
  // A second router (services/dflow.ts): DFlow's route at the same slippage, taken only when it pays out more and its
  // minimum is no lower. A swap sharing its transaction (maxAccounts) stays on Jupiter, whose route sizes are measured.
  // Its instructions are fetched only when its price beat Jupiter's, so a swap Jupiter wins waits on nothing more.
  const dflowQuoted = await dflowPrice;
  if (dflowQuoted !== null && dflowQuoted > 0n) alt = { label: 'DFlow', outAmount: dflowQuoted };
  if (asksDflow && (dflowQuoted ?? 0n) > jupiterOut(data)) {
    const other = await dflowBuild(inputMint, outputMint, amount, options.taker!, Number(data.slippageBps), levels?.cu ?? 'high', MAX_PRIORITY_FEE_LAMPORTS);
    if (other && BigInt(other.outAmount) > jupiterOut(data) && BigInt(other.otherAmountThreshold) >= BigInt(data.otherAmountThreshold)) {
      alt = { label: 'Jupiter', outAmount: jupiterOut(data) };
      data = other as unknown as BuildResponse;
    }
  }
  const quote: SwapQuote = {
    inputMint,
    outputMint,
    taker: options.taker ?? null,
    inAmount: BigInt(data.inAmount),
    outAmount: BigInt(data.outAmount),
    minOutAmount: BigInt(data.otherAmountThreshold),
    slippageBps: Number(data.slippageBps),
    priceImpactPct: Math.abs(Number(data.priceImpactPct)) * 100,
    routeLabels: (data.routePlan || []).map((step) => step.swapInfo?.label).filter((label): label is string => !!label),
    alt,
    tipLamports: await tip,
    fee,
    build: data,
  };
  // Kept a few minutes, so what this swap really fills at, and how it lands, can be measured once its transaction does
  if (signed) {
    expectSwap(
      data.swapInstruction,
      quote,
      size ?? (await swapSize(inputMint, outputMint, quote.inAmount, quote.outAmount)),
      learned !== null,
      fee
    );
  }
  return quote;
}

function toInstruction(ix: JupiterInstruction): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: ix.accounts.map((account) => ({ pubkey: new PublicKey(account.pubkey), isSigner: account.isSigner, isWritable: account.isWritable })),
    data: Buffer.from(ix.data, 'base64'),
  });
}

/**
 * A quoted swap's own instructions (setup, swap, cleanup) and its lookup tables, to share a transaction with a
 * withdrawal or a deposit (services/fuse.ts)
 */
export function swapParts(quote: SwapQuote): { instructions: TransactionInstruction[]; tables: AddressLookupTableAccount[] } {
  const build = quote.build;
  const instructions = [
    ...(build.setupInstructions ?? []),
    build.swapInstruction,
    ...(build.cleanupInstruction ? [build.cleanupInstruction] : []),
    ...(build.otherInstructions ?? []),
  ].map(toInstruction);
  return { instructions, tables: lookupTables(build) };
}

function lookupTables(build: BuildResponse): AddressLookupTableAccount[] {
  return Object.entries(build.addressesByLookupTableAddress ?? {}).map(
    ([key, addresses]) =>
      new AddressLookupTableAccount({
        key: new PublicKey(key),
        state: {
          addresses: addresses.map((address) => new PublicKey(address)),
          deactivationSlot: BigInt('18446744073709551615'),
          lastExtendedSlot: 0,
          lastExtendedSlotStartIndex: 0,
        },
      })
  );
}

// The swap's recent blockhash and Jupiter's compute unit price (micro-lamports)
export function swapTiming(quote: SwapQuote): { recentBlockhash: string; lastValidBlockHeight: number; microLamports: number } {
  const build = quote.build;
  return {
    recentBlockhash: bs58.encode(Uint8Array.from(build.blockhashWithMetadata.blockhash)),
    lastValidBlockHeight: build.blockhashWithMetadata.lastValidBlockHeight,
    microLamports: unitPrice(build.computeBudgetInstructions),
  };
}

// Whether a transaction fits Solana's 1,232-byte limit. web3.js serializes past it without complaint (up to its own
// 2,048-byte buffer), and the network then refuses it, so the bytes are counted here.
export function fits(transaction: VersionedTransaction): boolean {
  try {
    return transaction.serialize().length <= PACKET_DATA_SIZE;
  } catch {
    return false;
  }
}

// Jupiter's compute unit price (micro-lamports), from its SetComputeUnitPrice instruction
function unitPrice(instructions: JupiterInstruction[] = []): number {
  for (const ix of instructions) {
    const data = Buffer.from(ix.data, 'base64');
    if (ix.programId === ComputeBudgetProgram.programId.toBase58() && data[0] === 3 && data.length >= 9) {
      return Number(data.readBigUInt64LE(1));
    }
  }
  return 0;
}

/**
 * Put a quoted swap together for its taker: compute budget, Jupiter's setup, swap and cleanup instructions, the user
 * paying and signing alone. Simulated before it is returned. `after` adds Hermes's own instructions at the end (closing
 * a token account the swap emptied), checked by the same simulation. Last comes the Jito tip with the DontFront marker.
 */
export async function buildSwap(
  quote: SwapQuote,
  connection: Connection,
  describe: (logs: string[]) => string,
  extra: { after?: TransactionInstruction[]; smallerRoute?: boolean } = {}
): Promise<BuiltSwap> {
  if (!quote.taker) throw new Error('a swap is built only from a quote with its taker');
  const user = new PublicKey(quote.taker);
  const build = quote.build;
  const body = [
    ...(build.setupInstructions ?? []),
    build.swapInstruction,
    ...(build.cleanupInstruction ? [build.cleanupInstruction] : []),
    ...(build.otherInstructions ?? []),
  ]
    .map(toInstruction)
    .concat(extra.after ?? []);
  const tables = lookupTables(build);
  // The tip rides in the swap's own transaction, last, so it is paid only when the swap goes through. Jito reads a tip
  // only from the transaction's own accounts, so a tip account the lookup tables hold is passed over.
  const inTables = new Set(Object.values(build.addressesByLookupTableAddress ?? {}).flat());
  let tip = quote.tipLamports > 0 ? await tipInstruction(user, quote.tipLamports, inTables) : null;
  const recentBlockhash = bs58.encode(Uint8Array.from(build.blockhashWithMetadata.blockhash));
  let price = unitPrice(build.computeBudgetInstructions);

  // `mark`: Hermes's mark (services/hermes-mark.ts) in place of the tip, for a swap that goes without one: its own
  // instruction, or the lean mark (33 bytes, on the compute limit) when only that fits
  let mark: false | 'full' | 'lean' = false;
  const assemble = (limit: number, microLamports: number) => {
    const budget = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: limit }),
      ...(microLamports > 0 ? [ComputeBudgetProgram.setComputeUnitPrice({ microLamports })] : []),
    ];
    const head = mark === 'lean' ? leanMarked(user, budget) ?? budget : budget;
    const message = new TransactionMessage({
      payerKey: user,
      recentBlockhash,
      instructions: [...head, ...body, ...(tip ? [tip] : mark === 'full' ? [markInstruction(user)] : [])],
    }).compileToV0Message(tables);
    return new VersionedTransaction(message);
  };
  // Without the tip the swap carries Hermes's mark instead: its own instruction when it fits, else the lean mark
  const markWithoutTip = () => {
    mark = false;
    if (tip || !markOn() || carriesMark(body)) return;
    for (const kind of ['full', 'lean'] as const) {
      mark = kind;
      if (fits(assemble(MAX_COMPUTE_UNITS, price))) return;
    }
    // Last, the lean mark without the priority fee's instruction (12 bytes): the swap pays the base fee, a little
    // slower in a busy block, and fills the same
    if (price > 0 && fits(assemble(MAX_COMPUTE_UNITS, 0))) {
      logger.info(`Swap marked without its priority fee (${quote.inputMint} -> ${quote.outputMint}): only then the mark fits`);
      price = 0;
      return;
    }
    mark = false;
  };

  // Simulate with room to spare, then set the limit from what the swap used. The tip and its marker take about 80
  // bytes: a route too large with them goes without them, unprotected, rather than not at all.
  let trial = assemble(MAX_COMPUTE_UNITS, price);
  if (tip && !fits(trial)) {
    logger.warn(`Swap too large with the Jito tip (${quote.inputMint} -> ${quote.outputMint}): built without it`);
    tip = null;
    trial = assemble(MAX_COMPUTE_UNITS, price);
  }
  if (!fits(trial)) throw new DepositError('This swap route is too large for one transaction. Try again shortly or try a smaller amount.', 502);
  markWithoutTip();
  // Too large for the tip and for Hermes's mark, so nothing on chain would show it as Hermes's: ask Jupiter for a route
  // with fewer accounts, and take it only when it gives the user at least as much, at least as surely
  if (!tip && !mark && markOn() && !carriesMark(body) && !extra.smallerRoute) {
    const smaller = await smallerRoute(quote);
    if (smaller) return buildSwap(smaller, connection, describe, { ...extra, smallerRoute: true });
    logger.warn(`Swap built without a mark (${quote.inputMint} -> ${quote.outputMint}): no smaller route as good`);
  }
  trial = assemble(MAX_COMPUTE_UNITS, price);
  let simulation = await connection.simulateTransaction(trial, { sigVerify: false, replaceRecentBlockhash: true });
  // A wallet short of SOL for the fee tries once more with the base fee alone: no priority fee and no Jito tip, so the
  // swap goes the usual way, a little slower in a busy block, rather than not at all (services/fee-sol.ts)
  if (simulation.value.err && lacksSol(simulation.value.err, simulation.value.logs) && (price > 0 || tip)) {
    logger.warn(`Swap short of SOL for its fees (${quote.inputMint} -> ${quote.outputMint}): trying the base fee alone`);
    price = 0;
    tip = null;
    markWithoutTip();
    trial = assemble(MAX_COMPUTE_UNITS, 0);
    simulation = await connection.simulateTransaction(trial, { sigVerify: false, replaceRecentBlockhash: true });
  }
  if (simulation.value.err) {
    const logs = simulation.value.logs ?? [];
    logger.warn(`Swap failed simulation (${quote.inputMint} -> ${quote.outputMint}): ${JSON.stringify({ err: simulation.value.err, logs: logs.slice(-4) })}`);
    if (lacksSol(simulation.value.err, logs)) throw noSolError(await feeSol(user, [quote.outputMint]));
    throw new SimulationError(describe(logs.concat(JSON.stringify(simulation.value.err))), 422);
  }
  const used = simulation.value.unitsConsumed ?? MAX_COMPUTE_UNITS;
  const limit = Math.min(MAX_COMPUTE_UNITS, Math.ceil(used * 1.2) + 2_000);
  const microLamports = Math.min(price, Math.floor((MAX_PRIORITY_FEE_LAMPORTS * 1_000_000) / limit));
  // Only the two compute budget numbers change, and they keep their size, so the final transaction fits too
  const transaction = assemble(limit, microLamports);
  const serialized = Buffer.from(transaction.serialize());
  // Hermes put it together, so this holds by construction. Checked anyway: the wallet signs it.
  assertUserOnlySigner(serialized.toString('base64'), user.toBase58());
  // The browser sends through Jito only a swap whose marker it can see among the transaction's own accounts
  if (tip && !transaction.message.staticAccountKeys.some((key) => key.equals(DONT_FRONT))) {
    throw new Error('the DontFront marker ended up outside the static accounts');
  }

  return {
    transaction: serialized.toString('base64'),
    lastValidBlockHeight: build.blockhashWithMetadata.lastValidBlockHeight,
    prioritizationFeeLamports: Math.ceil((microLamports * limit) / 1_000_000),
    tipLamports: tip ? quote.tipLamports : 0,
  };
}

/**
 * The same swap on a route with fewer accounts, so the transaction has room for its tip or Hermes's mark. Taken only when
 * it pays out no less and its minimum is no lower: the mark never costs the user anything. Null otherwise.
 */
async function smallerRoute(quote: SwapQuote): Promise<SwapQuote | null> {
  for (const maxAccounts of [40, 30, 20]) {
    try {
      const again = await quoteSwap(quote.inputMint, quote.outputMint, quote.inAmount, {
        taker: quote.taker ?? undefined,
        lane: 'user',
        slippage: 'rtse',
        maxAccounts,
      });
      if (again.outAmount >= quote.outAmount && again.minOutAmount >= quote.minOutAmount) return again;
    } catch {
      // no route at this size: try a smaller one
    }
  }
  return null;
}

// A transaction the user signs must need the user's signature and no one else's
export function assertUserOnlySigner(transaction: string | undefined, userPublicKey: string): void {
  if (!transaction) throw new DepositError('The swap provider is unavailable. Try again shortly.', 503);
  let parsed: VersionedTransaction;
  try {
    parsed = VersionedTransaction.deserialize(Buffer.from(transaction, 'base64'));
  } catch {
    throw new DepositError('The swap provider returned an unreadable transaction. Try again shortly.', 502);
  }
  const user = new PublicKey(userPublicKey);
  if (parsed.message.header.numRequiredSignatures !== 1 || !parsed.message.staticAccountKeys[0].equals(user)) {
    logger.warn(`Swap for ${userPublicKey} had unexpected signers`);
    throw new DepositError('The swap provider returned an unexpected transaction. Try again shortly.', 502);
  }
}

/**
 * What the route Hermes took pays over the next best one it checked, for the review: the other router, and how much
 * less it pays in basis points. Undefined when Hermes asked no other router or it paid as much.
 */
export function beatOf(swap: { outAmount: bigint; alt: SwapQuote['alt'] }): { label: string; bps: number } | undefined {
  if (!swap.alt || swap.alt.outAmount <= 0n || swap.alt.outAmount >= swap.outAmount) return undefined;
  const bps = (Number(swap.outAmount - swap.alt.outAmount) / Number(swap.outAmount)) * 10_000;
  return bps >= 0.01 && bps < 500 ? { label: swap.alt.label, bps: Math.round(bps * 100) / 100 } : undefined;
}
