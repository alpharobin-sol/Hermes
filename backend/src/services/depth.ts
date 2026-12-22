import { solanaNetwork } from '../config/runtime';
import { depositStatus, HERMES_ROUTES, RouteConfig, TOKENS } from '../registry/routes';
import { logger } from '../utils/logger';
import { cached, Cached } from './cache';
import { dbReady, pool } from './db';
import type { Rate } from './rates';
import { quoteSwap } from './swap';

/**
 * SWAP DEPTH (Engine II, 7 Dec 2026)
 * For every staking token, what a Jupiter swap returns at six sizes on a log scale, both ways: SOL into the token
 * (0.1 to 10,000 SOL) and the token back to SOL (0.1 to 10,000 tokens). Against the token's SOL value in its pool, each
 * size gives the cost of getting in or out at that size today: price impact and any gap to the pool value together.
 *
 * - The exit cost behind the site's real yield is the sale of 10 tokens, and the Safety Score's exit part the sale of
 *   10,000: both read from here, so one sweep serves all three.
 * - Quoted on Jupiter's Swap API V2 in the background lane, so a wallet's deposit never waits behind them. Each token
 *   and direction is read again after 30 minutes and kept 3 hours when Jupiter fails.
 * - Kept in Hermes's history (`swap_depth`, 90 days), and read back at start so a restart doesn't lose the exit costs.
 */

export const DEPTH_SIZES = [0.1, 1, 10, 100, 1_000, 10_000];
export const EXIT_COST_SIZE = 10; // a beta-sized deposit leaving
export const SAFETY_EXIT_SIZE = 10_000; // the score's test of depth

export type DepthDirection = 'in' | 'out';

interface DepthPoint {
  size: number; // in the input: SOL in, tokens out
  out: number | null; // what the swap returns, in the output's units. Null: Jupiter found no route
  impact: number | null; // Jupiter's price impact, a share
}

export interface RouteDepthPoint {
  size: number;
  cost: number | null; // share of value lost against the pool value. Negative: the market pays more. Null: no route
  impact: number | null;
}

export interface RouteDepth {
  at: string; // when the older of the two directions was read
  in: RouteDepthPoint[];
  out: RouteDepthPoint[];
}

const TTL_MS = 30 * 60 * 1000;
const MAX_STALE_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface Sweep {
  at: number;
  points: DepthPoint[];
}

const sweeps = new Map<string, Cached<Sweep>>();
let lastPurge = 0;

/**
 * SAFETY-SCORE EXIT SMOOTHING
 * The Safety Score's exit part reads the sale of 10,000 tokens from swap depth. Read from a single sweep, one
 * manipulated moment (a thin-pool spike at the 30-minute sampling instant) could move the displayed score. So the
 * score reads the MEDIAN of the last few sweeps instead: a single outlier, in either direction, can't move a median.
 * A ring of recent 'out' sweeps per route, newest last, seeded from the stored 90-day history at start. Falls back to
 * the single latest reading when fewer than two samples are on hand (cold start), so there is no change in behaviour
 * then. Only the score reads this; the real-yield exit cost (exit-cost.ts) still reads the latest sweep.
 */
const EXIT_SMOOTH_SAMPLES = Math.max(1, Number(process.env.SAFETY_EXIT_SMOOTH_SAMPLES || 5));
const SMOOTH_WINDOW_MS = 6 * 60 * 60 * 1000; // how far back a seed sample may be
const recentSweeps = new Map<string, Sweep[]>();

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function pushRecent(key: string, sweep: Sweep): void {
  const list = recentSweeps.get(key) ?? [];
  if (list.length && list[list.length - 1].at === sweep.at) return; // ignore a repeat of the same reading
  list.push(sweep);
  while (list.length > EXIT_SMOOTH_SAMPLES) list.shift();
  recentSweeps.set(key, list);
}

function seedRecent(key: string, list: Sweep[]): void {
  if (!recentSweeps.has(key) && list.length) recentSweeps.set(key, list.slice(-EXIT_SMOOTH_SAMPLES));
}

/**
 * The median sale of `size` tokens across recent sweeps, ignoring sizes with no route. Pure, so it is unit-tested.
 * Returns undefined when no sweep has a usable reading at that size.
 */
export function medianExitSample(sweeps: Sweep[], size: number): { outSol: number; impact: number; samples: number } | undefined {
  const outs: number[] = [];
  const impacts: number[] = [];
  for (const sweep of sweeps) {
    const point = sweep.points.find((p) => p.size === size);
    if (point && point.out !== null && point.impact !== null && point.out > 0) {
      outs.push(point.out);
      impacts.push(point.impact);
    }
  }
  if (!outs.length) return undefined;
  return { outSol: median(outs), impact: median(impacts), samples: outs.length };
}

export function depthApplies(route: RouteConfig): boolean {
  return route.category === 'liquid-staking' && !!route.receipt && solanaNetwork() === 'mainnet-beta';
}

async function stored(route: RouteConfig, direction: DepthDirection): Promise<Sweep | null> {
  if (!(await dbReady())) return null;
  const { rows } = await pool!.query(
    `select extract(epoch from at) * 1000 as at, points from swap_depth where route_id = $1 and direction = $2 order by at desc limit 1`,
    [route.id, direction]
  );
  if (!rows[0] || Date.now() - Number(rows[0].at) > TTL_MS) return null;
  return { at: Number(rows[0].at), points: rows[0].points };
}

// The last few sweeps, newest last, within the smoothing window: seeds the median so it works right after a restart.
async function storedRecent(route: RouteConfig, direction: DepthDirection, limit: number): Promise<Sweep[]> {
  if (!(await dbReady())) return [];
  const { rows } = await pool!.query(
    `select extract(epoch from at) * 1000 as at, points from swap_depth where route_id = $1 and direction = $2 and at > to_timestamp($3 / 1000.0) order by at desc limit $4`,
    [route.id, direction, Date.now() - SMOOTH_WINDOW_MS, limit]
  );
  return rows.reverse().map((row: { at: string | number; points: DepthPoint[] }) => ({ at: Number(row.at), points: row.points }));
}

async function keep(route: RouteConfig, direction: DepthDirection, sweep: Sweep): Promise<void> {
  if (!(await dbReady())) return;
  await pool!.query(`insert into swap_depth (route_id, direction, at, points) values ($1, $2, to_timestamp($3 / 1000.0), $4)`, [
    route.id,
    direction,
    sweep.at,
    JSON.stringify(sweep.points),
  ]);
  if (Date.now() - lastPurge > DAY_MS) {
    lastPurge = Date.now();
    await pool!.query(`delete from swap_depth where at < now() - interval '90 days'`);
  }
}

const noRoute = (error: any) => {
  const status = error?.response?.status;
  const body = JSON.stringify(error?.response?.data ?? '');
  return status === 400 && /no route|could not find any route|route not found/i.test(body);
};

function depthSweep(route: RouteConfig, direction: DepthDirection): Cached<Sweep> {
  const key = `${route.id}:${direction}`;
  let entry = sweeps.get(key);
  if (entry) return entry;

  const receipt = route.receipt!;
  const [input, output] = direction === 'in' ? [TOKENS.SOL, receipt] : [receipt, TOKENS.SOL];
  let first = true;
  let last: Sweep | null = null;

  entry = cached(
    `swap depth for ${route.id}, ${direction}`,
    async () => {
      // At start, a sweep from the last half hour stands in until the next one
      if (first) {
        first = false;
        // Seed the median's ring from history so it resists a manipulated sample even right after a restart
        seedRecent(`${route.id}:${direction}`, await storedRecent(route, direction, EXIT_SMOOTH_SAMPLES).catch(() => []));
        const saved = await stored(route, direction).catch(() => null);
        if (saved) return (last = saved);
      }
      const points: DepthPoint[] = [];
      let failed = 0;
      for (const size of DEPTH_SIZES) {
        const amount = BigInt(Math.round(size * 10 ** input.decimals));
        try {
          const quote = await quoteSwap(input.mint, output.mint, amount, { lane: 'background' });
          points.push({ size, out: Number(quote.outAmount) / 10 ** output.decimals, impact: quote.priceImpactPct / 100 });
        } catch (error) {
          if (noRoute(error)) {
            points.push({ size, out: null, impact: null });
            continue;
          }
          failed += 1;
          // A size that failed for now keeps its last reading
          const previous = last?.points.find((point) => point.size === size);
          if (previous) points.push(previous);
        }
      }
      if (failed > DEPTH_SIZES.length / 2) throw new Error(`${failed} of ${DEPTH_SIZES.length} quotes failed`);
      const sweep = { at: Date.now(), points };
      last = sweep;
      pushRecent(`${route.id}:${direction}`, sweep);
      keep(route, direction, sweep).catch((error) => logger.warn(`Swap depth not stored (${route.id}): ${error.message}`));
      return sweep;
    },
    { ttlMs: TTL_MS, maxStaleMs: MAX_STALE_MS, retryAfterMs: 5 * 60 * 1000 }
  );
  sweeps.set(key, entry);
  return entry;
}

let refreshing: Promise<void> | null = null;

/**
 * Read each staking token's depth where it is due, one quote at a time in Jupiter's background lane. The way out
 * first: the exit costs and the Safety Score need it.
 */
export function refreshDepth(): Promise<void> {
  if (refreshing) return refreshing;
  const network = solanaNetwork();
  const routes = HERMES_ROUTES.filter((route) => depthApplies(route) && depositStatus(route, network) !== null);
  const run = (async () => {
    for (const direction of ['out', 'in'] as const) {
      for (const route of routes) await depthSweep(route, direction).get();
    }
  })()
    .catch((error) => {
      logger.warn(`Swap depth refresh failed: ${error.message}`);
    })
    .finally(() => {
      refreshing = null;
    });
  refreshing = run;
  return run;
}

/**
 * What a sale of `size` tokens back to SOL returned at the last reading, with its price impact. Never fetches.
 */
export function exitSale(route: RouteConfig, size: number): { outSol: number; impact: number } | undefined {
  if (!depthApplies(route)) return undefined;
  const point = depthSweep(route, 'out')
    .peek()
    ?.points.find((p) => p.size === size);
  if (!point || point.out === null || point.impact === null || !(point.out > 0)) return undefined;
  return { outSol: point.out, impact: point.impact };
}

/**
 * The median sale of `size` tokens across the last few sweeps, for the Safety Score's exit part, so one manipulated
 * reading can't move the score. Falls back to the single latest sweep (exitSale) when fewer than two samples are on
 * hand, so a cold start behaves exactly as before. Never fetches.
 */
export function exitSaleSmoothed(route: RouteConfig, size: number): { outSol: number; impact: number; samples: number } | undefined {
  if (!depthApplies(route)) return undefined;
  const smoothed = medianExitSample(recentSweeps.get(`${route.id}:out`) ?? [], size);
  if (smoothed && smoothed.samples >= 2) return smoothed;
  const latest = exitSale(route, size);
  return latest ? { ...latest, samples: 1 } : undefined;
}

/**
 * A staking token's depth both ways, as costs against today's pool value. Never fetches.
 */
export function routeDepth(route: RouteConfig, rate: Rate | undefined): RouteDepth | null {
  if (!depthApplies(route) || !rate?.tokenValue) return null;
  const tokenValue = rate.tokenValue;
  const [into, out] = [depthSweep(route, 'in').peek(), depthSweep(route, 'out').peek()];
  if (!into || !out) return null;
  const cost = (direction: DepthDirection, point: DepthPoint): RouteDepthPoint => {
    if (point.out === null) return { size: point.size, cost: null, impact: null };
    // In: the tokens' pool value against the SOL paid. Out: the SOL received against the tokens' pool value.
    const value = direction === 'in' ? (point.out * tokenValue) / point.size : point.out / (point.size * tokenValue);
    return { size: point.size, cost: 1 - value, impact: point.impact };
  };
  return {
    at: new Date(Math.min(into.at, out.at)).toISOString(),
    in: into.points.map((point) => cost('in', point)),
    out: out.points.map((point) => cost('out', point)),
  };
}
