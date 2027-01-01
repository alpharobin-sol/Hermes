import { logger } from '../utils/logger';
import { dbReady, pool } from './db';

/**
 * HERMES HISTORY
 * Hermes records every route's rate and deposits every 10 minutes in its own Postgres (DATABASE_URL, Supabase
 * in production), so history comes from Hermes's own live reads instead of an aggregator.
 * It feeds the Safety Score's outflows and each token's value at the end of each epoch (APYs over several epochs).
 * Without DATABASE_URL it stays off and nothing else changes.
 * Never in the quote path: rates and quotes are live reads held in memory, and history writes run in the background.
 */

export interface Snapshot {
  routeId: string;
  apy: number; // decimal
  tvlUsd: number;
  deposits?: number; // in the route's token (SOL for LSTs), so price moves don't count
  tokenValue?: number; // LSTs: SOL per token, the value APY compounds on
  withdrawable?: number; // lending: share that can be withdrawn right now
  safetyScore?: number; // the route's Safety Score, for alerts when it falls
}

export interface HistoryPoint {
  at: number; // ms timestamp
  value: number;
}

const SNAPSHOT_EVERY_MS = 10 * 60 * 1000;
const KEEP_DAYS = 90;

let lastSnapshotAt = 0;
let lastPruneAt = 0;

export function historyEnabled(): boolean {
  return pool !== null;
}

export function lastSnapshot(): string | null {
  return lastSnapshotAt ? new Date(lastSnapshotAt).toISOString() : null;
}

/**
 * Record a snapshot of every route when one is due (every 10 minutes), and prune past 90 days once a day
 */
export async function recordSnapshots(collect: () => Promise<Snapshot[]>): Promise<void> {
  if (!pool || Date.now() - lastSnapshotAt < SNAPSHOT_EVERY_MS || !(await dbReady())) return;

  const rows = await collect();
  if (rows.length === 0) return;
  const takenAt = new Date();
  const values: unknown[] = [];
  const placeholders = rows.map((row, i) => {
    values.push(
      row.routeId,
      takenAt,
      row.apy,
      row.tvlUsd,
      row.deposits ?? null,
      row.tokenValue ?? null,
      row.withdrawable ?? null,
      row.safetyScore ?? null
    );
    const base = i * 8;
    return `(${Array.from({ length: 8 }, (_, k) => `$${base + k + 1}`).join(', ')})`;
  });

  try {
    await pool.query(
      `insert into rate_snapshots (route_id, taken_at, apy, tvl_usd, deposits, token_value, withdrawable, safety_score)
       values ${placeholders.join(', ')} on conflict do nothing`,
      values
    );
    lastSnapshotAt = takenAt.getTime();
    logger.debug(`Recorded ${rows.length} rate snapshots`);
  } catch (error) {
    logger.warn(`Could not record rate snapshots: ${error instanceof Error ? error.message : error}`);
    return;
  }

  if (Date.now() - lastPruneAt > 24 * 60 * 60 * 1000) {
    lastPruneAt = Date.now();
    await pool
      .query(`delete from rate_snapshots where taken_at < now() - make_interval(days => $1)`, [KEEP_DAYS])
      .catch((error) => logger.warn(`Could not prune rate snapshots: ${error.message}`));
  }
}

/**
 * A route's deposits since a time, oldest first. Null when history is off or unreachable.
 */
export async function depositHistory(routeId: string, since: Date): Promise<HistoryPoint[] | null> {
  if (!(await dbReady())) return null;
  try {
    const result = await pool!.query(
      `select taken_at, deposits from rate_snapshots
       where route_id = $1 and taken_at >= $2 and deposits is not null order by taken_at`,
      [routeId, since]
    );
    return result.rows.map((row) => ({ at: new Date(row.taken_at).getTime(), value: Number(row.deposits) }));
  } catch (error) {
    logger.warn(`Could not read deposit history for ${routeId}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

export interface EpochValue {
  pool: string; // stake pool address
  epoch: number;
  value: number; // SOL per token at the end of that epoch
}

/**
 * Record stake pools' SOL per token at the end of each epoch, as each pool kept it at its next update. A value already
 * recorded for an epoch stays.
 */
export async function recordEpochEnds(rows: EpochValue[]): Promise<boolean> {
  if (rows.length === 0 || !(await dbReady())) return false;
  const values: unknown[] = [];
  const placeholders = rows.map((row, i) => {
    values.push(row.pool, row.epoch, row.value);
    return `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`;
  });
  try {
    await pool!.query(
      `insert into stake_pool_epoch_ends (pool, epoch, token_value) values ${placeholders.join(', ')} on conflict do nothing`,
      values
    );
    return true;
  } catch (error) {
    logger.warn(`Could not record stake pool epoch ends: ${error instanceof Error ? error.message : error}`);
    return false;
  }
}

// Snapshots run every 10 minutes: the last one before an epoch ends is at most that old, unless Hermes was down
const EPOCH_END_READING_S = 30 * 60;

/**
 * A route's token value at the end of each epoch, by epoch: the stake pool's own record of it when Hermes kept one
 * (`stakePool`), else Hermes's last reading before the epoch ended (`at`, when the next epoch began), no more than 30
 * minutes before. Epochs with neither are left out. Null when history is off or unreachable.
 */
export async function epochEndValues(
  routeId: string,
  stakePool: string | null,
  ends: { epoch: number; at: Date }[]
): Promise<Map<number, number> | null> {
  if (ends.length === 0) return new Map();
  if (!(await dbReady())) return null;
  try {
    const result = await pool!.query(
      `select b.epoch, coalesce(e.token_value, s.token_value) as value
       from unnest($2::int[], $3::timestamptz[]) as b(epoch, ends_at)
       left join stake_pool_epoch_ends e on e.pool = $4 and e.epoch = b.epoch
       left join lateral (
         select token_value from rate_snapshots
         where route_id = $1 and token_value is not null
           and taken_at <= b.ends_at and taken_at > b.ends_at - make_interval(secs => $5)
         order by taken_at desc limit 1
       ) s on true`,
      [routeId, ends.map((end) => end.epoch), ends.map((end) => end.at), stakePool, EPOCH_END_READING_S]
    );
    const values = new Map<number, number>();
    for (const row of result.rows) {
      const value = Number(row.value);
      if (row.value !== null && value > 0) values.set(Number(row.epoch), value);
    }
    return values;
  } catch (error) {
    logger.warn(`Could not read epoch end values for ${routeId}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

export interface PastReading {
  at: number; // ms timestamp
  apy: number;
  safetyScore: number | null;
  deposits: number | null; // in the route's token
}

/**
 * The route's reading from the snapshot closest to `target`, within 3 hours of it. Null when there is none.
 */
export async function readingNear(routeId: string, target: Date): Promise<PastReading | null> {
  if (!(await dbReady())) return null;
  try {
    const result = await pool!.query(
      `select taken_at, apy, safety_score, deposits from rate_snapshots
       where route_id = $1 and taken_at between $2::timestamptz - interval '3 hours' and $2::timestamptz + interval '3 hours'
       order by abs(extract(epoch from taken_at - $2::timestamptz)) limit 1`,
      [routeId, target]
    );
    const row = result.rows[0];
    return row
      ? {
          at: new Date(row.taken_at).getTime(),
          apy: Number(row.apy),
          safetyScore: row.safety_score === null ? null : Number(row.safety_score),
          deposits: row.deposits === null ? null : Number(row.deposits),
        }
      : null;
  } catch (error) {
    logger.warn(`Could not read history for ${routeId}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

export const HISTORY_RANGES = [7, 30, 90] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

export interface RoutePoint {
  at: string; // the start of the bin, ISO
  apy: number; // decimal, the bin's median reading
  tvlUsd: number;
  deposits: number | null; // in the route's token
  score: number | null; // the bin's lowest Safety Score, null while the route had none
}

export interface RouteHistory {
  days: HistoryRange;
  bin: string; // '1 hour', '6 hours' or '1 day'
  since: string | null; // Hermes's first reading of this route, kept up to 90 days
  points: RoutePoint[];
}

// One bin per hour over a week, per 6 hours over a month, per day over 90 days: about 120 to 170 points a chart.
// The median of each bin, so a single bad reading (a source's spike the site hid as an outlier) doesn't draw a peak.
const BINS: Record<HistoryRange, string> = { 7: '1 hour', 30: '6 hours', 90: '1 day' };
const HISTORY_TTL_MS = 10 * 60 * 1000; // a new snapshot lands every 10 minutes
const historyCache = new Map<string, { at: number; value: RouteHistory }>();

/**
 * A route's APY, TVL, deposits and Safety Score over the last 7, 30 or 90 days, for the app's chart and the public API. Public: rates only, no one's
 * data. Kept 10 minutes per route and range. Null when history is off or unreachable.
 */
export async function routeHistory(routeId: string, days: HistoryRange): Promise<RouteHistory | null> {
  const key = `${routeId}:${days}`;
  const hit = historyCache.get(key);
  if (hit && Date.now() - hit.at < HISTORY_TTL_MS) return hit.value;
  if (!(await dbReady())) return null;
  try {
    const bin = BINS[days];
    const [series, first] = await Promise.all([
      pool!.query(
        `select date_bin($3::interval, taken_at, timestamptz '2020-01-01') as at,
                percentile_cont(0.5) within group (order by apy) as apy,
                percentile_cont(0.5) within group (order by tvl_usd) as tvl,
                percentile_cont(0.5) within group (order by deposits) as deposits,
                min(safety_score) as score
         from rate_snapshots
         where route_id = $1 and taken_at > now() - ($2::int * interval '1 day')
         group by 1 order by 1`,
        [routeId, days, bin]
      ),
      pool!.query(`select min(taken_at) as since from rate_snapshots where route_id = $1`, [routeId]),
    ]);
    const value: RouteHistory = {
      days,
      bin,
      since: first.rows[0]?.since ? new Date(first.rows[0].since).toISOString() : null,
      points: series.rows.map((row) => ({
        at: new Date(row.at).toISOString(),
        apy: Number(row.apy),
        tvlUsd: Number(row.tvl),
        deposits: row.deposits === null ? null : Number(row.deposits),
        score: row.score === null ? null : Number(row.score),
      })),
    };
    historyCache.set(key, { at: Date.now(), value });
    return value;
  } catch (error) {
    logger.warn(`Could not read the history of ${routeId}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

// The minute watch began recording signs on 12 Dec 2026 (services/watch.ts): an empty list before then means unknown,
// not quiet.
export const WATCH_SINCE = '2026-12-12T00:00:00.000Z';

export interface RouteWatchEvent {
  at: string; // when the watch first saw it
  until: string | null; // when it cleared or was lifted, null while it lasts
  kind: string;
  title: string; // the same words the route shows while the sign lasts
  hold: boolean; // it paused new deposits
}

/**
 * The watch's signs on one route over the last 7, 30 or 90 days, for the app's chart: what Hermes saw and whether it
 * paused deposits, never the lines it uses. Exposure signs come from tokens elsewhere on Solana. Null when history is off.
 */
export async function routeWatchHistory(routeId: string, days: HistoryRange): Promise<RouteWatchEvent[] | null> {
  if (!(await dbReady())) return null;
  try {
    const result = await pool!.query(
      `select kind, title, hold, first_at, last_at, cleared_at from watch_events
       where route_id = $1 and last_at > now() - ($2::int * interval '1 day') order by first_at desc limit 50`,
      [routeId, days]
    );
    // A sign ends when an operator lifts it, or as the watch ends it: a day after its last reading (an hour for collateral)
    const now = Date.now();
    return result.rows.reverse().map((row) => {
      const ends = new Date(row.last_at).getTime() + (row.kind === 'collateral' ? 3_600_000 : 86_400_000);
      const until = row.cleared_at ? new Date(row.cleared_at).getTime() : ends <= now ? ends : null;
      return {
        at: new Date(row.first_at).toISOString(),
        until: until == null ? null : new Date(until).toISOString(),
        kind: String(row.kind),
        title: String(row.title),
        hold: !!row.hold,
      };
    });
  } catch (error) {
    logger.warn(`Could not read the watch history of ${routeId}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

export const HISTORY_BINS = BINS;

/**
 * A staking token's value in its pool (SOL per token) over the last 7, 30 or 90 days, one median per bin (an hour, 6
 * hours or a day), for a staking token's market price against its value. Null when history is off or unreachable.
 */
export async function tokenValueSeries(routeId: string, days: HistoryRange): Promise<{ at: number; value: number }[] | null> {
  if (!(await dbReady())) return null;
  try {
    const result = await pool!.query(
      `select date_bin($3::interval, taken_at, timestamptz '2020-01-01') as at,
              percentile_cont(0.5) within group (order by token_value) as value
       from rate_snapshots
       where route_id = $1 and token_value is not null and taken_at > now() - ($2::int * interval '1 day')
       group by 1 order by 1`,
      [routeId, days, BINS[days]]
    );
    return result.rows.map((row) => ({ at: new Date(row.at).getTime(), value: Number(row.value) }));
  } catch (error) {
    logger.warn(`Could not read the value history of ${routeId}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}
