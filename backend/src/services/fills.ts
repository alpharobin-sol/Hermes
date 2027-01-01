import { createHash } from 'crypto';
import bs58 from 'bs58';
import { PublicKey, VersionedTransactionResponse } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';
import { tokenPrices } from './rates';
import { InputToken, ROUTES, TOKENS } from '../registry/routes';
import { DONT_FRONT, TipLevel } from './jito';

/**
 * FILLS (Engine IV)
 * What every swap Hermes builds was quoted at, against what really landed. When Hermes builds a swap for a wallet it
 * keeps the quote for a few minutes, keyed by the swap's own instruction. When that transaction is matched on chain
 * (services/usage.ts), Hermes reads what the wallet received and counts the gap in basis points, per day, pair, size
 * and path: never the wallet, never the signature. A swap the network's test run refused for slippage is counted too.
 *
 * From the counts Hermes sets slippage (learnedSlippageBps): once a pair and size has enough landed swaps and almost
 * none refused, the limit is the 95th percentile of what they really fell short, plus a margin, never above 0.5%.
 * Until then it is Jupiter's live estimate. Plain counts Hermes can show, never a model it can't explain.
 *
 * The same counts rank paths (expectedShortfall): a swap's quote less what that pair and size (or that path of venues)
 * really fell short on average, once it has enough landed swaps, so a direct deposit and a swap, or two routes, are
 * compared on what lands. And how the swaps landed sets their fees (feeLevels): how each was sent, whether it landed,
 * and how long it took from the send to landing, per day, path and fee level, never the wallet or the signature.
 */

export const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const SLIPPAGE_ERROR = 6001; // Jupiter's SlippageToleranceExceeded (0x1771)
const SYSTEM_PROGRAM = '11111111111111111111111111111111';
const KEEP_MS = 15 * 60 * 1000; // a quote waits this long for its build to be recorded
const MAX_KEPT = 5000;
export const MIN_FILLS = 20; // landed swaps a pair and size needs before Hermes sets its slippage
const MAX_REFUSED_SHARE = 0.02; // more refused than this and Jupiter's estimate stays
const MARGIN_BPS = 5;
const FLOOR_BPS = 10;
const WINDOW_DAYS = 30;
// A gap beyond this is a measuring error (an account Hermes can't attribute), counted apart, never in the histogram
const MEASURABLE_BPS = 500;

// Histogram of what landed swaps fell short of their quote, in basis points: each bin's upper edge
export const BIN_EDGES = [-10, -2, 0, 2, 5, 10, 20, 35, 50, 100, Infinity];
export const SIZES = ['<$10', '$10-100', '$100-1k', '$1k-10k', '$10k+', 'unpriced'] as const;

export interface SwapExpect {
  input: string; // mints
  output: string;
  pair: string; // "SOL>JitoSOL"
  size: (typeof SIZES)[number];
  path: string; // "BisonFi > Manifest"
  quoted: string; // outAmount, base units
  min: string;
  slippageBps: number;
  learned: boolean; // slippage set from Hermes's own fills
  tipLamports: number; // the tip quoted; what landed is read from the transaction (a swap too large for it has none)
  deposited?: string; // what a deposit in the same transaction took of the output, base units
  fee?: SwapFee; // the fee levels it was built at, so its landing counts toward them
  edge?: number; // what this route paid over the next best one Hermes checked, as a share of what it pays
}

// Jupiter's priority fee level and Jito's tip percentile a swap was built at. tip null: no tip (MEV protection off).
export type CuLevel = 'high' | 'veryHigh';
export interface SwapFee {
  cu: CuLevel;
  tip: TipLevel | null;
}

const kept = new Map<string, { expect: SwapExpect; at: number }>();

// A path of venues as fills count it: the first three of Jupiter's route labels
export function pathOf(labels: string[]): string {
  return labels.slice(0, 3).join(' > ') || 'Jupiter';
}

// The same hash usage.ts keeps of each instruction: its program and data
export function instructionHash(program: string, data: Uint8Array): string {
  return createHash('sha256').update(program).update(':').update(bs58.encode(data)).digest('hex').slice(0, 24);
}

let symbols: Map<string, string> | null = null;
function symbolOf(mint: string): string {
  if (!symbols) {
    symbols = new Map();
    for (const token of Object.values(TOKENS)) symbols.set(token.mint, token.symbol);
    for (const route of ROUTES) if (route.receipt) symbols.set(route.receipt.mint, route.receipt.symbol);
  }
  return symbols.get(mint) ?? `${mint.slice(0, 4)}…`;
}

async function usdOf(mint: string, raw: bigint): Promise<number | null> {
  const token = Object.values(TOKENS).find((t) => t.mint === mint);
  if (!token) return null;
  try {
    const price = (await tokenPrices.get())?.get(token.symbol as InputToken);
    return price ? (Number(raw) / 10 ** token.decimals) * price : null;
  } catch {
    return null;
  }
}

export function sizeOf(usd: number | null): SwapExpect['size'] {
  if (usd === null || !Number.isFinite(usd)) return 'unpriced';
  if (usd < 10) return '<$10';
  if (usd < 100) return '$10-100';
  if (usd < 1000) return '$100-1k';
  if (usd < 10_000) return '$1k-10k';
  return '$10k+';
}

// A swap's size from its input alone: null when the input is not SOL, USDC or USDT (its output decides, once quoted)
export async function inputSize(input: string, inAmount: bigint): Promise<SwapExpect['size'] | null> {
  const usd = await usdOf(input, inAmount);
  return usd === null ? null : sizeOf(usd);
}

// A swap's size in USD: its input when that is SOL, USDC or USDT, else its output
export async function swapSize(input: string, output: string, inAmount: bigint, outAmount: bigint): Promise<SwapExpect['size']> {
  return sizeOf((await usdOf(input, inAmount)) ?? (await usdOf(output, outAmount)));
}

/**
 * Keep a quote a wallet may sign, so its fill can be measured once the transaction lands
 */
export function expectSwap(
  swap: { programId: string; data: string },
  quote: { inputMint: string; outputMint: string; outAmount: bigint; minOutAmount: bigint; slippageBps: number; routeLabels: string[]; tipLamports: number; alt?: { outAmount: bigint } | null },
  size: SwapExpect['size'],
  learned: boolean,
  fee: SwapFee | null = null
): void {
  const now = Date.now();
  if (kept.size >= MAX_KEPT) for (const [key, entry] of kept) if (now - entry.at > KEEP_MS || kept.size >= MAX_KEPT) kept.delete(key);
  kept.set(instructionHash(swap.programId, Buffer.from(swap.data, 'base64')), {
    at: now,
    expect: {
      input: quote.inputMint,
      output: quote.outputMint,
      pair: `${symbolOf(quote.inputMint)}>${symbolOf(quote.outputMint)}`,
      size,
      path: pathOf(quote.routeLabels),
      quoted: quote.outAmount.toString(),
      min: quote.minOutAmount.toString(),
      slippageBps: quote.slippageBps,
      learned,
      tipLamports: quote.tipLamports,
      ...(fee ? { fee } : {}),
      ...(quote.alt && quote.alt.outAmount > 0n && quote.alt.outAmount < quote.outAmount
        ? { edge: Number(quote.outAmount - quote.alt.outAmount) / Number(quote.outAmount) }
        : {}),
    },
  });
}

// A deposit in the same transaction takes `raw` of the swap's output: what landed is what stays in the wallet plus it
export function expectDeposited(swap: { programId: string; data: string }, raw: bigint): void {
  const entry = kept.get(instructionHash(swap.programId, Buffer.from(swap.data, 'base64')));
  if (entry) entry.expect.deposited = raw.toString();
}

// The quote behind a built transaction, found by its instructions' hashes
export function expectationFor(fingerprint: string[]): SwapExpect | null {
  for (const hash of fingerprint) {
    const entry = kept.get(hash);
    if (entry && Date.now() - entry.at <= KEEP_MS) return entry.expect;
  }
  return null;
}

// ---------- Measuring what landed ----------

export type Fill =
  | { kind: 'landed'; bps: number }
  | { kind: 'unmeasured' }
  | { kind: 'refused' } // slippage: Jupiter's minimum not met, on chain or in the network's test run
  | { kind: 'failed' };

// Jupiter's slippage error in a failed transaction's error
export function isSlippageError(err: unknown, programs: string[]): boolean {
  const instruction = (err as { InstructionError?: [number, { Custom?: number } | string] } | null)?.InstructionError;
  if (!instruction) return false;
  const [index, detail] = instruction;
  return typeof detail === 'object' && detail?.Custom === SLIPPAGE_ERROR && programs[index] === JUPITER_PROGRAM;
}

// The Jito tip in a landed transaction: the System transfer that carries the DontFront marker (services/jito.ts)
function tipPaid(keys: PublicKey[], instructions: { programIdIndex: number; accountKeyIndexes: number[]; data: Uint8Array }[]): bigint {
  let tip = 0n;
  for (const ix of instructions) {
    if (keys[ix.programIdIndex]?.toBase58() !== SYSTEM_PROGRAM || ix.data.length !== 12) continue;
    const data = Buffer.from(ix.data);
    if (data.readUInt32LE(0) !== 2 || !ix.accountKeyIndexes.some((i) => keys[i]?.equals(DONT_FRONT))) continue;
    tip += data.readBigUInt64LE(4);
  }
  return tip;
}

/**
 * What the transaction's fee payer received of the swap's output, against the quote, in basis points short (negative:
 * more than quoted). A token is the wallet's token accounts for it before and after. SOL is the wallet's change with
 * the fee and the tip added back, accounts the transaction opened added back and accounts it closed taken out.
 */
export function measure(expect: SwapExpect, tx: VersionedTransactionResponse): Fill {
  const meta = tx.meta;
  if (!meta) return { kind: 'unmeasured' };
  const message = tx.transaction.message;
  const keys = message.getAccountKeys({ accountKeysFromLookups: meta.loadedAddresses }).keySegments().flat();
  const programs = message.compiledInstructions.map((ix) => keys[ix.programIdIndex]?.toBase58() ?? '');
  if (meta.err) return isSlippageError(meta.err, programs) ? { kind: 'refused' } : { kind: 'failed' };

  const payer = keys[0] as PublicKey;
  let received: bigint;
  if (expect.output === TOKENS.SOL.mint) {
    received =
      BigInt(meta.postBalances[0]) - BigInt(meta.preBalances[0]) + BigInt(meta.fee) + tipPaid(keys as PublicKey[], message.compiledInstructions);
    for (let i = 1; i < keys.length; i++) {
      const pre = BigInt(meta.preBalances[i] ?? 0);
      const post = BigInt(meta.postBalances[i] ?? 0);
      if (pre === 0n && post > 0n) received += post; // opened, its rent paid by the wallet
      if (pre > 0n && post === 0n) received -= pre; // closed, its rent back to the wallet
    }
  } else {
    const owned = (balances: typeof meta.postTokenBalances) =>
      (balances ?? [])
        .filter((b) => b.mint === expect.output && b.owner === payer.toBase58())
        .reduce((sum, b) => sum + BigInt(b.uiTokenAmount.amount), 0n);
    received = owned(meta.postTokenBalances) - owned(meta.preTokenBalances);
  }
  received += BigInt(expect.deposited ?? '0');

  const quoted = BigInt(expect.quoted);
  if (quoted <= 0n) return { kind: 'unmeasured' };
  const bps = Number(((quoted - received) * 1_000_000n) / quoted) / 100;
  return Math.abs(bps) > MEASURABLE_BPS ? { kind: 'unmeasured' } : { kind: 'landed', bps };
}

export function binOf(bps: number): number {
  return BIN_EDGES.findIndex((edge) => bps <= edge);
}

export type SentVia = 'jito' | 'jito-rpc' | 'rpc' | 'wallet';
export const SENT_VIA: readonly SentVia[] = ['jito', 'jito-rpc', 'rpc', 'wallet'];

const UPSERT = `insert into swap_fills (day, pair, size, path, landed, refused, failed, unmeasured, sum_bps, sum_sq, min_bps, max_bps,
    sum_slippage, learned, hist, via_jito, via_jito_rpc, via_rpc, via_wallet)
  values (current_date, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11, $12, $13, $14, $15, $16, $17)
  on conflict (day, pair, size, path) do update set
    via_jito = swap_fills.via_jito + excluded.via_jito,
    via_jito_rpc = swap_fills.via_jito_rpc + excluded.via_jito_rpc,
    via_rpc = swap_fills.via_rpc + excluded.via_rpc,
    via_wallet = swap_fills.via_wallet + excluded.via_wallet,
    landed = swap_fills.landed + excluded.landed,
    refused = swap_fills.refused + excluded.refused,
    failed = swap_fills.failed + excluded.failed,
    unmeasured = swap_fills.unmeasured + excluded.unmeasured,
    sum_bps = swap_fills.sum_bps + excluded.sum_bps,
    sum_sq = swap_fills.sum_sq + excluded.sum_sq,
    min_bps = least(swap_fills.min_bps, excluded.min_bps),
    max_bps = greatest(swap_fills.max_bps, excluded.max_bps),
    sum_slippage = swap_fills.sum_slippage + excluded.sum_slippage,
    learned = swap_fills.learned + excluded.learned,
    hist = (select array_agg(a + b order by i) from unnest(swap_fills.hist, excluded.hist) with ordinality as t(a, b, i))`;

/**
 * Count one swap's fill. Aggregates only: the day, the pair, the size, the path and the gap.
 */
export async function recordFill(expect: SwapExpect, fill: Fill, via?: SentVia | null): Promise<void> {
  try {
    if (!pool || !(await dbReady())) return;
    const hist = BIN_EDGES.map(() => 0);
    const landed = fill.kind === 'landed';
    if (landed) hist[binOf(fill.bps)] = 1;
    const bps = landed ? fill.bps : 0;
    await pool.query(UPSERT, [
      expect.pair,
      expect.size,
      expect.path,
      landed ? 1 : 0,
      fill.kind === 'refused' ? 1 : 0,
      fill.kind === 'failed' ? 1 : 0,
      fill.kind === 'unmeasured' ? 1 : 0,
      bps,
      bps * bps,
      landed ? bps : null,
      landed ? expect.slippageBps : 0,
      expect.learned ? 1 : 0,
      hist,
      ...SENT_VIA.map((v) => (landed && via === v ? 1 : 0)),
    ]);
    if (landed) logger.info(`Fill ${expect.pair} ${expect.size}: ${bps.toFixed(2)} bps short of its quote (${expect.path})`);
    else logger.info(`Fill ${expect.pair} ${expect.size}: ${fill.kind}`);
    stamp = 0; // read the counts again before the next quote
  } catch (error) {
    logger.warn(`Fill not counted: ${error instanceof Error ? error.message : error}`);
  }
}

// ---------- What Hermes learned ----------

export interface FillStats {
  pair: string;
  size: string;
  landed: number;
  refused: number;
  failed: number;
  unmeasured: number;
  meanBps: number | null;
  sdBps: number | null;
  minBps: number | null;
  maxBps: number | null;
  p95Bps: number | null; // upper edge of the bin the 95th percentile falls in
  meanSlippageBps: number | null;
  learned: number; // swaps that used a learned slippage
  slippageBps: number | null; // what Hermes sets now, null: Jupiter's estimate
  via: Record<SentVia, number>; // how the landed swaps were sent: Jito, Jito then the RPC after 20 s, the RPC, the wallet
  paths: { path: string; landed: number; meanBps: number | null }[];
}

interface Row {
  pair: string;
  size: string;
  path: string;
  landed: number;
  refused: number;
  failed: number;
  unmeasured: number;
  sum_bps: number;
  sum_sq: number;
  min_bps: number | null;
  max_bps: number | null;
  sum_slippage: number;
  learned: number;
  hist: number[];
  via_jito: number;
  via_jito_rpc: number;
  via_rpc: number;
  via_wallet: number;
}

let stamp = 0;
let rows: Row[] = [];
const READ_MS = 10 * 60 * 1000;

async function load(): Promise<Row[]> {
  if (Date.now() - stamp < READ_MS) return rows;
  stamp = Date.now();
  try {
    if (!pool || !(await dbReady())) return (rows = []);
    const { rows: read } = await pool.query(
      `select pair, size, path, landed, refused, failed, unmeasured, sum_bps, sum_sq, min_bps, max_bps, sum_slippage, learned, hist,
              via_jito, via_jito_rpc, via_rpc, via_wallet
         from swap_fills where day > current_date - $1::int`,
      [WINDOW_DAYS]
    );
    const merged = new Map<string, Row>();
    for (const r of read) {
      const key = `${r.pair}|${r.size}|${r.path}`;
      const row = merged.get(key);
      const hist: number[] = (r.hist ?? []).map(Number);
      if (!row) {
        merged.set(key, { ...r, sum_bps: Number(r.sum_bps), sum_sq: Number(r.sum_sq), sum_slippage: Number(r.sum_slippage), hist });
        continue;
      }
      row.landed += r.landed;
      row.refused += r.refused;
      row.failed += r.failed;
      row.unmeasured += r.unmeasured;
      row.sum_bps += Number(r.sum_bps);
      row.sum_sq += Number(r.sum_sq);
      row.sum_slippage += Number(r.sum_slippage);
      row.learned += r.learned;
      row.via_jito += r.via_jito;
      row.via_jito_rpc += r.via_jito_rpc;
      row.via_rpc += r.via_rpc;
      row.via_wallet += r.via_wallet;
      if (r.min_bps !== null) row.min_bps = row.min_bps === null ? r.min_bps : Math.min(row.min_bps, r.min_bps);
      if (r.max_bps !== null) row.max_bps = row.max_bps === null ? r.max_bps : Math.max(row.max_bps, r.max_bps);
      row.hist = row.hist.map((v, i) => v + (hist[i] ?? 0));
    }
    rows = [...merged.values()];
  } catch (error) {
    logger.warn(`Fills not read: ${error instanceof Error ? error.message : error}`);
  }
  return rows;
}

function combine(pair: string, size: string, group: Row[]): FillStats {
  const landed = group.reduce((s, r) => s + r.landed, 0);
  const refused = group.reduce((s, r) => s + r.refused, 0);
  const sum = group.reduce((s, r) => s + r.sum_bps, 0);
  const sq = group.reduce((s, r) => s + r.sum_sq, 0);
  const hist = BIN_EDGES.map((_, i) => group.reduce((s, r) => s + (r.hist[i] ?? 0), 0));
  const mean = landed ? sum / landed : null;
  let p95: number | null = null;
  if (landed) {
    let seen = 0;
    for (let i = 0; i < hist.length; i++) {
      seen += hist[i];
      if (seen >= landed * 0.95) {
        p95 = BIN_EDGES[i];
        break;
      }
    }
  }
  const mins = group.map((r) => r.min_bps).filter((v): v is number => v !== null);
  const maxes = group.map((r) => r.max_bps).filter((v): v is number => v !== null);
  const stats: FillStats = {
    pair,
    size,
    landed,
    refused,
    failed: group.reduce((s, r) => s + r.failed, 0),
    unmeasured: group.reduce((s, r) => s + r.unmeasured, 0),
    meanBps: mean,
    sdBps: landed > 1 && mean !== null ? Math.sqrt(Math.max(0, sq / landed - mean * mean)) : null,
    minBps: mins.length ? Math.min(...mins) : null,
    maxBps: maxes.length ? Math.max(...maxes) : null,
    p95Bps: p95 !== null && Number.isFinite(p95) ? p95 : null,
    meanSlippageBps: landed ? group.reduce((s, r) => s + r.sum_slippage, 0) / landed : null,
    learned: group.reduce((s, r) => s + r.learned, 0),
    slippageBps: null,
    via: {
      jito: group.reduce((s, r) => s + r.via_jito, 0),
      'jito-rpc': group.reduce((s, r) => s + r.via_jito_rpc, 0),
      rpc: group.reduce((s, r) => s + r.via_rpc, 0),
      wallet: group.reduce((s, r) => s + r.via_wallet, 0),
    },
    paths: group
      .map((r) => ({ path: r.path, landed: r.landed, meanBps: r.landed ? r.sum_bps / r.landed : null }))
      .sort((a, b) => b.landed - a.landed),
  };
  stats.slippageBps = slippageFrom(stats);
  return stats;
}

// The limit a pair and size has earned: its 95th percentile shortfall plus a margin, between 0.1% and `cap`. Null while
// it has too few landed swaps, too many refused, or a tail Hermes can't bound.
function slippageFrom(stats: FillStats, cap = 50): number | null {
  if (stats.landed < MIN_FILLS || stats.p95Bps === null) return null;
  if (stats.refused / (stats.landed + stats.refused) >= MAX_REFUSED_SHARE) return null;
  return Math.min(cap, Math.max(FLOOR_BPS, Math.ceil(Math.max(0, stats.p95Bps) + MARGIN_BPS)));
}

/**
 * Every pair and size Hermes has fills for over the last 30 days, with what it sets their slippage to
 */
export async function fillStats(): Promise<FillStats[]> {
  const read = await load();
  const groups = new Map<string, Row[]>();
  for (const row of read) {
    const key = `${row.pair}|${row.size}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()]
    .map(([key, group]) => {
      const [pair, size] = key.split('|');
      return combine(pair, size, group);
    })
    .sort((a, b) => b.landed + b.refused - (a.landed + a.refused));
}

/**
 * The slippage Hermes's own fills support for a swap of this pair and size, capped at `cap` (bps). Null: use Jupiter's
 * live estimate. The size's own fills first, then the pair's across sizes when the size alone has too few.
 */
export async function learnedSlippageBps(input: string, output: string, size: SwapExpect['size'], cap: number): Promise<number | null> {
  const read = await load();
  if (!read.length) return null;
  const pair = `${symbolOf(input)}>${symbolOf(output)}`;
  const own = read.filter((r) => r.pair === pair && r.size === size);
  const fromSize = own.length ? slippageFrom(combine(pair, size, own), cap) : null;
  if (fromSize !== null) return fromSize;
  // Across sizes, only fills of the same size or larger: a larger swap falls short at least as much as a smaller one
  const order = SIZES.indexOf(size);
  const sameOrLarger = read.filter((r) => r.pair === pair && r.size !== 'unpriced' && SIZES.indexOf(r.size as SwapExpect['size']) >= order);
  return sameOrLarger.length && size !== 'unpriced' ? slippageFrom(combine(pair, 'all', sameOrLarger), cap) : null;
}

/**
 * What a swap of this pair and size can be expected to fall short of its quote, in basis points (below zero: more than
 * quoted), from Hermes's own landed swaps over the last 30 days. The path's own mean when that path of venues has
 * enough landed swaps, else the pair and size across paths, else null: rank on the quote alone.
 */
export async function expectedShortfall(
  input: string,
  output: string,
  size: SwapExpect['size'],
  labels?: string[]
): Promise<{ bps: number; landed: number; scope: 'path' | 'pair' } | null> {
  if (size === 'unpriced') return null;
  const read = await load();
  if (!read.length) return null;
  const pair = `${symbolOf(input)}>${symbolOf(output)}`;
  const own = read.filter((r) => r.pair === pair && r.size === size);
  const mean = (group: Row[]) => {
    const landed = group.reduce((s, r) => s + r.landed, 0);
    return { landed, bps: landed ? group.reduce((s, r) => s + r.sum_bps, 0) / landed : 0 };
  };
  if (labels?.length) {
    const path = pathOf(labels);
    const onPath = mean(own.filter((r) => r.path === path));
    if (onPath.landed >= MIN_FILLS) return { ...onPath, scope: 'path' };
  }
  const all = mean(own);
  return all.landed >= MIN_FILLS ? { ...all, scope: 'pair' } : null;
}

// ---------- How swaps land: fees from what landed ----------

// Time from the send to the browser seeing it land, in milliseconds: each bin's upper edge
export const LAND_EDGES = [2_000, 5_000, 10_000, 20_000, 30_000, 60_000, Infinity];
const FEE_WINDOW_DAYS = 7;
export const MIN_SENDS = 20; // sends a fee level needs before Hermes judges it
const SLOW_JITO_SHARE = 0.1; // more Jito sends than this needing the RPC after 20 s: the tip goes up
const DROPPED_SHARE = 0.05; // more RPC or wallet sends than this never landing: the priority fee goes up
const SLOW_LAND_MS = 30_000; // or their 90th percentile taking longer than this

const UPSERT_SEND = `insert into swap_sends (day, via, cu, tip, landed, dropped, timed, sum_ms, hist)
  values (current_date, $1, $2, $3, $4, $5, $6, $7, $8)
  on conflict (day, via, cu, tip) do update set
    landed = swap_sends.landed + excluded.landed,
    dropped = swap_sends.dropped + excluded.dropped,
    timed = swap_sends.timed + excluded.timed,
    sum_ms = swap_sends.sum_ms + excluded.sum_ms,
    hist = (select array_agg(a + b order by i) from unnest(swap_sends.hist, excluded.hist) with ordinality as t(a, b, i))`;

/**
 * Count how one swap Hermes built went out and whether it landed: the day, how it was sent, the fee levels it was
 * built at, and the time from the send to landing when the browser saw it. A send nobody can attribute is skipped.
 */
export async function recordSend(expect: SwapExpect, via: SentVia | null, outcome: 'landed' | 'dropped', ms: number | null): Promise<void> {
  if (!via) return;
  try {
    if (!pool || !(await dbReady())) return;
    const fee: SwapFee = expect.fee ?? { cu: 'high', tip: expect.tipLamports > 0 ? 'p75' : null };
    const timed = outcome === 'landed' && ms !== null && ms >= 0 && ms <= 600_000;
    const hist = LAND_EDGES.map(() => 0);
    if (timed) hist[LAND_EDGES.findIndex((edge) => ms! <= edge)] = 1;
    await pool.query(UPSERT_SEND, [
      via,
      fee.cu,
      fee.tip ?? 'none',
      outcome === 'landed' ? 1 : 0,
      outcome === 'dropped' ? 1 : 0,
      timed ? 1 : 0,
      timed ? ms : 0,
      hist,
    ]);
    sendsStamp = 0;
  } catch (error) {
    logger.warn(`Send not counted: ${error instanceof Error ? error.message : error}`);
  }
}

interface SendRow {
  via: SentVia;
  cu: CuLevel;
  tip: TipLevel | 'none';
  landed: number;
  dropped: number;
  timed: number;
  sum_ms: number;
  hist: number[];
}

let sendsStamp = 0;
let sendRows: SendRow[] = [];

async function loadSends(): Promise<SendRow[]> {
  if (Date.now() - sendsStamp < READ_MS) return sendRows;
  sendsStamp = Date.now();
  try {
    if (!pool || !(await dbReady())) return (sendRows = []);
    const { rows: read } = await pool.query(
      `select via, cu, tip, sum(landed)::int landed, sum(dropped)::int dropped, sum(timed)::int timed, sum(sum_ms) sum_ms,
              (select array_agg(v order by i) from (select i, sum(h)::int v from swap_sends s2, unnest(s2.hist) with ordinality as t(h, i)
                 where s2.via = s.via and s2.cu = s.cu and s2.tip = s.tip and s2.day > current_date - $1::int group by i) x) hist
         from swap_sends s where day > current_date - $1::int group by via, cu, tip`,
      [FEE_WINDOW_DAYS]
    );
    sendRows = read.map((r) => ({ ...r, sum_ms: Number(r.sum_ms), hist: (r.hist ?? []).map(Number) }));
  } catch (error) {
    logger.warn(`Sends not read: ${error instanceof Error ? error.message : error}`);
  }
  return sendRows;
}

// The upper edge of the bin `share` of the timed landings fall within, null when none were timed
function landedWithin(hist: number[], timed: number, share: number): number | null {
  if (!timed) return null;
  let seen = 0;
  for (let i = 0; i < hist.length; i++) {
    seen += hist[i] ?? 0;
    if (seen >= timed * share) return LAND_EDGES[i];
  }
  return null;
}

export interface SendStats {
  via: SentVia;
  cu: CuLevel;
  tip: TipLevel | 'none';
  landed: number;
  dropped: number;
  timed: number;
  meanMs: number | null;
  p50Ms: number | null; // upper edge of the bin the median falls in
  p90Ms: number | null;
}

/** How Hermes's swaps went out and landed over the last 7 days, per send path and fee level */
export async function sendStats(): Promise<SendStats[]> {
  return (await loadSends())
    .map((r) => {
      const p50 = landedWithin(r.hist, r.timed, 0.5);
      const p90 = landedWithin(r.hist, r.timed, 0.9);
      return {
        via: r.via,
        cu: r.cu,
        tip: r.tip,
        landed: r.landed,
        dropped: r.dropped,
        timed: r.timed,
        meanMs: r.timed ? r.sum_ms / r.timed : null,
        p50Ms: p50 !== null && Number.isFinite(p50) ? p50 : null,
        p90Ms: p90 !== null && Number.isFinite(p90) ? p90 : null,
      };
    })
    .sort((a, b) => b.landed + b.dropped - (a.landed + a.dropped));
}

export interface FeeLevels {
  cu: CuLevel;
  tip: TipLevel;
  why: { cu: string; tip: string };
}

let levelsAt = 0;
let levels: FeeLevels | null = null;

/**
 * The fee levels a swap is built at now, from how Hermes's own swaps landed over the last 7 days:
 * - Jito's tip: the 75th percentile of recent landed tips, unless more than 1 in 10 of at least 20 swaps sent through
 *   Jito at that tip needed the RPC after 20 seconds or never landed. Then the 95th, under the same 0.0001 SOL cap.
 * - Jupiter's priority fee: its `high` level, unless more than 1 in 20 of at least 20 swaps sent through the RPC or
 *   the wallet at that level never landed, or 9 in 10 of them took over 30 seconds. Then `veryHigh`, under the same
 *   0.0002 SOL cap (services/compute-budget.ts).
 * Each level is judged on sends at the lower one, so once the lower one's sends age out of the 7 days Hermes tries it
 * again. Plain counts, explained in a line each.
 */
export async function feeLevels(): Promise<FeeLevels> {
  if (levels && Date.now() - levelsAt < READ_MS && sendsStamp !== 0) return levels;
  const read = await loadSends();
  levelsAt = Date.now();

  const jito = read.filter((r) => r.tip === 'p75' && (r.via === 'jito' || r.via === 'jito-rpc'));
  const jitoSent = jito.reduce((s, r) => s + r.landed + r.dropped, 0);
  const jitoSlow = jito.reduce((s, r) => s + (r.via === 'jito-rpc' ? r.landed : 0) + r.dropped, 0);
  const share = (part: number, whole: number) => `${part} of ${whole} (${Math.round((part / whole) * 100)}%)`;
  let tip: TipLevel = 'p75';
  let tipWhy = `Jito's 75th percentile: ${jitoSent} of ${MIN_SENDS} sends through Jito at that tip in 7 days, too few to judge yet`;
  if (jitoSent >= MIN_SENDS) {
    tip = jitoSlow / jitoSent > SLOW_JITO_SHARE ? 'p95' : 'p75';
    tipWhy =
      tip === 'p95'
        ? `Jito's 95th percentile: ${share(jitoSlow, jitoSent)} swaps sent through Jito at the 75th needed the RPC after 20 seconds or never landed`
        : `Jito's 75th percentile: ${share(jitoSlow, jitoSent)} swaps sent through Jito at that tip needed the RPC after 20 seconds or never landed`;
  }

  const plain = read.filter((r) => r.cu === 'high' && (r.via === 'rpc' || r.via === 'wallet'));
  const sent = plain.reduce((s, r) => s + r.landed + r.dropped, 0);
  const dropped = plain.reduce((s, r) => s + r.dropped, 0);
  const timed = plain.reduce((s, r) => s + r.timed, 0);
  const hist = LAND_EDGES.map((_, i) => plain.reduce((s, r) => s + (r.hist[i] ?? 0), 0));
  const p90 = landedWithin(hist, timed, 0.9);
  let cu: CuLevel = 'high';
  let cuWhy = `Jupiter's high level: ${sent} of ${MIN_SENDS} sends through the RPC or a wallet at that level in 7 days, too few to judge yet`;
  if (sent >= MIN_SENDS) {
    const slow = timed >= MIN_SENDS && p90 !== null && p90 > SLOW_LAND_MS;
    cu = dropped / sent > DROPPED_SHARE || slow ? 'veryHigh' : 'high';
    const landedIn = p90 === null ? 'landing time not measured' : Number.isFinite(p90) ? `9 in 10 landed within ${p90 / 1000} s` : '9 in 10 took over a minute';
    cuWhy = `${cu === 'veryHigh' ? "Jupiter's very high level" : "Jupiter's high level"}: ${share(dropped, sent)} swaps sent through the RPC or a wallet at the high level never landed, ${landedIn}`;
  }
  levels = { cu, tip, why: { cu: cuWhy, tip: tipWhy } };
  return levels;
}
