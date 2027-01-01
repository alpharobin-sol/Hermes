import { logger } from '../utils/logger';
import { solanaNetwork } from '../config/runtime';
import { ROUTES, depositStatus, listingControl } from '../registry/routes';
import { getYieldRoutes } from './yields';
import { globalControls } from './controls';
import { historyEnabled, lastSnapshot } from './history';
import { dbReady, pool } from './db';

/**
 * UPTIME, from Hermes's own record (the public status page, /status, and GET /v1/health).
 * Every 5 minutes the running API marks the slot, with how many listed routes had a live rate and whether deposits
 * were open. A slot with no mark is a slot the API wasn't running. Marks wait in memory while the database can't be
 * reached and are written when it comes back, so a database outage isn't counted as the API being down.
 * Kept 90 days. Counts only: no request, IP or wallet.
 */

const SLOT_MS = 5 * 60 * 1000;
const KEEP_DAYS = 90;
const MAX_PENDING = 600; // about two days of marks while the database is away
// Rate history is recorded every 10 minutes: later than this and it counts as behind
const HISTORY_LATE_MS = 25 * 60 * 1000;

interface Mark {
  live: number;
  listed: number;
  open: boolean;
}

const pending = new Map<number, Mark>();
let lastMarked = 0;
let lastPrune = 0;

const slotOf = (time: number) => Math.floor(time / SLOT_MS) * SLOT_MS;

/** The routes the site lists: open for deposits on this network, not delisted, their token on the site */
function listedRoutes() {
  const network = solanaNetwork();
  return ROUTES.filter((route) => depositStatus(route, network) !== null && listingControl(route).status !== 'delisted');
}

export interface LiveState {
  live: number;
  listed: number;
  missing: string[]; // listed routes with no live rate right now, by name
  depositsOpen: boolean;
}

export async function liveState(): Promise<LiveState> {
  const listed = listedRoutes();
  const live = new Set((await getYieldRoutes()).map((route) => route.id));
  const controls = globalControls();
  return {
    live: listed.filter((route) => live.has(route.id)).length,
    listed: listed.length,
    missing: listed.filter((route) => !live.has(route.id)).map((route) => `${route.name}${route.name.includes(route.token) ? '' : ` ${route.token}`}`),
    depositsOpen: !controls.depositsPaused && !controls.maintenance,
  };
}

/** Called every minute: mark this slot once, then write what's waiting */
export async function markUptime(): Promise<void> {
  const slot = slotOf(Date.now());
  if (slot !== lastMarked && !pending.has(slot)) {
    try {
      const state = await liveState();
      pending.set(slot, { live: state.live, listed: state.listed, open: state.depositsOpen });
      lastMarked = slot;
      while (pending.size > MAX_PENDING) pending.delete(pending.keys().next().value as number);
    } catch (error) {
      logger.warn(`Uptime mark failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (pending.size === 0 || !(await dbReady())) return;
  const batch = [...pending.entries()];
  try {
    const values: unknown[] = [];
    const rows = batch.map(([at, mark], i) => {
      values.push(new Date(at), mark.live, mark.listed, mark.open);
      return `($${i * 4 + 1}::timestamptz, $${i * 4 + 2}::int, $${i * 4 + 3}::int, $${i * 4 + 4}::boolean)`;
    });
    await pool!.query(`insert into uptime_slots (slot, routes_live, routes_listed, deposits_open) values ${rows.join(', ')} on conflict do nothing`, values);
    for (const [at] of batch) pending.delete(at);
    if (Date.now() - lastPrune > 24 * 60 * 60 * 1000) {
      lastPrune = Date.now();
      await pool!.query(`delete from uptime_slots where slot < now() - make_interval(days => $1)`, [KEEP_DAYS]);
    }
  } catch (error) {
    logger.warn(`Uptime not written: ${error instanceof Error ? error.message : error}`);
  }
}

// Every share is over the day's slots due: a slot the API missed served no rate and took no deposit
export interface UptimeDay {
  day: string; // YYYY-MM-DD, UTC
  api: number | null; // share of the day's 5-minute slots the API was running. null before the record began
  rates: number | null; // share of listed routes with a live rate, a missed slot counting as none
  deposits: number | null; // share of the slots deposits were open, a missed slot counting as closed
  slots: number;
  expected: number;
}

export interface Uptime {
  since: string | null; // the first mark
  slotMinutes: number;
  days: UptimeDay[];
  total: { api: number | null; rates: number | null; deposits: number | null; days: number };
}

/** The last 90 days (or since the record began), a day at a time. The slot under way isn't counted yet. */
export async function uptimeRecord(): Promise<Uptime | null> {
  if (!(await dbReady())) return null;
  const current = slotOf(Date.now());
  const [rows, first] = await Promise.all([
    pool!.query(
      `select to_char(slot at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as slots,
         sum(routes_live)::float as live, sum(routes_listed)::float as listed, sum(case when deposits_open then 1 else 0 end)::int as open
       from uptime_slots where slot < $1 and slot >= $2 group by 1 order by 1`,
      [new Date(current), new Date(current - KEEP_DAYS * 86_400_000)]
    ),
    pool!.query(`select min(slot) as since from uptime_slots where slot < $1`, [new Date(current)]),
  ]);
  const since = first.rows[0]?.since ? new Date(first.rows[0].since).getTime() : null;
  const byDay = new Map(rows.rows.map((row) => [row.day as string, row]));

  const days: UptimeDay[] = [];
  const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  let slots = 0;
  let expected = 0;
  let rates = 0; // each day's share times its slots due
  let open = 0;
  for (let i = KEEP_DAYS - 1; i >= 0; i--) {
    const start = today - i * 86_400_000;
    const day = new Date(start).toISOString().slice(0, 10);
    const from = since === null ? null : Math.max(start, since);
    const to = Math.min(start + 86_400_000, current); // slots before the one under way
    const due = from === null || to <= from ? 0 : Math.ceil((to - from) / SLOT_MS);
    const row = byDay.get(day);
    const got = Math.min(row?.slots ?? 0, due);
    // the routes live while it ran, scaled by the share of the day it ran
    const ratesShare = !due ? null : got && row.listed > 0 ? (row.live / row.listed) * (got / due) : 0;
    const openSlots = Math.min(row?.open ?? 0, due);
    days.push({ day, api: due ? got / due : null, rates: ratesShare, deposits: due ? openSlots / due : null, slots: got, expected: due });
    slots += got;
    expected += due;
    rates += (ratesShare ?? 0) * due;
    open += openSlots;
  }
  const counted = days.filter((d) => d.expected > 0);
  return {
    since: since === null ? null : new Date(since).toISOString(),
    slotMinutes: SLOT_MS / 60_000,
    days: counted.length ? days.slice(days.indexOf(counted[0])) : [],
    total: {
      api: expected ? slots / expected : null,
      rates: expected ? rates / expected : null,
      deposits: expected ? open / expected : null,
      days: counted.length,
    },
  };
}

export type Health = 'normal' | 'degraded' | 'paused';

/** Right now: what answers, what's missing, and one word for the whole */
export async function healthNow() {
  const state = await liveState();
  const controls = globalControls();
  const last = lastSnapshot();
  const historyBehind = historyEnabled() && (!last || Date.now() - Date.parse(last) > HISTORY_LATE_MS) && process.uptime() * 1000 > HISTORY_LATE_MS;
  const status: Health = !state.depositsOpen ? 'paused' : state.live < state.listed || historyBehind ? 'degraded' : 'normal';
  return {
    status,
    api: { up: true, startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString() },
    rates: { live: state.live, listed: state.listed, missing: state.missing },
    history: { recording: historyEnabled(), lastRecorded: last, behind: historyBehind },
    deposits: { open: state.depositsOpen, maintenance: controls.maintenance, reason: controls.depositsPaused ? controls.pauseReason : null },
    banner: controls.banner,
  };
}
