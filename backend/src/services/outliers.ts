import { cached } from './cache';
import { dbReady, pool } from './db';
import { globalControls } from './controls';

/**
 * OUTLIERS
 * A rate that jumps far from its own recent past is more likely a broken source than a real rate, like an APY going
 * from 5% to 500% in an hour. Hermes compares each route's APY with its median over the last 24 hours of its own
 * history (every 10 minutes) and with a ceiling. A suspect rate leaves the site until it settles or an admin lets it
 * through (Routes, Trust this rate). Thresholds are in Controls. Without history only the ceiling applies.
 */

const HOUR_MS = 60 * 60 * 1000;

const medians = cached<Map<string, number>>(
  '24-hour APY medians from Hermes history',
  async () => {
    if (!pool || !(await dbReady())) throw new Error('no database');
    const rows = (
      await pool.query(
        `select route_id, percentile_cont(0.5) within group (order by apy) as median, count(*) as n
         from rate_snapshots where taken_at > now() - interval '24 hours' group by route_id`
      )
    ).rows;
    const map = new Map<string, number>();
    // Six readings (an hour) at least, or one odd reading would set the median
    for (const row of rows) if (Number(row.n) >= 6) map.set(row.route_id, Number(row.median));
    return map;
  },
  { ttlMs: 10 * 60 * 1000, maxStaleMs: 6 * HOUR_MS, retryAfterMs: 5 * 60 * 1000 }
);

export interface Suspect {
  apy: number;
  median: number | null;
  why: string;
  since: string; // ISO, when Hermes first saw it
}

const seen = new Map<string, { since: number; apy: number }>();

export function refreshMedians(): Promise<unknown> {
  return medians.get();
}

/**
 * Why this APY looks wrong, or null when it looks fine
 */
export function suspectRate(routeId: string, apy: number): Suspect | null {
  const rules = globalControls().outliers;
  if (!rules.enabled) {
    seen.delete(routeId);
    return null;
  }
  void medians.get();
  const median = medians.peek()?.get(routeId) ?? null;
  let why: string | null = null;
  if (apy > rules.ceiling) {
    why = `Above the ${(rules.ceiling * 100).toFixed(0)}% ceiling`;
  } else if (median !== null && median > 0 && apy >= median * rules.factor && apy - median >= rules.minJump) {
    why = `${(apy / median).toFixed(1)}x its 24-hour median of ${(median * 100).toFixed(2)}%`;
  }
  if (!why) {
    seen.delete(routeId);
    return null;
  }
  const first = seen.get(routeId);
  const since = first?.since ?? Date.now();
  seen.set(routeId, { since, apy });
  return { apy, median, why, since: new Date(since).toISOString() };
}

export function medianFor(routeId: string): number | null {
  return medians.peek()?.get(routeId) ?? null;
}
