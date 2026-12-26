import { createHmac } from 'crypto';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';
import { solanaNetwork } from '../config/runtime';

/**
 * WALLETS
 * How many wallets use Hermes, and what they do, for the admin's Users page: wallets active each day, in 7 and 30
 * days and since counting began, new and returning wallets, and how many wallets connected, built, deposited, withdrew
 * or rerouted. Counted from wallets the API already sees (a wallet name lookup when a wallet connects, a positions
 * read, a transaction built for a wallet, and the fee payer of a transaction that lands), never by asking for one.
 *
 * No wallet is kept. Each wallet is hashed with a key only the API holds (from ADMIN_SECRET) and the hash goes into a
 * HyperLogLog sketch per day and action: 4,096 small registers that each keep only the largest run of zero bits seen.
 * A sketch tells how many different wallets went into it (near exact below a few thousand, within a few percent
 * above) and can't be turned back into a wallet or a hash. Sketches of different days merge, so a week's or a month's
 * distinct wallets
 * come from its days without counting a wallet twice. Without ADMIN_SECRET or DATABASE_URL nothing is counted. A new
 * ADMIN_SECRET hashes every wallet anew, so wallets seen before it count again as new.
 *
 * This is the one wallet count the admin shows: Users, Overview and Summary all read it (walletCounts, walletWindow),
 * because it is the only one that sees every wallet, including those that never accepted analytics. Wallets an admin
 * marked internal or test on the Wallets page go into their own 'team' sketch instead, so they leave every count from
 * the minute they are marked (marks made before stay in the days they were made).
 */

export type WalletAction = 'connected' | 'portfolio' | 'built' | 'deposited' | 'withdrew' | 'rerouted';
export const WALLET_ACTIONS: WalletAction[] = ['connected', 'portfolio', 'built', 'deposited', 'withdrew', 'rerouted'];
// Every mark also goes into 'active': any wallet that did anything that day
const ACTIVE = 'active';
const LANDED: WalletAction[] = ['deposited', 'withdrew', 'rerouted'];
// The team's own and test wallets, kept apart from users
const TEAM = 'team';

const P = 12;
const M = 1 << P;
const ALPHA = 0.7213 / (1 + 1.079 / M);
const KEEP_DAYS = 400;

let keyCache: { secret: string; key: Buffer } | null = null;
function sketchKey(): Buffer | null {
  const secret = process.env.ADMIN_SECRET || '';
  if (secret.length < 32) return null;
  if (keyCache?.secret !== secret) keyCache = { secret, key: createHmac('sha256', secret).update('hermes wallet sketch v1').digest() };
  return keyCache.key;
}

const today = () => new Date().toISOString().slice(0, 10);
// Dates come back as 'YYYY-MM-DD' (db.ts)
const dayOf = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : new Date(value as Date).toISOString().slice(0, 10));

// ---------- The sketch ----------

function place(wallet: string, key: Buffer): { index: number; rank: number } {
  const hash = createHmac('sha256', key).update(wallet).digest();
  const index = ((hash[0] << 8) | hash[1]) & (M - 1);
  // The run of zero bits in the next 64 bits, plus one
  let rank = 1;
  for (let i = 2; i < 10; i++) {
    const byte = hash[i];
    if (byte === 0) {
      rank += 8;
      continue;
    }
    rank += Math.clz32(byte) - 24;
    break;
  }
  return { index, rank };
}

export function estimate(registers: Uint8Array): number {
  let sum = 0;
  let zeros = 0;
  for (let i = 0; i < M; i++) {
    const r = registers[i];
    sum += 2 ** -r;
    if (r === 0) zeros += 1;
  }
  const raw = (ALPHA * M * M) / sum;
  // Small counts: linear counting over the empty registers, close to exact
  if (raw <= 2.5 * M && zeros > 0) return M * Math.log(M / zeros);
  return raw;
}

function merge(into: Uint8Array, from: Uint8Array): Uint8Array {
  for (let i = 0; i < M; i++) if (from[i] > into[i]) into[i] = from[i];
  return into;
}

const empty = () => new Uint8Array(M);
const asSketch = (value: Uint8Array | null | undefined) => (value && value.length === M ? new Uint8Array(value) : empty());

// ---------- Marking ----------

// Marks since the last write, by day and action
const buffer = new Map<string, { registers: Uint8Array; events: number }>();

function note(day: string, action: string, index: number, rank: number) {
  const id = `${day}|${action}`;
  let entry = buffer.get(id);
  if (!entry) {
    entry = { registers: empty(), events: 0 };
    buffer.set(id, entry);
  }
  if (rank > entry.registers[index]) entry.registers[index] = rank;
  entry.events += 1;
}

// Addresses marked internal or test in the records (admin/insights.ts), read again each minute
const team = { at: 0, addresses: new Set<string>(), loading: false };

function refreshTeam(): void {
  if (team.loading || Date.now() - team.at < 60_000 || !pool) return;
  team.loading = true;
  pool
    .query(`select address from wallets where class <> 'user' and network = $1`, [solanaNetwork()])
    .then(({ rows }: { rows: { address: string }[] }) => {
      team.addresses = new Set(rows.map((row) => String(row.address)));
      team.at = Date.now();
    })
    .catch(() => {
      // No records table yet: try again in a minute
      team.at = Date.now();
    })
    .finally(() => (team.loading = false));
}

/** A wallet's class changed on the Wallets page: read the team again on the next mark */
export function forgetTeam(): void {
  team.at = 0;
  refreshTeam();
}

/**
 * A wallet did something today. In memory until the next write, a minute at most. Never throws and never waits.
 */
export function markWallet(wallet: string | null | undefined, action: WalletAction): void {
  try {
    const key = sketchKey();
    if (!key || !pool || !wallet) return;
    refreshTeam();
    const { index, rank } = place(wallet, key);
    const day = today();
    if (team.addresses.has(wallet)) {
      note(day, TEAM, index, rank);
      return;
    }
    note(day, action, index, rank);
    note(day, ACTIVE, index, rank);
  } catch (error) {
    logger.info(`Wallet count skipped: ${error instanceof Error ? error.message : error}`);
  }
}

// Phones that run Hermes for Android, counted per day beside the wallets and never among them (services/android-installs.ts)
const PHONE = 'phone';

/**
 * A phone used the API today, by its network address and client: into the day's sketch, which keeps neither.
 */
export function markPhone(caller: string): void {
  try {
    const key = sketchKey();
    if (!key || !pool) return;
    const { index, rank } = place(`${PHONE}\n${caller}`, key);
    note(today(), PHONE, index, rank);
  } catch (error) {
    logger.info(`Phone count skipped: ${error instanceof Error ? error.message : error}`);
  }
}

// ---------- Writing ----------

let writing: Promise<void> | null = null;
let lastPrune = 0;

/**
 * Write the marks: each day's sketch takes the larger register, and so does the all-time sketch, whose growth during
 * the write counts as that day's new wallets. A failed write keeps the marks for the next try (a merge twice is
 * harmless).
 */
export function flushWalletCounts(): Promise<void> {
  if (!writing) writing = write().finally(() => (writing = null));
  return writing;
}

async function write(): Promise<void> {
  if (buffer.size === 0 || !pool || !(await dbReady())) return;
  const batch = [...buffer.entries()];
  buffer.clear();
  for (const [id, entry] of batch) {
    const [day, action] = id.split('|');
    try {
      await writeOne(day, action, entry);
    } catch (error) {
      const now = buffer.get(id);
      if (now) {
        merge(now.registers, entry.registers);
        now.events += entry.events;
      } else buffer.set(id, entry);
      logger.warn(`Wallet counts not written: ${error instanceof Error ? error.message : error}`);
      return;
    }
  }
  if (Date.now() - lastPrune > 24 * 60 * 60 * 1000) {
    lastPrune = Date.now();
    await pool.query(`delete from wallet_sketches where day < current_date - $1::int`, [KEEP_DAYS]).catch(() => undefined);
  }
}

async function writeOne(day: string, action: string, entry: { registers: Uint8Array; events: number }) {
  const client = await pool!.connect();
  try {
    await client.query('begin');
    await client.query(`insert into wallet_sketch_total (action, registers, since) values ($1, $2, $3) on conflict do nothing`, [
      action,
      Buffer.from(empty()),
      day,
    ]);
    const total = (await client.query(`select registers from wallet_sketch_total where action = $1 for update`, [action])).rows[0];
    const before = asSketch(total?.registers);
    const after = merge(asSketch(before), entry.registers);
    const added = Math.max(0, estimate(after) - estimate(before));
    await client.query(`update wallet_sketch_total set registers = $2, since = least(since, $3::date) where action = $1`, [action, Buffer.from(after), day]);

    await client.query(`insert into wallet_sketches (day, action, registers) values ($1, $2, $3) on conflict do nothing`, [day, action, Buffer.from(empty())]);
    const row = (await client.query(`select registers from wallet_sketches where day = $1 and action = $2 for update`, [day, action])).rows[0];
    const merged = merge(asSketch(row?.registers), entry.registers);
    await client.query(
      `update wallet_sketches set registers = $3, events = events + $4, new_wallets = new_wallets + $5 where day = $1 and action = $2`,
      [day, action, Buffer.from(merged), entry.events, added]
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// ---------- Reading, for the admin ----------

interface DayRow {
  registers: Uint8Array;
  events: number;
  added: number;
}

// Days before yesterday no longer change, so each is read from the database once
const settled = new Map<string, Map<string, DayRow>>();

async function readDays(from: string): Promise<Map<string, Map<string, DayRow>>> {
  const known = [...settled.keys()].filter((day) => day >= from);
  const rows = (
    await pool!.query(
      `select day, action, registers, events, new_wallets from wallet_sketches
       where day >= $1::date and (day >= current_date - 1 or not (day = any($2::date[])))`,
      [from, known]
    )
  ).rows;
  const byDay = new Map<string, Map<string, DayRow>>();
  for (const day of known) byDay.set(day, settled.get(day)!);
  const cutoff = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const fresh = new Map<string, Map<string, DayRow>>();
  for (const row of rows) {
    const day = dayOf(row.day);
    const actions = fresh.get(day) ?? new Map<string, DayRow>();
    actions.set(row.action, { registers: asSketch(row.registers), events: Number(row.events), added: Number(row.new_wallets) });
    fresh.set(day, actions);
  }
  for (const [day, actions] of fresh) {
    byDay.set(day, actions);
    if (day < cutoff) settled.set(day, actions);
  }
  const oldest = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const day of settled.keys()) if (day < oldest) settled.delete(day);
  return byDay;
}

function dayList(n: number, end = new Date()): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - i));
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/** One action's distinct count per UTC day, oldest first, today last */
export async function sketchDays(action: typeof PHONE | WalletAction, days: number): Promise<{ day: string; count: number }[]> {
  await flushWalletCounts();
  const list = dayList(days);
  const byDay = await readDays(list[0]);
  return list.map((day) => {
    const row = byDay.get(day)?.get(action);
    return { day, count: row ? Math.round(estimate(row.registers)) : 0 };
  });
}

export interface WalletStats {
  on: boolean; // false while ADMIN_SECRET or the database is missing
  since: string | null; // the first day counted
  today: number;
  week: number; // last 7 days, today included
  month: number; // last 30 days
  stickiness: number | null; // the average day's active wallets over the last 30 days, as a share of the month's
  allTime: { active: number; actions: Record<WalletAction, number>; landed: number };
  range: {
    days: number;
    active: number;
    landed: number; // wallets with a deposit, withdrawal or Reroute that landed
    actions: { action: WalletAction; wallets: number; times: number; first: number }[];
  };
  days: { day: string; active: number; new: number; times: number }[];
  weeks: { from: string; to: string; active: number; new: number; back: number | null; before: number | null }[];
}

const OFF: WalletStats = {
  on: false,
  since: null,
  today: 0,
  week: 0,
  month: 0,
  stickiness: null,
  allTime: { active: 0, actions: { connected: 0, portfolio: 0, built: 0, deposited: 0, withdrew: 0, rerouted: 0 }, landed: 0 },
  range: { days: 0, active: 0, landed: 0, actions: [] },
  days: [],
  weeks: [],
};

const WEEKS = 6;
const cache = new Map<number, { at: number; value: WalletStats }>();

export async function walletStats(rangeDays: number): Promise<WalletStats> {
  if (!sketchKey() || !pool || !(await dbReady())) return { ...OFF, range: { ...OFF.range, days: rangeDays } };
  const hit = cache.get(rangeDays);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  await flushWalletCounts();

  const span = Math.max(rangeDays, 30, WEEKS * 7 + 7);
  const all = dayList(span);
  const byDay = await readDays(all[0]);
  const sketchOf = (day: string, action: string) => byDay.get(day)?.get(action);
  const union = (days: string[], actions: string[]) => {
    const out = empty();
    for (const day of days) for (const action of actions) {
      const row = sketchOf(day, action);
      if (row) merge(out, row.registers);
    }
    return out;
  };
  const count = (registers: Uint8Array) => Math.round(estimate(registers));
  const sum = (days: string[], action: string, field: 'events' | 'added') => days.reduce((s, day) => s + (sketchOf(day, action)?.[field] ?? 0), 0);

  const last = (n: number) => all.slice(-n);
  const range = last(rangeDays);
  const month = last(30);
  const monthUnion = count(union(month, [ACTIVE]));
  const dailyActive = month.map((day) => count(union([day], [ACTIVE])));
  const meanDaily = dailyActive.reduce((s, n) => s + n, 0) / month.length;

  const days = range.map((day) => {
    const active = count(union([day], [ACTIVE]));
    return { day, active, new: Math.min(active, Math.round(sum([day], ACTIVE, 'added'))), times: sum([day], ACTIVE, 'events') };
  });

  const weeks: WalletStats['weeks'] = [];
  for (let w = 0; w < WEEKS; w++) {
    const end = all.length - w * 7;
    const block = all.slice(end - 7, end);
    const prior = all.slice(Math.max(0, end - 14), end - 7);
    const now = union(block, [ACTIVE]);
    const active = count(now);
    let back: number | null = null;
    let before: number | null = null;
    if (prior.length === 7) {
      const then = union(prior, [ACTIVE]);
      before = count(then);
      const both = count(merge(asSketch(then), now));
      back = Math.max(0, Math.min(active, before, active + before - both));
    }
    weeks.push({ from: block[0], to: block[block.length - 1], active, new: Math.min(active, Math.round(sum(block, ACTIVE, 'added'))), back, before });
  }

  const totals = (await pool.query(`select action, registers, since from wallet_sketch_total`)).rows as { action: string; registers: Uint8Array; since: unknown }[];
  const totalOf = (action: string) => asSketch(totals.find((t) => t.action === action)?.registers);
  const since = totals.find((t) => t.action === ACTIVE)?.since;
  const landedTotal = empty();
  for (const action of LANDED) merge(landedTotal, totalOf(action));

  const value: WalletStats = {
    on: true,
    since: since ? dayOf(since) : null,
    today: days.length ? days[days.length - 1].active : count(union(last(1), [ACTIVE])),
    week: count(union(last(7), [ACTIVE])),
    month: monthUnion,
    stickiness: monthUnion > 0 ? Math.min(1, meanDaily / monthUnion) : null,
    allTime: {
      active: count(totalOf(ACTIVE)),
      actions: Object.fromEntries(WALLET_ACTIONS.map((action) => [action, count(totalOf(action))])) as Record<WalletAction, number>,
      landed: count(landedTotal),
    },
    range: {
      days: rangeDays,
      active: count(union(range, [ACTIVE])),
      landed: count(union(range, LANDED)),
      actions: WALLET_ACTIONS.map((action) => ({
        action,
        wallets: count(union(range, [action])),
        times: sum(range, action, 'events'),
        first: Math.round(sum(range, action, 'added')),
      })),
    },
    days,
    weeks: weeks.reverse(),
  };
  cache.set(rangeDays, { at: Date.now(), value });
  return value;
}

// ---------- The shared count ----------

export interface WalletCounts {
  on: boolean;
  today: number; // active today, UTC
  week: number; // the last 7 days, today included
  month: number; // the last 30 days, today included
  allTime: number; // every wallet since counting began
  deposited: number; // wallets with a deposit that landed, ever
  since: string | null; // the first day counted
}

/** The wallet figures every admin page shows, from walletStats so they can't disagree */
export async function walletCounts(): Promise<WalletCounts> {
  const s = await walletStats(30);
  return { on: s.on, today: s.today, week: s.week, month: s.month, allTime: s.allTime.active, deposited: s.allTime.actions.deposited, since: s.since };
}

export interface WalletWindow {
  active: number; // distinct wallets in the window
  new: number; // first seen in the window
  returning: number; // active in the window and first seen before it
  days: { day: string; active: number; new: number; returning: number }[];
}

/** Wallets in a window of UTC days (YYYY-MM-DD, both included), for Summary. Null while counting is off. */
export async function walletWindow(fromDay: string, toDay: string): Promise<WalletWindow | null> {
  if (!sketchKey() || !pool || !(await dbReady())) return null;
  await flushWalletCounts();
  const days: string[] = [];
  for (let t = Date.parse(`${fromDay}T00:00:00Z`); t <= Date.parse(`${toDay}T00:00:00Z`); t += 86_400_000) days.push(new Date(t).toISOString().slice(0, 10));
  const byDay = await readDays(fromDay);
  const row = (day: string) => byDay.get(day)?.get(ACTIVE);
  const count = (registers: Uint8Array) => Math.round(estimate(registers));
  const union = empty();
  let added = 0;
  const perDay = days.map((day) => {
    const r = row(day);
    if (!r) return { day, active: 0, new: 0, returning: 0 };
    merge(union, r.registers);
    added += r.added;
    const active = count(r.registers);
    const fresh = Math.min(active, Math.round(r.added));
    return { day, active, new: fresh, returning: active - fresh };
  });
  const active = count(union);
  const fresh = Math.min(active, Math.round(added));
  return { active, new: fresh, returning: active - fresh, days: perDay };
}
