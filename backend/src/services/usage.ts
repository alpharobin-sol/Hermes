import { markOf } from './hermes-mark';
import { createHash, randomBytes } from 'crypto';
import { ComputeBudgetProgram, Connection, VersionedTransaction } from '@solana/web3.js';
import bs58 from 'bs58';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';
import { connection } from './rates';
import { usdPrice } from './usd-price';
import { depositCap, getRoute, InputToken } from '../registry/routes';
import { solanaNetwork } from '../config/runtime';
import { expectationFor, measure, recordFill, recordSend, SentVia, SwapExpect } from './fills';
import { markWallet, WalletAction } from './wallets';
import { LegPlan } from './legs';
import { requestSource } from './request-source';
import {
  priceTransactionBuild,
  recordTransactionBuild,
  recordTransactionLanded,
  recordTransactionMissing,
  recordTransactionSignature,
  useFingerprint,
} from './transactions';

/**
 * USAGE
 * What Hermes builds and what lands, counted per day and route, for the admin's Usage and Overview pages: the funnel
 * (built, signed, confirmed), the value routed into each protocol, how close deposits come to their cap, and why
 * builds fail. Never the wallet, never per-user rows: a build waits in usage_pending only until its transaction is
 * matched on chain or two hours pass, and then it is a count in usage_daily. Failure reasons lose their numbers and
 * addresses before they are counted. Starts counting the day it ships: there is nothing to count before. The wallet
 * that asked for a build, and the one that paid for a transaction that landed, go into the Users page's distinct
 * wallet count (services/wallets.ts), a sketch that keeps no wallet.
 *
 * A build is confirmed when the browser reports a signature and Hermes finds that transaction on chain, succeeded,
 * carrying every instruction Hermes built (compute budget aside: a wallet may set its own fees and add checks).
 */

// 'step': a transaction in the middle of a flow (a Pay with swap before its deposit, a Reroute's middle swap, a
// withdrawal's swap after it), kept only so its swap's fill is measured (services/fills.ts), never counted as usage
// gift and claim: claim links (services/claim-links.ts), a position sent to a link wallet and claimed from it
export type UsageKind = 'deposit' | 'split' | 'withdraw' | 'move' | 'move-out' | 'step' | 'gift' | 'claim';
const counts = (kind: string) => kind !== 'step';
// Money into a protocol route: what "value routed" counts
export const INFLOW_KINDS: UsageKind[] = ['deposit', 'split', 'move'];

const PENDING_MS = 2 * 60 * 60 * 1000;
const NEAR_CAP = 0.9;
const COMPUTE_BUDGET = ComputeBudgetProgram.programId.toBase58();
const historyConnection = process.env.SOLANA_HISTORY_RPC_URL
  ? new Connection(process.env.SOLANA_HISTORY_RPC_URL, 'confirmed')
  : connection;

const on = async () => !!pool && (await dbReady());

// Each instruction Hermes built, as a short hash of its program and data
function fingerprintOf(programs: string[], instructions: { programIdIndex: number; data: Uint8Array }[]): string[] {
  return instructions
    .map((ix) => ({ program: programs[ix.programIdIndex], data: ix.data }))
    .filter((ix) => ix.program && ix.program !== COMPUTE_BUDGET)
    .map((ix) => createHash('sha256').update(ix.program).update(':').update(bs58.encode(ix.data)).digest('hex').slice(0, 24));
}

// How a landed transaction's instructions read, for the transaction records' own checks (services/transactions.ts)
useFingerprint((tx) =>
  fingerprintOf(
    tx.transaction.message.staticAccountKeys.map((key) => key.toBase58()),
    tx.transaction.message.compiledInstructions.map((ix) => ({ programIdIndex: ix.programIdIndex, data: ix.data }))
  )
);

export function fingerprintTransaction(base64: string): string[] {
  return readTransaction(base64).fingerprint;
}

// Its instructions' fingerprint, and its fee payer: the user's wallet, since Hermes makes the user the fee payer
function readTransaction(base64: string): { fingerprint: string[]; feePayer: string | null; mark: 'swap' | 'hermes' | null } {
  const tx = VersionedTransaction.deserialize(Buffer.from(base64, 'base64'));
  const keys = tx.message.staticAccountKeys.map((key) => key.toBase58());
  return {
    fingerprint: fingerprintOf(
      keys,
      tx.message.compiledInstructions.map((ix) => ({ programIdIndex: ix.programIdIndex, data: ix.data }))
    ),
    feePayer: keys[0] ?? null,
    mark: markOf(tx),
  };
}

// What a landed transaction counts as for the Users page: a deposit, a withdrawal or a finished Reroute
const LANDED_AS: Partial<Record<string, WalletAction>> = { deposit: 'deposited', split: 'deposited', withdraw: 'withdrew', move: 'rerouted' };

// Jupiter's price, CoinGecko's when Jupiter refuses (services/usd-price.ts)
async function priceOf(token: InputToken): Promise<number | null> {
  return (await usdPrice(token))?.price ?? null;
}

const DAILY_UPSERT = `insert into usage_daily (day, kind, route_id, from_route_id, token, built, signed, confirmed, failed, volume, volume_usd, priced, near_cap, largest)
  values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
  on conflict (day, kind, route_id, from_route_id, token) do update set
    built = usage_daily.built + excluded.built,
    signed = usage_daily.signed + excluded.signed,
    confirmed = usage_daily.confirmed + excluded.confirmed,
    failed = usage_daily.failed + excluded.failed,
    volume = usage_daily.volume + excluded.volume,
    volume_usd = usage_daily.volume_usd + excluded.volume_usd,
    priced = usage_daily.priced + excluded.priced,
    near_cap = usage_daily.near_cap + excluded.near_cap,
    largest = greatest(usage_daily.largest, excluded.largest)`;

interface DailyDelta {
  built?: number;
  signed?: number;
  confirmed?: number;
  failed?: number;
  volume?: number;
  usd?: number | null;
  nearCap?: boolean;
  largest?: number;
}

async function addDaily(day: string, kind: string, routeId: string, fromRouteId: string, token: string, d: DailyDelta) {
  await pool!.query(DAILY_UPSERT, [
    day,
    kind,
    routeId,
    fromRouteId,
    token,
    d.built ?? 0,
    d.signed ?? 0,
    d.confirmed ?? 0,
    d.failed ?? 0,
    d.volume ?? 0,
    d.usd ?? 0,
    d.usd != null ? 1 : 0,
    d.nearCap ? 1 : 0,
    d.largest ?? 0,
  ]);
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Count a transaction Hermes built. Returns the id the browser reports its signature with, or null when usage is off.
 */
export async function recordBuild(input: {
  kind: UsageKind;
  routeId: string;
  fromRouteId?: string;
  token: InputToken;
  amount: number; // in `token`
  cap: number | null;
  transaction: string; // base64, the one whose landing settles the build
  // A Reroute in one transaction: what leaves its source route, in that route's token (its out leg)
  fromAmount?: number;
  // The wallet the record belongs to, when it isn't the fee payer: a claim's fee is paid by the link wallet
  wallet?: string;
  // What the route choice saved, in `token`: a deposit's best path over the next best one Hermes quoted
  saved?: number;
}): Promise<string | null> {
  const source = requestSource();
  try {
    const read = readTransaction(input.transaction);
    const { fingerprint, mark } = read;
    const feePayer = input.wallet ?? read.feePayer;
    // A wallet that asked for a transaction, for the Users page: counted as a keyed sketch, never kept
    markWallet(feePayer, 'built');
    if (!(await on())) return null;
    if (fingerprint.length === 0) return null;
    // The swap in it, if any, so what it fills at can be measured when it lands (Engine IV)
    const expect = expectationFor(fingerprint);
    if (!counts(input.kind) && !expect) return null;
    const priced = await usdPrice(input.token);
    const price = priced?.price ?? null;
    const id = randomBytes(12).toString('base64url');
    await pool!.query(
      `insert into usage_pending (id, kind, route_id, from_route_id, token, amount, usd, cap, fingerprint, expect) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        id,
        input.kind,
        input.routeId,
        input.fromRouteId ?? '',
        input.token,
        input.amount,
        price !== null ? input.amount * price : null,
        input.cap,
        fingerprint,
        expect ? JSON.stringify(expect) : null,
      ]
    );
    if (counts(input.kind)) await addDaily(today(), input.kind, input.routeId, input.fromRouteId ?? '', input.token, { built: 1 });
    // The admin's record of this transaction, with the wallet that pays for it (services/transactions.ts), and its
    // protocol legs for partner reporting (services/legs.ts)
    const usd = price !== null ? input.amount * price : null;
    // What routing saved: given by the caller (a deposit's best path over its next best), else the swap's edge over the
    // other router Hermes asked, as a share of the amount
    const saved = input.saved ?? (expect?.edge && expect.edge > 0 && expect.edge < 0.05 ? expect.edge * input.amount : undefined);
    const legs: LegPlan[] = [];
    if (input.kind === 'deposit' || input.kind === 'split' || input.kind === 'move')
      legs.push({ leg: 'in', routeId: input.routeId, token: input.token, amount: input.amount, usd });
    if (input.kind === 'withdraw' || input.kind === 'move-out') legs.push({ leg: 'out', routeId: input.routeId, token: input.token, amount: input.amount, usd });
    const from = input.kind === 'move' && input.fromAmount != null && input.fromRouteId ? getRoute(input.fromRouteId) : undefined;
    if (from) {
      const fromPrice = await priceOf(from.token);
      legs.push({ leg: 'out', routeId: from.id, token: from.token, amount: input.fromAmount!, usd: fromPrice !== null ? input.fromAmount! * fromPrice : null });
    }
    void recordTransactionBuild({
      buildId: id,
      kind: input.kind,
      routeId: input.routeId,
      fromRouteId: input.fromRouteId ?? null,
      token: input.token,
      amount: input.amount,
      usd: price !== null ? input.amount * price : null,
      priceSource: priced?.source ?? null,
      feePayer,
      fingerprint,
      mark,
      legs,
      saved: saved ?? null,
      source,
    });
    return id;
  } catch (error) {
    logger.warn(`Usage build not counted: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

/**
 * Count a deposit into a registry route: its token and cap come from the registry
 */
export async function recordRouteBuild(
  kind: UsageKind,
  routeId: string,
  amount: number,
  transaction: string,
  fromRouteId?: string,
  // A Reroute in one transaction: what leaves the source route, in its token. A Reroute in steps leaves it out: its
  // first step (move-out) already carries the source's leg.
  fromAmount?: number,
  saved?: number
): Promise<string | null> {
  const route = getRoute(routeId);
  if (!route || !Number.isFinite(amount)) return null;
  const inflow = INFLOW_KINDS.includes(kind);
  // Never hold a user's transaction back more than a moment for a count
  const counted = recordBuild({
    kind,
    routeId: route.id,
    fromRouteId,
    token: route.token,
    amount,
    cap: inflow ? depositCap(route, solanaNetwork()) : null,
    transaction,
    fromAmount: fromAmount != null && Number.isFinite(fromAmount) ? fromAmount : undefined,
    saved: saved != null && Number.isFinite(saved) && saved > 0 ? saved : undefined,
  });
  return Promise.race([counted, sleep(1500).then(() => null)]);
}

// Live quotes since the API started, per route: how many the API answered and how many failed on its side
export const quoteStats = new Map<string, { ok: number; failed: number; lastError: string | null }>();

export function noteQuote(routeId: string, error: string | null) {
  const entry = quoteStats.get(routeId) ?? { ok: 0, failed: 0, lastError: null };
  if (error === null) entry.ok += 1;
  else {
    entry.failed += 1;
    entry.lastError = cleanReason(error);
  }
  quoteStats.set(routeId, entry);
}

// Numbers and addresses out, so a reason can't carry a wallet's balance or address
export function cleanReason(message: string): string {
  return message
    .replace(/[1-9A-HJ-NP-Za-km-z]{32,88}/g, '…')
    .replace(/\d[\d,]*(\.\d+)?/g, '#')
    .slice(0, 140);
}

export type FailureStage = 'quote' | 'build' | 'simulation' | 'refused';

export async function recordFailure(kind: UsageKind | 'quote', routeId: string, stage: FailureStage, message: string): Promise<void> {
  const source = requestSource() ?? '';
  try {
    if (!(await on())) return;
    await pool!.query(
      `insert into usage_failures (day, kind, route_id, stage, reason, source, count) values ($1, $2, $3, $4, $5, $6, 1)
       on conflict (day, kind, route_id, stage, reason, source) do update set count = usage_failures.count + 1`,
      [today(), kind, routeId, stage, cleanReason(message), source]
    );
  } catch (error) {
    logger.warn(`Usage failure not counted: ${error instanceof Error ? error.message : error}`);
  }
}

interface Pending {
  id: string;
  kind: string;
  route_id: string;
  from_route_id: string;
  token: string;
  amount: number;
  usd: number | null;
  cap: number | null;
  built_at: Date;
  signed: boolean;
  fingerprint: string[];
  expect: SwapExpect | null;
}

const checking = new Set<string>();
// How each build's transaction was last sent, by build id. A swap sent to Jito alone first can go through the RPC too
// after 20 seconds, so a later report updates it while the first report's check is still running.
const lastVia = new Map<string, SentVia>();
// How long each build's transaction took from the send to the browser seeing it land, by build id: reported once it
// landed, usually while the first report's check is still running (Engine IV, fees from what landed)
const landedIn = new Map<string, number>();
// Builds whose swap was counted as never landing, so a later report can't count it twice
const dropped = new Set<string>();

function remember<V>(map: Map<string, V>, id: string, value: V) {
  map.delete(id);
  map.set(id, value);
  if (map.size > 2_000) map.delete(map.keys().next().value as string);
}

/**
 * The browser saw a signature for a build: count it signed, then look for it on chain until it lands or expires
 */
export async function reportSignature(
  id: string,
  signature: string,
  via: SentVia | null = null,
  landedMs: number | null = null
): Promise<'ok' | 'unknown'> {
  if (!(await on())) return 'unknown';
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) return 'unknown';
  const row: Pending | undefined = (await pool!.query('select * from usage_pending where id = $1', [id])).rows[0];
  if (!row) return 'unknown';
  if (via) remember(lastVia, id, via);
  if (landedMs !== null) remember(landedIn, id, landedMs);
  void recordTransactionSignature(id, signature, via);
  if (!row.signed) {
    const updated = await pool!.query('update usage_pending set signed = true where id = $1 and signed = false', [id]);
    if (updated.rowCount && counts(row.kind)) await addDaily(dayOf(row), row.kind, row.route_id, row.from_route_id, row.token, { signed: 1 });
  }
  const key = `${id}:${signature}`;
  if (!checking.has(key)) {
    checking.add(key);
    void follow(id, signature).finally(() => checking.delete(key));
  }
  return 'ok';
}

/**
 * The network's test run refused a build before anything was sent. A refusal for slippage counts against the swap's
 * pair and size (Engine IV): Hermes stops setting a tighter slippage there once refusals pass 2%. The build is done.
 */
export async function reportRefusal(id: string, reason: 'slippage' | 'other'): Promise<'ok' | 'unknown'> {
  if (!(await on())) return 'unknown';
  const row: Pending | undefined = (await pool!.query('delete from usage_pending where id = $1 returning *', [id])).rows[0];
  if (!row) return 'unknown';
  if (row.expect && reason === 'slippage') await recordFill(row.expect, { kind: 'refused' });
  return 'ok';
}

const dayOf = (row: Pending) => new Date(row.built_at).toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Look now, then after 15 seconds, a minute and three minutes. A signature still missing at the last look, read
// cleanly, never landed: its blockhash is long past (about a minute), so it can't. Its swap counts as dropped.
async function follow(id: string, signature: string): Promise<void> {
  let missing = false;
  for (const wait of [0, 15_000, 45_000, 120_000]) {
    if (wait) await sleep(wait);
    try {
      if (await settle(id, signature)) return;
      missing = true;
    } catch (error) {
      missing = false;
      logger.info(`Usage check for a build failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (missing) {
    await neverLanded(id);
    await recordTransactionMissing(id);
  }
}

async function neverLanded(id: string): Promise<void> {
  try {
    if (dropped.has(id)) return;
    const row: Pending | undefined = (await pool!.query('select * from usage_pending where id = $1', [id])).rows[0];
    if (!row?.expect || !row.signed) return;
    dropped.add(id);
    if (dropped.size > 2_000) dropped.delete(dropped.values().next().value as string);
    await recordSend(row.expect, lastVia.get(id) ?? null, 'dropped', null);
  } catch (error) {
    logger.info(`Dropped send not counted: ${error instanceof Error ? error.message : error}`);
  }
}

async function settle(id: string, signature: string): Promise<boolean> {
  const row: Pending | undefined = (await pool!.query('select * from usage_pending where id = $1', [id])).rows[0];
  if (!row) return true;
  const tx = await historyConnection.getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' });
  if (!tx) return false;
  // Landed before Hermes built it: not this build
  if (tx.blockTime && tx.blockTime * 1000 < new Date(row.built_at).getTime() - 60_000) {
    await recordTransactionLanded(id, signature, tx, false);
    return true;
  }
  const message = tx.transaction.message;
  const landed = new Set(
    fingerprintOf(
      message.staticAccountKeys.map((key) => key.toBase58()),
      message.compiledInstructions.map((ix) => ({ programIdIndex: ix.programIdIndex, data: ix.data }))
    )
  );
  if (!row.fingerprint.every((entry) => landed.has(entry))) {
    await recordTransactionLanded(id, signature, tx, false);
    return true;
  }

  const sigHash = createHash('sha256').update(signature).digest('hex');
  const first = await pool!.query('insert into usage_seen (sig_hash) values ($1) on conflict do nothing', [sigHash]);
  if (!first.rowCount) return true;
  const gone = await pool!.query('delete from usage_pending where id = $1', [id]);
  if (!gone.rowCount) return true;
  // Built while no price answered: priced now, as it lands, so it never counts as $0
  if (row.usd == null && Number(row.amount) > 0) {
    const priced = await usdPrice(row.token);
    if (priced) {
      row.usd = Number(row.amount) * priced.price;
      await priceTransactionBuild(id, priced.price, priced.source);
    }
  }
  // The admin's record: status, amounts and what moved in and out of the wallet, from the chain
  await recordTransactionLanded(id, signature, tx, true);

  // What the swap in it filled at, against its quote, and how it was sent (Engine IV)
  const via = lastVia.get(id) ?? null;
  const ms = landedIn.get(id) ?? null;
  lastVia.delete(id);
  landedIn.delete(id);
  if (row.expect) {
    await recordFill(row.expect, measure(row.expect, tx), via);
    // How it went out and how long it took to land, for the fee levels. A swap counted as dropped that lands after all
    // (a late report of a refreshed blockhash) is not counted again.
    if (!dropped.has(id)) await recordSend(row.expect, via, 'landed', ms);
  }
  if (!counts(row.kind)) return true;

  const failed = tx.meta?.err != null;
  const landedAs = LANDED_AS[row.kind];
  if (!failed && landedAs) markWallet(message.staticAccountKeys[0]?.toBase58(), landedAs);
  await addDaily(
    dayOf(row),
    row.kind,
    row.route_id,
    row.from_route_id,
    row.token,
    failed
      ? { failed: 1 }
      : {
          confirmed: 1,
          volume: row.amount,
          usd: row.usd,
          nearCap: row.cap != null && row.amount >= row.cap * NEAR_CAP,
          largest: row.amount,
        }
  );
  return true;
}

// Builds no one reported within two hours stay counted as built, and the rest goes. Seen signatures go after a week,
// swap fill and send counts after 90 days.
export async function sweepUsage(): Promise<void> {
  try {
    if (!(await on())) return;
    await pool!.query(`delete from usage_pending where built_at < now() - ($1 || ' milliseconds')::interval`, [String(PENDING_MS)]);
    await pool!.query(`delete from usage_seen where seen_at < now() - interval '7 days'`);
    // Swap fills (Engine IV): counts per day, pair and size, read 30 days back, kept 90
    await pool!.query(`delete from swap_fills where day < current_date - 90`);
    await pool!.query(`delete from swap_sends where day < current_date - 90`);
  } catch (error) {
    logger.warn(`Usage sweep failed: ${error instanceof Error ? error.message : error}`);
  }
}

// ---------- For the admin ----------

export interface UsageDay {
  day: string;
  kind: string;
  routeId: string;
  fromRouteId: string;
  token: string;
  built: number;
  signed: number;
  confirmed: number;
  failed: number;
  volume: number;
  volumeUsd: number;
  priced: number;
  nearCap: number;
  largest: number;
}

export async function usageDays(days: number): Promise<UsageDay[]> {
  if (!(await on())) return [];
  const rows = (
    await pool!.query(
      `select * from usage_daily where day >= (current_date - ($1::int - 1)) order by day`,
      [days]
    )
  ).rows;
  return rows.map((row) => ({
    day: new Date(row.day).toISOString().slice(0, 10),
    kind: row.kind,
    routeId: row.route_id,
    fromRouteId: row.from_route_id,
    token: row.token,
    built: row.built,
    signed: row.signed,
    confirmed: row.confirmed,
    failed: row.failed,
    volume: row.volume,
    volumeUsd: row.volume_usd,
    priced: row.priced,
    nearCap: row.near_cap,
    largest: row.largest,
  }));
}

export async function usageTotals(): Promise<{ volumeUsd: number; confirmed: number; since: string | null }> {
  if (!(await on())) return { volumeUsd: 0, confirmed: 0, since: null };
  const row = (
    await pool!.query(
      `select coalesce(sum(volume_usd), 0) as usd, coalesce(sum(confirmed), 0) as n, min(day) as since
       from usage_daily where kind = any($1)`,
      [INFLOW_KINDS]
    )
  ).rows[0];
  return { volumeUsd: Number(row.usd), confirmed: Number(row.n), since: row.since ? new Date(row.since).toISOString().slice(0, 10) : null };
}

export async function usageFailures(days: number): Promise<{ day: string; kind: string; routeId: string; stage: string; reason: string; count: number }[]> {
  if (!(await on())) return [];
  const rows = (
    await pool!.query(`select day, kind, route_id, stage, reason, sum(count)::int as count from usage_failures
       where day >= (current_date - ($1::int - 1)) group by 1, 2, 3, 4, 5 order by count desc limit 500`, [days])
  ).rows;
  return rows.map((row) => ({
    day: new Date(row.day).toISOString().slice(0, 10),
    kind: row.kind,
    routeId: row.route_id,
    stage: row.stage,
    reason: row.reason,
    count: row.count,
  }));
}
