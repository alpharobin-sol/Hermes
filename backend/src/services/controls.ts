import { logger } from '../utils/logger';
import { dbReady, pool } from './db';
import { activeHold } from './holds';

/**
 * CONTROLS
 * What the admin dashboard can change without a redeploy: a route's status (live, paused, delisted) and the reason users
 * see, a route kept out of Top rated, a route's deposit cap, a manual incident, a rate let through the outlier check,
 * and Hermes-wide switches (deposits paused, maintenance, the banner, beta caps, the Safety Score's weights and
 * thresholds, the outlier check). Kept in Postgres (admin_controls) and read into memory every 15 seconds and after
 * every change, so the API reads them without waiting. Without a database everything stays at its default.
 * Every change goes through the admin API, which writes it to the audit log with what it was before.
 */

export type RouteStatus = 'live' | 'paused' | 'delisted';

export interface ManualIncident {
  note: string; // shown to users in the Safety Score, like DefiLlama's incidents
  link: string | null;
  at: string; // ISO, when it was flagged
}

export interface RouteControl {
  status: RouteStatus; // live: as the registry says. paused: shown, no deposits. delisted: off the site.
  reason: string | null; // shown to users while paused or delisted
  excludeTopRated: boolean; // kept out of Top rated whatever its score (after an exploit, for example)
  cap: number | null; // largest single deposit, in the route's token. With a beta cap too, the lower one holds.
  incident: ManualIncident | null; // a manual incident deduction, applied at once
  trustRate: boolean; // let today's rate through the outlier check
}

export const DEFAULT_ROUTE_CONTROL: RouteControl = {
  status: 'live',
  reason: null,
  excludeTopRated: false,
  cap: null,
  incident: null,
  trustRate: false,
};

export interface Banner {
  level: 'info' | 'warning' | 'critical';
  message: string;
  link: string | null;
  linkLabel: string | null;
}

export interface Scoring {
  topRatedMin: number; // Safety Score for Top rated and the low risk tier
  moderateMin: number; // Safety Score for the moderate tier
  reserveRule: number; // a lending reserve with this share or less free to withdraw is at least moderate, and alerts
  weights: { size: number; trackRecord: number; outflows: number; exit: number }; // add up to 100
  incident: { recentUnreturned: number; recentReturned: number; olderUnreturned: number };
  spreadMax: number; // validator spread: points off when one validator holds half the stake or more
  manualIncident: number; // points off for an incident flagged in the admin
}

export const DEFAULT_SCORING: Scoring = {
  topRatedMin: 80,
  moderateMin: 60,
  reserveRule: 0.05,
  weights: { size: 25, trackRecord: 25, outflows: 25, exit: 25 },
  incident: { recentUnreturned: 25, recentReturned: 5, olderUnreturned: 5 },
  spreadMax: 10,
  manualIncident: 25,
};

export interface Outliers {
  enabled: boolean;
  factor: number; // an APY this many times its 24-hour median is suspect...
  minJump: number; // ...when it is also this much higher (decimal: 0.15 = 15 points)
  ceiling: number; // and any APY above this is suspect (decimal: 1 = 100%)
}

export const DEFAULT_OUTLIERS: Outliers = { enabled: true, factor: 3, minJump: 0.15, ceiling: 1 };

// Null: no cap for that token
export type BetaCaps = { SOL: number | null; USDC: number | null; USDT: number | null; JupUSD?: number | null };

export interface GlobalControls {
  depositsPaused: boolean; // no deposit, split or Reroute is built. Withdrawals stay open.
  pauseReason: string | null;
  maintenance: boolean; // deposits and live quotes off, a notice across the app. Portfolio and withdrawals stay open.
  maintenanceMessage: string | null;
  banner: Banner | null;
  betaCaps: BetaCaps | null; // null: the defaults (BETA_DEPOSIT_CAPS in registry/routes.ts)
  scoring: Scoring;
  outliers: Outliers;
}

export const DEFAULT_GLOBAL: GlobalControls = {
  depositsPaused: false,
  pauseReason: null,
  maintenance: false,
  maintenanceMessage: null,
  banner: null,
  betaCaps: null,
  scoring: DEFAULT_SCORING,
  outliers: DEFAULT_OUTLIERS,
};

export interface Stamped<T> {
  value: T;
  updatedAt: string | null;
  updatedBy: string | null;
}

let global: Stamped<GlobalControls> = { value: DEFAULT_GLOBAL, updatedAt: null, updatedBy: null };
const routes = new Map<string, Stamped<RouteControl>>();
let loadedAt = 0;
let loading: Promise<void> | null = null;

const RELOAD_MS = 15_000;

// Saved values merge over the defaults, so a setting added later starts at its default
function mergeGlobal(saved: Partial<GlobalControls>): GlobalControls {
  return {
    ...DEFAULT_GLOBAL,
    ...saved,
    scoring: {
      ...DEFAULT_SCORING,
      ...(saved.scoring ?? {}),
      weights: { ...DEFAULT_SCORING.weights, ...(saved.scoring?.weights ?? {}) },
      incident: { ...DEFAULT_SCORING.incident, ...(saved.scoring?.incident ?? {}) },
    },
    outliers: { ...DEFAULT_OUTLIERS, ...(saved.outliers ?? {}) },
  };
}

/**
 * Read every control from the database into memory. Keeps the last good copy when the database can't be reached.
 */
export function loadControls(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    if (!pool || !(await dbReady())) return;
    try {
      const rows = (await pool.query(`select key, value, updated_at, updated_by from admin_controls`)).rows;
      const next = new Map<string, Stamped<RouteControl>>();
      let nextGlobal: Stamped<GlobalControls> = { value: DEFAULT_GLOBAL, updatedAt: null, updatedBy: null };
      for (const row of rows) {
        const stamp = { updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null, updatedBy: row.updated_by };
        const value = JSON.parse(row.value);
        if (row.key === 'global') nextGlobal = { value: mergeGlobal(value), ...stamp };
        else if (row.key.startsWith('route:')) next.set(row.key.slice(6), { value: { ...DEFAULT_ROUTE_CONTROL, ...value }, ...stamp });
      }
      global = nextGlobal;
      routes.clear();
      for (const [id, control] of next) routes.set(id, control);
      loadedAt = Date.now();
    } catch (error) {
      logger.warn(`Could not read controls: ${error instanceof Error ? error.message : error}`);
    }
  })().finally(() => {
    loading = null;
  });
  return loading;
}

// Reads are from memory. A read older than 15 seconds starts a reload in the background.
function fresh() {
  if (Date.now() - loadedAt > RELOAD_MS) void loadControls();
}

export function globalControls(): GlobalControls {
  fresh();
  return global.value;
}

export function globalStamp(): Stamped<GlobalControls> {
  fresh();
  return global;
}

export function scoring(): Scoring {
  return globalControls().scoring;
}

export function routeControl(id: string): RouteControl {
  fresh();
  return routes.get(id)?.value ?? DEFAULT_ROUTE_CONTROL;
}

export function routeStamp(id: string): Stamped<RouteControl> {
  fresh();
  return routes.get(id) ?? { value: DEFAULT_ROUTE_CONTROL, updatedAt: null, updatedBy: null };
}

/**
 * Why no deposit can be built into this route right now, or null when deposits are open
 */
export function depositBlock(routeId: string, routeName: string): string | null {
  const controls = globalControls();
  if (controls.maintenance) return controls.maintenanceMessage || 'Hermes is under maintenance. Deposits are off for now. Withdrawals stay open.';
  if (controls.depositsPaused) return controls.pauseReason || 'Deposits are paused for now. Withdrawals stay open.';
  const route = routeControl(routeId);
  if (route.status === 'delisted') {
    return route.reason ? `${routeName} is no longer listed on Hermes: ${route.reason}` : `${routeName} is no longer listed on Hermes.`;
  }
  if (route.status === 'paused') {
    return route.reason ? `${routeName} deposits are paused: ${route.reason}` : `${routeName} deposits are paused for now.`;
  }
  // The minute watch saw a sign of trouble (services/watch.ts)
  const hold = activeHold(routeId);
  if (hold) return `${routeName} deposits are paused: ${hold.reason}. Withdrawals stay open.`;
  return null;
}

async function write(key: string, value: unknown, actor: string): Promise<void> {
  if (!pool || !(await dbReady())) throw new Error('The database is unavailable');
  await pool.query(
    `insert into admin_controls (key, value, updated_at, updated_by) values ($1, $2, now(), $3)
     on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
    [key, JSON.stringify(value), actor]
  );
  loadedAt = 0;
  await loadControls();
}

export async function saveGlobal(value: GlobalControls, actor: string): Promise<void> {
  await write('global', value, actor);
}

export async function saveRouteControl(id: string, value: RouteControl, actor: string): Promise<void> {
  await write(`route:${id}`, value, actor);
}
