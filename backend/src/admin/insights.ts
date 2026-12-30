import { z } from 'zod';
import type { Table } from '../services/report-table';
import { protocolName } from '../services/reporting';
import { pool } from '../services/db';
import { HERMES_ROUTES, ROUTES, getRoute } from '../registry/routes';
import { solanaNetwork } from '../config/runtime';
import { CLIENT_EVENTS, TX_FAMILIES, TX_STAGES, categoryOf, eventBufferSize } from '../services/events';
import { familyOf, verificationProvider } from '../services/transactions';
import { forgetTeam, walletCounts, walletWindow } from '../services/wallets';

/**
 * ADMIN INSIGHTS
 * The admin's reads on the intelligence records (services/events.ts, services/transactions.ts): a summary, the wallet
 * directory and each wallet's profile, the activity feed and funnel, transactions, protocols and the pipeline's own
 * health. Read only, one place for every metric's definition (DEFINITIONS) so each page counts the same way.
 *
 * Days are UTC. Wallets an admin marked internal or test are left out of every count unless the request asks for all;
 * their records stay. A deposit or withdrawal counts once it is confirmed or finalized on chain, and its USD is the
 * amount the chain shows leaving or reaching the wallet at Jupiter's price when Hermes built it. Reroutes move capital
 * already in Hermes, so they are counted but never added to volume.
 */

export const DEFINITIONS = {
  timezone: 'Days run on UTC.',
  active:
    'Active wallets: distinct wallets with an in-app event (sent only after Accept All) or a transaction Hermes built for them, in the period. Without a token or protocol filter, the wallet figures are the count Users and Overview show instead: every wallet that connected, read its positions or had a transaction built or landed, analytics accepted or not, counted without keeping any wallet.',
  daw: 'Daily, weekly and monthly active: the same, for today (UTC), the last 7 days and the last 30 days, today included.',
  new: 'New wallets: first seen by Hermes in the period.',
  returning: 'Returning wallets: active in the period and first seen before it.',
  deposits:
    'Deposits: deposit and split-part transactions confirmed or finalized on chain. Volume is what the chain shows leaving the wallet, at Jupiter’s USD price when Hermes built it.',
  withdrawals: 'Withdrawals: withdrawal transactions confirmed or finalized on chain. Volume is what the chain shows reaching the wallet, priced the same way.',
  volume: 'Volume: deposits plus withdrawals plus Reroutes. Deposits and withdrawals count at the amount the chain shows moving; a Reroute counts once, at what it moved into its new route, valued at the price when Hermes built it.',
  net: 'Net flow: deposit volume less withdrawal volume.',
  success: 'Success rate: confirmed or finalized, out of every transaction that reached an end (confirmed, finalized, failed or expired).',
  tvl: 'TVL is not shown: Hermes doesn’t read every position a wallet holds, and cumulative deposits are not TVL.',
  internal: 'Wallets marked internal or test are left out of counts unless you include them. Their records stay.',
  consent: 'In-app events come only from visitors who chose Accept All. Transactions are recorded for every wallet.',
  counts:
    'Before the transaction records began (14 Dec 2026), Hermes kept daily counts only, the ones Overview shows: deposits, withdrawals and Reroutes per route, with no wallet or signature. Days before the records’ first full day take their transactions from those counts, so these totals match Overview’s. Those days can’t leave out internal or test wallets, and their dollars are the amount asked for at Jupiter’s price when Hermes built it.',
} as const;

const OK = ['confirmed', 'finalized'];
const ENDED = ['confirmed', 'finalized', 'failed', 'expired'];
const PENDING = ['initiated', 'signature_received', 'verification_error'];
const DEPOSIT_KINDS = ['deposit', 'split'];
const WITHDRAW_KINDS = ['withdraw'];
const REROUTE_KINDS = ['move', 'move-out'];
// One Reroute is one 'move' (a one-signature Reroute, or the last step of one in steps); its 'move-out' first step is
// the same Reroute, so counts and volume take the 'move' alone
const REROUTE_KIND = 'move';
const PAGE = 50;

export const PROTOCOLS = [...new Set(ROUTES.map((route) => route.protocol))];
// The protocols Hermes offers today: always listed. One it no longer offers shows only while it has records.
const OFFERED = [...new Set(HERMES_ROUTES.map((route) => route.protocol))];
const STAGE_NAMES = TX_FAMILIES.flatMap((family) => TX_STAGES.map((stage) => `${family}_${stage}`));
export const EVENT_NAMES = [...Object.keys(CLIENT_EVENTS), ...STAGE_NAMES];
const CATEGORIES = ['wallet', 'discovery', 'decision', 'transaction', 'other'] as const;

// ---------- Filters ----------

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates are YYYY-MM-DD');
export const filtersSchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((value) => [1, 7, 30, 90].includes(value), 'Range is 1, 7, 30 or 90 days')
    .optional(),
  from: day.optional(),
  to: day.optional(),
  token: z.enum(['SOL', 'USDC', 'USDT', 'JupUSD']).optional(),
  protocol: z
    .string()
    .refine((value) => PROTOCOLS.includes(value), 'Unknown protocol')
    .optional(),
  include: z.enum(['users', 'all']).default('users'),
});
export type Filters = z.infer<typeof filtersSchema>;

export interface Window {
  from: string; // ISO, inclusive
  to: string; // ISO, exclusive
  days: number;
  fromDay: string;
  toDay: string; // the last day in the window
}

const DAY_MS = 86_400_000;
const startOfDay = (ms: number) => Math.floor(ms / DAY_MS) * DAY_MS;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function windowOf(filters: Filters, defaultDays = 30): Window {
  let from: number;
  let to: number;
  if (filters.from && filters.to) {
    from = Date.parse(`${filters.from}T00:00:00Z`);
    to = Date.parse(`${filters.to}T00:00:00Z`) + DAY_MS;
    if (!(to > from)) throw new RangeError('The range ends before it starts');
    if (to - from > 366 * DAY_MS) throw new RangeError('A range is at most 366 days');
  } else {
    const days = filters.days ?? defaultDays;
    to = startOfDay(Date.now()) + DAY_MS;
    from = to - days * DAY_MS;
  }
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), days: Math.round((to - from) / DAY_MS), fromDay: isoDay(from), toDay: isoDay(to - DAY_MS) };
}

// A query's parameters, numbered as they are added
class Params {
  values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

const classOk = (filters: Pick<Filters, 'include'>, alias = 'w') => (filters.include === 'all' ? 'true' : `${alias}.class = 'user'`);
const list = (values: readonly string[]) => values.map((value) => `'${value.replace(/'/g, "''")}'`).join(', ');
const num = (value: unknown): number => (value == null ? 0 : Number(value));
const numOrNull = (value: unknown): number | null => (value == null ? null : Number(value));
const iso = (value: unknown): string | null => (value instanceof Date ? value.toISOString() : value == null ? null : String(value));

export function explorerTx(signature: string): string {
  const network = solanaNetwork();
  return `https://solscan.io/tx/${signature}${network === 'devnet' ? '?cluster=devnet' : ''}`;
}

// Transactions in the window, with the request's asset, protocol and wallet-class filters
function txWhere(filters: Filters, window: Window, p: Params, alias = 't'): string {
  const parts = [`${alias}.created_at >= ${p.add(window.from)}`, `${alias}.created_at < ${p.add(window.to)}`, `${alias}.network = ${p.add(solanaNetwork())}`];
  if (filters.token) parts.push(`${alias}.token = ${p.add(filters.token)}`);
  if (filters.protocol) parts.push(`${alias}.protocol_id = ${p.add(filters.protocol)}`);
  parts.push(`(${alias}.wallet_id is null or ${classOk(filters)})`);
  return parts.join(' and ');
}

// ---------- Before the records: the daily counts ----------

// The first UTC day the transaction records cover whole: the day after the first record. Until a record exists, none.
async function recordsFrom(): Promise<string | null> {
  const row = (await pool!.query(`select min(created_at) as first from transactions where network = $1`, [solanaNetwork()])).rows[0];
  if (!row?.first) return null;
  return isoDay(startOfDay(new Date(row.first).getTime()) + DAY_MS);
}

interface Split {
  // Records count from here (ISO): the window's start, or the records' first full day if later
  recordsWindow: Window;
  // Days before it, inside the window, taken from the daily counts
  countsFrom: string | null;
  countsTo: string | null; // the last such day
  recordsFrom: string | null;
}

async function splitWindow(window: Window): Promise<Split> {
  const first = await recordsFrom();
  // Without a record yet, every day so far comes from the counts
  const cut = first ?? isoDay(startOfDay(Date.now()) + DAY_MS);
  const cutMs = Date.parse(`${cut}T00:00:00Z`);
  const fromMs = Date.parse(window.from);
  const toMs = Date.parse(window.to);
  const recordsStart = Math.min(Math.max(fromMs, cutMs), toMs);
  const countsEnd = Math.min(cutMs, toMs); // exclusive
  return {
    recordsWindow: { ...window, from: new Date(recordsStart).toISOString() },
    countsFrom: countsEnd > fromMs ? window.fromDay : null,
    countsTo: countsEnd > fromMs ? isoDay(countsEnd - DAY_MS) : null,
    recordsFrom: first,
  };
}

interface CountRow extends Flows {
  day: string;
  route: string;
  protocol: string | null;
  token: string;
  built: number;
  ended: number;
  depositAmount: number;
  withdrawalAmount: number;
}

// usage_daily rows for the days before the records, with the request's token and protocol. They hold no wallet, so the
// wallet-class filter can't apply.
async function dailyCounts(filters: Filters, split: Split): Promise<CountRow[]> {
  if (!split.countsFrom || !split.countsTo) return [];
  const p = new Params();
  const where = [`day >= ${p.add(split.countsFrom)}::date`, `day <= ${p.add(split.countsTo)}::date`, `kind <> 'step'`];
  if (filters.token) where.push(`token = ${p.add(filters.token)}`);
  const rows = (
    await pool!.query(
      `select day, kind, route_id, token, sum(built) as built, sum(confirmed) as confirmed, sum(failed) as failed,
              sum(volume) as volume, sum(volume_usd) as volume_usd
       from usage_daily where ${where.join(' and ')} group by 1, 2, 3, 4`,
      p.values
    )
  ).rows;
  const out: CountRow[] = [];
  for (const row of rows) {
    const protocol = getRoute(row.route_id)?.protocol ?? null;
    if (filters.protocol && protocol !== filters.protocol) continue;
    const confirmed = num(row.confirmed);
    const deposit = DEPOSIT_KINDS.includes(row.kind);
    const withdraw = WITHDRAW_KINDS.includes(row.kind);
    out.push({
      day: isoDay(new Date(row.day).getTime()),
      route: row.route_id,
      protocol,
      token: row.token,
      built: num(row.built),
      ended: confirmed + num(row.failed),
      deposits: deposit ? confirmed : 0,
      depositUsd: deposit ? num(row.volume_usd) : 0,
      withdrawals: withdraw ? confirmed : 0,
      withdrawalUsd: withdraw ? num(row.volume_usd) : 0,
      reroutes: row.kind === REROUTE_KIND ? confirmed : 0,
      rerouteUsd: row.kind === REROUTE_KIND ? num(row.volume_usd) : 0,
      succeeded: confirmed,
      failed: num(row.failed),
      depositAmount: deposit ? num(row.volume) : 0,
      withdrawalAmount: withdraw ? num(row.volume) : 0,
    });
  }
  return out;
}

const FLOW_KEYS = ['deposits', 'depositUsd', 'withdrawals', 'withdrawalUsd', 'reroutes', 'rerouteUsd', 'succeeded', 'failed'] as const;

// Flows plus the counts' rows that match
function addFlows<T extends Flows>(into: T, rows: CountRow[]): T {
  const out = { ...into };
  for (const row of rows) for (const key of FLOW_KEYS) out[key] += row[key];
  return out;
}

const sumOf = (rows: CountRow[], key: 'built' | 'ended' | 'depositAmount' | 'withdrawalAmount') => rows.reduce((total, row) => total + row[key], 0);

// What the page says about where its numbers come from
const historyOf = (split: Split) => ({ recordsFrom: split.recordsFrom, countsFrom: split.countsFrom, countsTo: split.countsTo });

function eventWhere(filters: Filters, window: Window, p: Params, alias = 'e'): string {
  const parts = [`${alias}.received_at >= ${p.add(window.from)}`, `${alias}.received_at < ${p.add(window.to)}`];
  if (filters.token) parts.push(`${alias}.token = ${p.add(filters.token)}`);
  if (filters.protocol) parts.push(`${alias}.protocol_id = ${p.add(filters.protocol)}`);
  parts.push(`(${alias}.wallet_id is null or ${classOk(filters)})`);
  return parts.join(' and ');
}

// Every moment a wallet was active: an event it sent or a transaction built for it
function activitySql(filters: { token?: Filters['token']; protocol?: Filters['protocol'] }, from: string, to: string, p: Params): string {
  const a = p.add(from);
  const b = p.add(to);
  const extraE = [filters.token ? `e.token = ${p.add(filters.token)}` : null, filters.protocol ? `e.protocol_id = ${p.add(filters.protocol)}` : null]
    .filter(Boolean)
    .map((part) => ` and ${part}`)
    .join('');
  const extraT = [filters.token ? `t.token = ${p.add(filters.token)}` : null, filters.protocol ? `t.protocol_id = ${p.add(filters.protocol)}` : null]
    .filter(Boolean)
    .map((part) => ` and ${part}`)
    .join('');
  return `(
    select e.wallet_id, e.received_at as at from activity_events e where e.wallet_id is not null and e.received_at >= ${a} and e.received_at < ${b}${extraE}
    union all
    select t.wallet_id, t.created_at as at from transactions t where t.wallet_id is not null and t.created_at >= ${a} and t.created_at < ${b}${extraT}
  )`;
}

// ---------- Wallet counts from the records ----------

// Summary's wallet figures for one token, one protocol or every wallet, which the shared count (services/wallets.ts)
// can't split: wallets with an in-app event (after Accept All) or a transaction Hermes built for them.
type WalletScope = { include: 'users' | 'all'; token?: Filters['token']; protocol?: Filters['protocol'] };

interface RecordCounts {
  today: number; // active today, UTC
  week: number; // the last 7 days, today included
  month: number; // the last 30 days, today included
  allTime: number; // every wallet seen since the records began
  deposited: number; // wallets with a deposit that landed, ever
  since: string | null; // the day the first of them was seen
}

// Wallets in scope: the class filter, and with a token or protocol, wallets that ever used it
function walletScopeSql(filters: WalletScope, p: Params): string {
  const scoped =
    filters.token || filters.protocol
      ? ` and exists (select 1 from ${activitySql(filters, '1970-01-01T00:00:00Z', '2999-01-01T00:00:00Z', p)} x where x.wallet_id = w.id)`
      : '';
  return `w.network = ${p.add(solanaNetwork())} and ${classOk(filters)}${scoped}`;
}

async function recordWalletCounts(filters: WalletScope): Promise<RecordCounts> {
  const now = startOfDay(Date.now());
  const pa = new Params();
  const recent = activitySql(filters, new Date(now - 29 * DAY_MS).toISOString(), new Date(now + DAY_MS).toISOString(), pa);
  const today = pa.add(new Date(now).toISOString());
  const week = pa.add(new Date(now - 6 * DAY_MS).toISOString());
  const rollingQ = pool!.query(
    `select count(distinct a.wallet_id) filter (where a.at >= ${today}) as today,
            count(distinct a.wallet_id) filter (where a.at >= ${week}) as week,
            count(distinct a.wallet_id) as month
     from ${recent} a join wallets w on w.id = a.wallet_id where ${classOk(filters)}`,
    pa.values
  );
  const pw = new Params();
  const scope = walletScopeSql(filters, pw);
  const allQ = pool!.query(`select count(*) as total, min(w.first_seen_at) as since from wallets w where ${scope}`, pw.values);
  const pd = new Params();
  const dScope = walletScopeSql(filters, pd);
  const extra = [filters.token ? `t.token = ${pd.add(filters.token)}` : null, filters.protocol ? `t.protocol_id = ${pd.add(filters.protocol)}` : null]
    .filter(Boolean)
    .map((part) => ` and ${part}`)
    .join('');
  const depositedQ = pool!.query(
    `select count(distinct t.wallet_id) as deposited from transactions t join wallets w on w.id = t.wallet_id
     where t.kind in (${list(DEPOSIT_KINDS)}) and t.status in (${list(OK)}) and ${dScope}${extra}`,
    pd.values
  );
  const [rolling, all, deposited] = await Promise.all([rollingQ, allQ, depositedQ]);
  const since = all.rows[0]?.since;
  return {
    today: num(rolling.rows[0]?.today),
    week: num(rolling.rows[0]?.week),
    month: num(rolling.rows[0]?.month),
    allTime: num(all.rows[0]?.total),
    deposited: num(deposited.rows[0]?.deposited),
    since: since ? isoDay(new Date(since).getTime()) : null,
  };
}

interface WalletDay {
  day: string;
  active: number;
  returning: number; // active that day and first seen on an earlier day
  new: number; // first seen that day
}

// Active, returning and new wallets per UTC day of the window, every day listed
async function recordWalletDays(filters: WalletScope, window: Pick<Window, 'from' | 'to' | 'fromDay' | 'toDay'>): Promise<WalletDay[]> {
  const p = new Params();
  const act = activitySql(filters, window.from, window.to, p);
  const d1 = p.add(window.fromDay);
  const d2 = p.add(window.toDay);
  const nf = p.add(window.from);
  const nt = p.add(window.to);
  const scope = walletScopeSql(filters, p);
  const { rows } = await pool!.query(
    `with days as (select generate_series(${d1}::date, ${d2}::date, interval '1 day')::date as day),
     a as (
       select (a.at at time zone 'UTC')::date as day, count(distinct a.wallet_id) as active,
              count(distinct a.wallet_id) filter (where (w.first_seen_at at time zone 'UTC')::date < (a.at at time zone 'UTC')::date) as returning
       from ${act} a join wallets w on w.id = a.wallet_id where ${classOk(filters)} group by 1
     ),
     n as (
       select (w.first_seen_at at time zone 'UTC')::date as day, count(*) as new from wallets w
       where w.first_seen_at >= ${nf} and w.first_seen_at < ${nt} and ${scope} group by 1
     )
     select days.day, a.active, a.returning, n.new from days left join a using (day) left join n using (day) order by days.day`,
    p.values
  );
  return rows.map((row) => ({ day: isoDay(new Date(row.day).getTime()), active: num(row.active), returning: num(row.returning), new: num(row.new) }));
}

const txSums = (alias = 't') => `
  count(*) filter (where ${alias}.kind in (${list(DEPOSIT_KINDS)}) and ${alias}.status in (${list(OK)})) as deposits,
  coalesce(sum(${alias}.verified_usd) filter (where ${alias}.kind in (${list(DEPOSIT_KINDS)}) and ${alias}.status in (${list(OK)})), 0) as deposit_usd,
  count(*) filter (where ${alias}.kind in (${list(WITHDRAW_KINDS)}) and ${alias}.status in (${list(OK)})) as withdrawals,
  coalesce(sum(${alias}.verified_usd) filter (where ${alias}.kind in (${list(WITHDRAW_KINDS)}) and ${alias}.status in (${list(OK)})), 0) as withdrawal_usd,
  count(*) filter (where ${alias}.kind = '${REROUTE_KIND}' and ${alias}.status in (${list(OK)})) as reroutes,
  coalesce(sum(coalesce(${alias}.verified_usd, ${alias}.usd_value)) filter (where ${alias}.kind = '${REROUTE_KIND}' and ${alias}.status in (${list(OK)})), 0) as reroute_usd,
  count(*) filter (where ${alias}.status in (${list(OK)})) as succeeded,
  count(*) filter (where ${alias}.status in ('failed', 'expired')) as failed`;

interface Flows {
  deposits: number;
  depositUsd: number;
  withdrawals: number;
  withdrawalUsd: number;
  reroutes: number;
  rerouteUsd: number;
  succeeded: number;
  failed: number;
}
const flowsOf = (row: Record<string, unknown> | undefined): Flows => ({
  deposits: num(row?.deposits),
  depositUsd: num(row?.deposit_usd),
  withdrawals: num(row?.withdrawals),
  withdrawalUsd: num(row?.withdrawal_usd),
  reroutes: num(row?.reroutes),
  rerouteUsd: num(row?.reroute_usd),
  succeeded: num(row?.succeeded),
  failed: num(row?.failed),
});

export interface EventRow {
  id: number;
  name: string;
  category: string;
  at: string;
  clientAt: string | null;
  wallet: string | null;
  walletClass: string | null;
  visit: string | null;
  route: string | null;
  protocol: string | null;
  token: string | null;
  amount: number | null;
  properties: Record<string, unknown>;
  source: string;
  surface: string | null;
  transaction: { id: number; signature: string | null; status: string; explorer: string | null } | null;
}

const EVENT_SELECT = `e.id, e.event_name, e.received_at, e.client_occurred_at, e.session_id, e.route_id, e.protocol_id, e.token, e.amount,
  e.properties, e.source, e.surface, e.transaction_id, w.address, w.class, tx.signature as tx_signature, tx.status as tx_status`;
const EVENT_JOIN = `activity_events e left join wallets w on w.id = e.wallet_id left join transactions tx on tx.id = e.transaction_id`;

function eventRow(row: Record<string, any>): EventRow {
  return {
    id: Number(row.id),
    name: row.event_name,
    category: categoryOf(row.event_name),
    at: iso(row.received_at)!,
    clientAt: iso(row.client_occurred_at),
    wallet: row.address ?? null,
    walletClass: row.class ?? null,
    visit: row.session_id ? String(row.session_id).slice(-6) : null,
    route: row.route_id ?? null,
    protocol: row.protocol_id ?? null,
    token: row.token ?? null,
    amount: numOrNull(row.amount),
    properties: row.properties ?? {},
    source: row.source,
    surface: row.surface ?? null,
    transaction:
      row.transaction_id != null
        ? { id: Number(row.transaction_id), signature: row.tx_signature ?? null, status: row.tx_status, explorer: row.tx_signature ? explorerTx(row.tx_signature) : null }
        : null,
  };
}

/** Each record's transaction ID, the one the admin shows, searches and exports: HX- and its record number */
export const txRef = (id: number) => `HX-${String(id).padStart(6, '0')}`;
/** A record number from "HX-000123", "hx-123" or "123"; null for anything else (a signature or a build id) */
export function txIdOf(key: string): number | null {
  const match = /^(?:hx-?)?(\d{1,15})$/i.exec(key.trim());
  return match ? Number(match[1]) : null;
}

export interface TxRow {
  id: number;
  ref: string;
  createdAt: string;
  updatedAt: string;
  kind: string;
  family: string | null;
  route: string;
  fromRoute: string | null;
  protocol: string | null;
  token: string;
  mint: string | null;
  requested: number;
  usd: number | null;
  priceSource: string | null;
  priceAt: string | null;
  status: string;
  signature: string | null;
  explorer: string | null;
  wallet: string | null;
  walletClass: string | null;
  slot: number | null;
  blockTime: string | null;
  feeLamports: number | null;
  verifiedAmount: number | null;
  verifiedUsd: number | null;
  amountMismatch: boolean | null;
  provider: string | null;
  verifiedAt: string | null;
  attempts: number;
  failure: string | null;
  stop: { step: string; result: string; cause: string | null; reason: string | null; wallet: string | null; device: string | null; at: string | null } | null;
  sentVia: string | null;
  source: string | null; // android, web, or null when it wasn't recorded
  landedSeconds: number | null;
}

const TX_SELECT = `t.*, w.address, w.class`;

function txRow(row: Record<string, any>): TxRow {
  const created = row.created_at instanceof Date ? row.created_at.getTime() : Date.parse(row.created_at);
  const block = row.block_time ? (row.block_time instanceof Date ? row.block_time.getTime() : Date.parse(row.block_time)) : null;
  return {
    id: Number(row.id),
    ref: txRef(Number(row.id)),
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
    kind: row.kind,
    family: familyOf(row.kind),
    route: row.route_id,
    fromRoute: row.from_route_id ?? null,
    protocol: row.protocol_id ?? null,
    token: row.token,
    mint: row.asset_mint ?? null,
    requested: num(row.requested_amount),
    usd: numOrNull(row.usd_value),
    priceSource: row.price_source ?? null,
    priceAt: iso(row.price_at),
    status: row.status,
    signature: row.signature ?? null,
    explorer: row.signature ? explorerTx(row.signature) : null,
    wallet: row.address ?? null,
    walletClass: row.class ?? null,
    slot: numOrNull(row.slot),
    blockTime: iso(row.block_time),
    feeLamports: numOrNull(row.fee_lamports),
    verifiedAmount: numOrNull(row.verified_amount),
    verifiedUsd: numOrNull(row.verified_usd),
    amountMismatch: row.amount_mismatch ?? null,
    provider: row.verification_provider ?? null,
    verifiedAt: iso(row.verified_at),
    attempts: num(row.verify_attempts),
    failure: row.failure_reason ?? null,
    stop: row.stop_result
      ? {
          step: row.stop_step,
          result: row.stop_result,
          cause: row.stop_cause ?? null,
          reason: row.stop_reason ?? null,
          wallet: row.stop_wallet ?? null,
          device: row.stop_device ?? null,
          at: iso(row.stopped_at),
        }
      : null,
    sentVia: row.sent_via ?? null,
    source: row.source ?? null,
    // Build to landing, signing included; a wallet that waited counts its wait
    landedSeconds: block != null && block >= created - 60_000 ? Math.max(0, Math.round((block - created) / 1000)) : null,
  };
}

// ---------- Summary ----------

export async function insightsSummary(filters: Filters) {
  const window = windowOf(filters);
  // Transactions come from the records from their first full day, and from the daily counts before it
  const split = await splitWindow(window);
  const rw = split.recordsWindow;

  // Active today, in 7 and in 30 days whatever the window, and every wallet seen. Unfiltered and users only, the shared
  // count Users and Overview show (services/wallets.ts), which sees every wallet; for a token, a protocol or every
  // wallet, the records, the only place those splits exist.
  const shared = !filters.token && !filters.protocol && filters.include === 'users';
  const sharedQ = shared ? Promise.all([walletCounts(), walletWindow(window.fromDay, window.toDay)]) : Promise.resolve(null);
  const countsQ = recordWalletCounts(filters);

  // The window: active, new, returning
  const pw = new Params();
  const act = activitySql(filters, window.from, window.to, pw);
  const wFrom = pw.add(window.from);
  const walletsQ = pool!.query(
    `select count(distinct a.wallet_id) as active,
            count(distinct a.wallet_id) filter (where w.first_seen_at < ${wFrom}) as returning
     from ${act} a join wallets w on w.id = a.wallet_id where ${classOk(filters)}`,
    pw.values
  );
  const pn = new Params();
  const nf = pn.add(window.from);
  const nt = pn.add(window.to);
  const newQ = pool!.query(
    `select count(*) filter (where w.first_seen_at >= ${nf} and w.first_seen_at < ${nt}) as new from wallets w where ${walletScopeSql(filters, pn)}`,
    pn.values
  );

  // Transactions in the window
  const pt = new Params();
  const tw = txWhere(filters, rw, pt);
  const txQ = pool!.query(
    `select ${txSums()},
            count(*) filter (where t.status in (${list(PENDING)})) as pending,
            count(*) filter (where t.status = 'abandoned') as abandoned,
            count(*) filter (where t.status = 'mismatch') as mismatch,
            count(*) filter (where t.amount_mismatch) as amount_mismatch,
            count(*) filter (where t.status in (${list(ENDED)})) as ended,
            count(*) as built
     from transactions t left join wallets w on w.id = t.wallet_id where ${tw}`,
    pt.values
  );

  // Per day: wallets from the shared count, transactions from the records
  const walletDaysQ = recordWalletDays(filters, window);
  const pd = new Params();
  const d1 = pd.add(window.fromDay);
  const d2 = pd.add(window.toDay);
  const twD = txWhere(filters, rw, pd);
  const daysQ = pool!.query(
    `with days as (select generate_series(${d1}::date, ${d2}::date, interval '1 day')::date as day),
     x as (
       select (t.created_at at time zone 'UTC')::date as day, ${txSums()}
       from transactions t left join wallets w on w.id = t.wallet_id where ${twD} group by 1
     )
     select days.day, x.deposits, x.deposit_usd, x.withdrawals, x.withdrawal_usd, x.reroutes, x.reroute_usd, x.succeeded, x.failed
     from days left join x using (day) order by days.day`,
    pd.values
  );

  // Events by name, for categories
  const pe = new Params();
  const ew = eventWhere(filters, window, pe);
  const eventsQ = pool!.query(
    `select e.event_name, count(*) as events, count(distinct e.wallet_id) as wallets
     from activity_events e left join wallets w on w.id = e.wallet_id where ${ew} group by 1`,
    pe.values
  );

  // Protocols and assets
  const pp = new Params();
  const tp = txWhere(filters, rw, pp);
  const protocolsQ = pool!.query(
    `select t.protocol_id, count(distinct t.wallet_id) filter (where t.status in (${list(OK)})) as wallets, ${txSums()}
     from transactions t left join wallets w on w.id = t.wallet_id where ${tp} group by 1`,
    pp.values
  );
  const pas = new Params();
  const tas = txWhere(filters, rw, pas);
  const assetsQ = pool!.query(
    `select t.token, ${txSums()},
            coalesce(sum(t.verified_amount) filter (where t.kind in (${list(DEPOSIT_KINDS)}) and t.status in (${list(OK)})), 0) as deposit_amount,
            coalesce(sum(t.verified_amount) filter (where t.kind in (${list(WITHDRAW_KINDS)}) and t.status in (${list(OK)})), 0) as withdrawal_amount
     from transactions t left join wallets w on w.id = t.wallet_id where ${tas} group by 1`,
    pas.values
  );

  // Recent
  const pr = new Params();
  const er = eventWhere(filters, window, pr);
  const recentEventsQ = pool!.query(`select ${EVENT_SELECT} from ${EVENT_JOIN} where ${er} order by e.id desc limit 10`, pr.values);
  const prt = new Params();
  const tr = txWhere(filters, window, prt);
  const recentTxQ = pool!.query(`select ${TX_SELECT} from transactions t left join wallets w on w.id = t.wallet_id where ${tr} order by t.id desc limit 10`, prt.values);

  const freshnessQ = pool!.query(
    `select (select max(received_at) from activity_events where source <> 'api') as last_event,
            (select max(created_at) from transactions) as last_transaction,
            (select max(verified_at) from transactions where status in ('confirmed', 'finalized', 'failed')) as last_verified`
  );

  const [sharedCounts, recordCounts, wallets, fresh, tx, days, recordDays, events, protocols, assets, recentEvents, recentTx, freshness, counted] = await Promise.all([
    sharedQ.catch(() => null),
    countsQ,
    walletsQ,
    newQ,
    txQ,
    daysQ,
    walletDaysQ,
    eventsQ,
    protocolsQ,
    assetsQ,
    recentEventsQ,
    recentTxQ,
    freshnessQ,
    dailyCounts(filters, split),
  ]);

  const [sc, sw] = sharedCounts ?? [null, null];
  const useShared = !!sc?.on && !!sw;
  const perDay = useShared ? sw!.days : recordDays;
  const walletFigures = useShared
    ? { source: 'all' as const, total: sc!.allTime, daw: sc!.today, waw: sc!.week, maw: sc!.month, active: sw!.active, new: sw!.new, returning: sw!.returning }
    : {
        source: 'records' as const,
        total: recordCounts.allTime,
        daw: recordCounts.today,
        waw: recordCounts.week,
        maw: recordCounts.month,
        active: num(wallets.rows[0]?.active),
        new: num(fresh.rows[0]?.new),
        returning: num(wallets.rows[0]?.returning),
      };

  const t = tx.rows[0] ?? {};
  const flows = addFlows(flowsOf(t), counted);
  const built = num(t.built) + sumOf(counted, 'built');
  const ended = num(t.ended) + sumOf(counted, 'ended');
  const categories = new Map<string, { category: string; events: number; names: { name: string; events: number; wallets: number }[] }>();
  for (const category of CATEGORIES) categories.set(category, { category, events: 0, names: [] });
  for (const row of events.rows) {
    const category = categoryOf(row.event_name);
    const entry = categories.get(category) ?? { category, events: 0, names: [] };
    entry.events += num(row.events);
    entry.names.push({ name: row.event_name, events: num(row.events), wallets: num(row.wallets) });
    categories.set(category, entry);
  }
  for (const entry of categories.values()) entry.names.sort((a, b) => b.events - a.events);

  // Protocols and assets: the records' rows with the counts' added, and any the counts alone have
  const protocolRows = new Map<string, { protocol: string; wallets: number } & Flows>();
  for (const row of protocols.rows) {
    if (!row.protocol_id) continue;
    protocolRows.set(row.protocol_id, { protocol: row.protocol_id as string, wallets: num(row.wallets), ...flowsOf(row) });
  }
  for (const row of counted) {
    if (!row.protocol) continue;
    const entry = protocolRows.get(row.protocol) ?? { protocol: row.protocol, wallets: 0, ...flowsOf(undefined) };
    protocolRows.set(row.protocol, addFlows(entry, [row]));
  }
  const assetRows = new Map<string, { token: string; depositAmount: number; withdrawalAmount: number } & Flows>();
  for (const row of assets.rows) {
    assetRows.set(row.token, { token: row.token as string, depositAmount: num(row.deposit_amount), withdrawalAmount: num(row.withdrawal_amount), ...flowsOf(row) });
  }
  for (const row of counted) {
    const entry = assetRows.get(row.token) ?? { token: row.token, depositAmount: 0, withdrawalAmount: 0, ...flowsOf(undefined) };
    const next = addFlows(entry, [row]);
    next.depositAmount += row.depositAmount;
    next.withdrawalAmount += row.withdrawalAmount;
    assetRows.set(row.token, next);
  }

  return {
    window,
    definitions: DEFINITIONS,
    history: historyOf(split),
    freshness: {
      lastEvent: iso(freshness.rows[0]?.last_event),
      lastTransaction: iso(freshness.rows[0]?.last_transaction),
      lastVerified: iso(freshness.rows[0]?.last_verified),
    },
    wallets: walletFigures,
    flows: {
      ...flows,
      volumeUsd: flows.depositUsd + flows.withdrawalUsd + flows.rerouteUsd,
      netUsd: flows.depositUsd - flows.withdrawalUsd,
    },
    outcomes: {
      built,
      succeeded: flows.succeeded,
      failed: flows.failed,
      pending: num(t.pending),
      abandoned: num(t.abandoned),
      mismatch: num(t.mismatch),
      amountMismatch: num(t.amount_mismatch),
      successRate: ended > 0 ? flows.succeeded / ended : null,
    },
    days: days.rows.map((row) => {
      const day = isoDay(new Date(row.day).getTime());
      const w = perDay.find((entry) => entry.day === day);
      return {
        day,
        active: w?.active ?? 0,
        returning: w?.returning ?? 0,
        new: w?.new ?? 0,
        ...addFlows(flowsOf(row), counted.filter((entry) => entry.day === day)),
      };
    }),
    categories: [...categories.values()],
    protocols: [...protocolRows.values()].sort(
      (a, b) => b.depositUsd + b.withdrawalUsd + b.rerouteUsd - (a.depositUsd + a.withdrawalUsd + a.rerouteUsd) || b.succeeded - a.succeeded
    ),
    assets: [...assetRows.values()].sort((a, b) => b.depositUsd + b.withdrawalUsd + b.rerouteUsd - (a.depositUsd + a.withdrawalUsd + a.rerouteUsd)),
    recentEvents: recentEvents.rows.map(eventRow),
    recentTransactions: recentTx.rows.map(txRow),
  };
}

// ---------- Wallets ----------

export const walletsSchema = z.object({
  q: z.string().trim().max(64).optional(),
  class: z.enum(['user', 'internal', 'test', 'all']).default('all'),
  protocol: z
    .string()
    .refine((value) => PROTOCOLS.includes(value), 'Unknown protocol')
    .optional(),
  activity: z.enum(['any', 'deposited', 'transacted', 'browsing']).default('any'),
  seen: z.coerce
    .number()
    .int()
    .refine((value) => [0, 1, 7, 30, 90].includes(value), 'Last active within 1, 7, 30 or 90 days')
    .default(0),
  sort: z.enum(['last_active', 'first_seen', 'volume', 'transactions', 'interactions']).default('last_active'),
  page: z.coerce.number().int().min(0).max(10_000).default(0),
});

const SORTS: Record<z.infer<typeof walletsSchema>['sort'], string> = {
  last_active: 'w.last_active_at desc',
  first_seen: 'w.first_seen_at desc',
  volume: '(coalesce(tx.deposit_usd, 0) + coalesce(tx.withdrawal_usd, 0) + coalesce(tx.reroute_usd, 0)) desc, w.last_active_at desc',
  transactions: 'coalesce(tx.transactions, 0) desc, w.last_active_at desc',
  interactions: 'coalesce(ev.interactions, 0) desc, w.last_active_at desc',
};

export async function walletDirectory(query: z.infer<typeof walletsSchema>, every = 0) {
  const p = new Params();
  const where = [`w.network = ${p.add(solanaNetwork())}`];
  if (query.q) {
    if (query.q.length >= 32) where.push(`w.address = ${p.add(query.q)}`);
    else if (query.q.length >= 3) where.push(`w.address like ${p.add(`${query.q.replace(/[%_\\]/g, '')}%`)}`);
  }
  if (query.class !== 'all') where.push(`w.class = ${p.add(query.class)}`);
  if (query.protocol) {
    const protocol = p.add(query.protocol);
    where.push(
      `(exists (select 1 from transactions t2 where t2.wallet_id = w.id and t2.protocol_id = ${protocol}) or exists (select 1 from activity_events e2 where e2.wallet_id = w.id and e2.protocol_id = ${protocol}))`
    );
  }
  if (query.activity === 'deposited') where.push('coalesce(tx.deposits, 0) > 0');
  if (query.activity === 'transacted') where.push('coalesce(tx.transactions, 0) > 0');
  if (query.activity === 'browsing') where.push('coalesce(tx.transactions, 0) = 0');
  if (query.seen > 0) where.push(`w.last_active_at >= now() - ${p.add(`${query.seen} days`)}::interval`);
  // A download takes every matching wallet (up to its cap) in place of one page
  const limit = p.add(every || PAGE);
  const offset = p.add(every ? 0 : query.page * PAGE);

  const rows = (
    await pool!.query(
      `with tx as (
         select t.wallet_id, ${txSums()}, count(*) as transactions,
                count(distinct t.protocol_id) filter (where t.status in (${list(OK)})) as protocols, max(t.created_at) as last_tx
         from transactions t where t.wallet_id is not null group by t.wallet_id
       ),
       ev as (
         select e.wallet_id, count(*) filter (where e.source <> 'api') as interactions,
                count(distinct e.protocol_id) filter (where e.source <> 'api') as event_protocols
         from activity_events e where e.wallet_id is not null group by e.wallet_id
       )
       select w.id, w.address, w.class, w.class_note, w.first_seen_at, w.last_active_at,
              tx.deposits, tx.deposit_usd, tx.withdrawals, tx.withdrawal_usd, tx.reroutes, tx.reroute_usd, tx.transactions, tx.protocols, tx.last_tx,
              ev.interactions,
              (select e3.event_name from activity_events e3 where e3.wallet_id = w.id order by e3.id desc limit 1) as last_event,
              (select e4.properties->>'walletApp' from activity_events e4 where e4.wallet_id = w.id and e4.event_name = 'wallet_connected'
                 and e4.properties ? 'walletApp' order by e4.id desc limit 1) as wallet_app,
              count(*) over () as total
       from wallets w left join tx on tx.wallet_id = w.id left join ev on ev.wallet_id = w.id
       where ${where.join(' and ')}
       order by ${SORTS[query.sort]}
       limit ${limit} offset ${offset}`,
      p.values
    )
  ).rows;

  return {
    page: query.page,
    pageSize: PAGE,
    total: num(rows[0]?.total),
    wallets: rows.map((row) => ({
      address: row.address as string,
      class: row.class as string,
      classNote: (row.class_note as string | null) ?? null,
      firstSeen: iso(row.first_seen_at)!,
      lastActive: iso(row.last_active_at)!,
      walletApp: (row.wallet_app as string | null) ?? null,
      interactions: num(row.interactions),
      transactions: num(row.transactions),
      protocols: num(row.protocols),
      lastEvent: (row.last_event as string | null) ?? null,
      ...flowsOf(row),
      volumeUsd: num(row.deposit_usd) + num(row.withdrawal_usd) + num(row.reroute_usd),
    })),
  };
}

export async function walletProfile(address: string, before: number | null) {
  const wallet = (
    await pool!.query(`select * from wallets where address = $1 order by (network = $2) desc, last_active_at desc limit 1`, [address, solanaNetwork()])
  ).rows[0];
  if (!wallet) return null;
  const id = wallet.id;

  const [summary, statuses, protocols, protocolEvents, assets, apps, timeline, transactions, transfers, card] = await Promise.all([
    pool!.query(`select ${txSums()}, count(*) as transactions from transactions t where t.wallet_id = $1`, [id]),
    pool!.query(`select t.status, count(*) as n from transactions t where t.wallet_id = $1 group by 1`, [id]),
    pool!.query(
      `select t.protocol_id, ${txSums()}, count(*) as transactions, max(t.created_at) as last_at
       from transactions t where t.wallet_id = $1 and t.protocol_id is not null group by 1`,
      [id]
    ),
    pool!.query(
      `select e.protocol_id, count(*) filter (where e.event_name in ('opportunity_viewed', 'protocol_detail_viewed')) as views,
              count(*) filter (where e.source <> 'api') as interactions, max(e.received_at) as last_at
       from activity_events e where e.wallet_id = $1 and e.protocol_id is not null group by 1`,
      [id]
    ),
    pool!.query(
      `select t.token, ${txSums()},
              coalesce(sum(t.verified_amount) filter (where t.kind in (${list(DEPOSIT_KINDS)}) and t.status in (${list(OK)})), 0) as deposit_amount,
              coalesce(sum(t.verified_amount) filter (where t.kind in (${list(WITHDRAW_KINDS)}) and t.status in (${list(OK)})), 0) as withdrawal_amount
       from transactions t where t.wallet_id = $1 group by 1`,
      [id]
    ),
    pool!.query(
      `select coalesce(e.properties->>'walletApp', 'Not named') as app, count(*) as times, min(e.received_at) as first_at, max(e.received_at) as last_at
       from activity_events e where e.wallet_id = $1 and e.event_name = 'wallet_connected' group by 1 order by max(e.received_at) desc`,
      [id]
    ),
    pool!.query(
      `select ${EVENT_SELECT} from ${EVENT_JOIN} where e.wallet_id = $1 ${before ? 'and e.id < $2' : ''} order by e.id desc limit 101`,
      before ? [id, before] : [id]
    ),
    pool!.query(`select ${TX_SELECT} from transactions t left join wallets w on w.id = t.wallet_id where t.wallet_id = $1 order by t.id desc limit 100`, [id]),
    pool!.query(
      `select tt.transaction_id, tt.token_mint, tt.amount_decimal, tt.direction from transaction_transfers tt
       join transactions t on t.id = tt.transaction_id where t.wallet_id = $1 order by tt.transaction_id desc limit 400`,
      [id]
    ),
    // The score card: where it ranks among users by first seen, how many days it came, and its milestones
    pool!.query(
      `select
         (select count(*) + 1 from wallets o where o.network = w.network and o.class = 'user' and o.first_seen_at < w.first_seen_at) as rank,
         (select count(*) from wallets o where o.network = w.network and o.class = 'user') as users,
         (select count(distinct d) from (
            select (received_at at time zone 'UTC')::date as d from activity_events where wallet_id = w.id and source <> 'api'
            union select (created_at at time zone 'UTC')::date from transactions where wallet_id = w.id) days) as days_active,
         (select count(distinct session_id) from activity_events where wallet_id = w.id and session_id is not null) as visits,
         (select min(created_at) from transactions where wallet_id = w.id and kind in (${list(DEPOSIT_KINDS)}) and status in (${list(OK)})) as first_deposit_at,
         (select count(*) from transactions where wallet_id = w.id and kind in (${list(DEPOSIT_KINDS)}) and status in (${list(OK)})) as deposits,
         (select count(*) from transactions where wallet_id = w.id and kind = '${REROUTE_KIND}' and status in (${list(OK)})) as reroutes,
         (select count(*) from transactions where wallet_id = w.id and kind = 'gift' and status in (${list(OK)})) as gifts,
         (select count(*) from transactions where wallet_id = w.id and kind = 'claim' and status in (${list(OK)})) as claims,
         (select count(*) from transactions where wallet_id = w.id and stop_result = 'declined') as declined,
         (select count(*) from transactions where wallet_id = w.id and status in ('abandoned', 'expired', 'failed')) as stopped,
         (select count(*) from activity_events where wallet_id = w.id and event_name = 'alerts_enabled') as alerts,
         (select array_agg(distinct s) from (
            select source as s from transactions where wallet_id = w.id and source is not null
            union select source from activity_events where wallet_id = w.id and source in ('web', 'android')) src) as sources
       from wallets w where w.id = $1`,
      [id]
    ),
  ]);

  const transfersBy = new Map<number, { mint: string; amount: number; direction: string }[]>();
  for (const row of transfers.rows) {
    const items = transfersBy.get(Number(row.transaction_id)) ?? [];
    items.push({ mint: row.token_mint, amount: num(row.amount_decimal), direction: row.direction });
    transfersBy.set(Number(row.transaction_id), items);
  }
  const byProtocol = new Map<string, Record<string, unknown>>();
  for (const row of protocols.rows) byProtocol.set(row.protocol_id, { ...row });
  for (const row of protocolEvents.rows) byProtocol.set(row.protocol_id, { ...(byProtocol.get(row.protocol_id) ?? {}), views: row.views, interactions: row.interactions, event_last: row.last_at });
  const flows = flowsOf(summary.rows[0]);
  const events = timeline.rows.slice(0, 100).map(eventRow);

  return {
    address: wallet.address as string,
    network: wallet.network as string,
    class: wallet.class as string,
    classNote: (wallet.class_note as string | null) ?? null,
    tags: (wallet.tags as string[] | null) ?? [],
    tagsNote: (wallet.tags_note as string | null) ?? null,
    card: cardOf(card.rows[0], wallet.first_seen_at),
    story: storyOf(events, transactions.rows.map(txRow)),
    firstSeen: iso(wallet.first_seen_at)!,
    lastActive: iso(wallet.last_active_at)!,
    summary: {
      ...flows,
      volumeUsd: flows.depositUsd + flows.withdrawalUsd + flows.rerouteUsd,
      netUsd: flows.depositUsd - flows.withdrawalUsd,
      transactions: num(summary.rows[0]?.transactions),
      statuses: Object.fromEntries(statuses.rows.map((row) => [row.status, num(row.n)])) as Record<string, number>,
    },
    protocols: [...byProtocol.entries()]
      .map(([protocol, row]) => ({
        protocol,
        transactions: num(row.transactions),
        ...flowsOf(row),
        views: num(row.views),
        interactions: num(row.interactions),
        lastAt: [iso(row.last_at), iso(row.event_last)].filter(Boolean).sort().pop() ?? null,
      }))
      .sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? '')),
    assets: assets.rows.map((row) => ({ token: row.token as string, depositAmount: num(row.deposit_amount), withdrawalAmount: num(row.withdrawal_amount), ...flowsOf(row) })),
    walletApps: apps.rows.map((row) => ({ app: row.app as string, times: num(row.times), firstAt: iso(row.first_at)!, lastAt: iso(row.last_at)! })),
    timeline: events,
    timelineMore: timeline.rows.length > 100 ? events[events.length - 1].id : null,
    transactions: transactions.rows.map((row) => ({ ...txRow(row), transfers: transfersBy.get(Number(row.id)) ?? [] })),
    explorer: `https://solscan.io/account/${wallet.address}${wallet.network === 'devnet' ? '?cluster=devnet' : ''}`,
  };
}

function cardOf(row: Record<string, any> | undefined, firstSeen: Date) {
  const firstDeposit = row?.first_deposit_at ? new Date(row.first_deposit_at) : null;
  return {
    // Its place among users by first seen; null for an internal or test wallet's own count
    rank: num(row?.rank),
    users: num(row?.users),
    daysActive: num(row?.days_active),
    visits: num(row?.visits),
    firstDepositAt: iso(firstDeposit),
    // From the first time Hermes saw the wallet to its first deposit that landed
    secondsToFirstDeposit: firstDeposit ? Math.max(0, Math.round((firstDeposit.getTime() - new Date(firstSeen).getTime()) / 1000)) : null,
    deposits: num(row?.deposits),
    reroutes: num(row?.reroutes),
    gifts: num(row?.gifts),
    claims: num(row?.claims),
    declined: num(row?.declined),
    stopped: num(row?.stopped),
    alerts: num(row?.alerts) > 0,
    sources: ((row?.sources as string[] | null) ?? []).filter(Boolean).sort(),
  };
}

const KIND_WORD: Record<string, string> = {
  deposit: 'deposit',
  split: 'split deposit',
  withdraw: 'withdrawal',
  move: 'Reroute',
  'move-out': 'Reroute',
  gift: 'claim link',
  claim: 'claim',
};
const STOP_WORD: Record<string, string> = {
  declined: 'declined it in the wallet',
  'sign-failed': 'the wallet failed to sign',
  'wallet-failed': "the wallet's send failed",
  failed: "the wallet's send failed",
  'send-failed': "Hermes's send failed",
  refused: "the network's test run refused it",
  'not-landed': 'it never landed',
  'no-answer': 'the wallet never answered',
};

/**
 * What a wallet did, read as a story, oldest first: one line per visit or day, its steps joined by arrows. Built from
 * the events it sent (after Accept All, or from the app) and every transaction Hermes built for it.
 */
function storyOf(events: EventRow[], txs: TxRow[]): { day: string; steps: string[] }[] {
  type Step = { at: string; text: string; key: string };
  const steps: Step[] = [];
  for (const e of events) {
    if (e.source === 'api') continue;
    const route = e.route ? (getRoute(e.route)?.name ?? e.route) : '';
    const text =
      e.name === 'wallet_connected'
        ? `Connected ${String(e.properties.walletApp ?? 'a wallet')}`
        : e.name === 'wallet_disconnected'
          ? 'Disconnected'
          : e.name === 'opportunity_viewed'
            ? `Opened ${route}`
            : e.name === 'protocol_detail_viewed'
              ? `Read ${route}'s ${e.properties.part === 'why' ? 'score' : 'details'}`
              : e.name === 'amount_entered'
                ? `Typed ${e.amount ?? ''} ${e.token ?? ''}`.replace(/\s+/g, ' ').trim()
                : e.name === 'quote_requested'
                  ? `Reviewed a ${KIND_WORD[String(e.properties.kind)] ?? String(e.properties.kind)}${route ? ` into ${route}` : ''}`
                  : e.name === 'quote_rejected'
                    ? 'Closed the review unsigned'
                    : e.name === 'portfolio_viewed'
                      ? 'Checked Portfolio'
                      : e.name === 'alerts_enabled'
                        ? 'Turned on alerts'
                        : e.name === 'page_viewed'
                          ? ''
                          : '';
    if (text) steps.push({ at: e.at, text, key: text });
  }
  for (const t of txs) {
    const kind = KIND_WORD[t.kind] ?? t.kind;
    const name = getRoute(t.route)?.name ?? t.route;
    const into = t.kind === 'withdraw' ? ` from ${name}` : ` into ${name}`;
    const amount = `${Number(t.requested.toPrecision(6))} ${t.token}`;
    const end =
      t.status === 'confirmed' || t.status === 'finalized'
        ? `${kind[0].toUpperCase()}${kind.slice(1)} of ${amount}${into} landed`
        : t.stop
          ? `Built a ${kind} of ${amount}${into}, then ${STOP_WORD[t.stop.result] ?? t.stop.result}${t.stop.wallet && t.stop.wallet !== 'unknown' ? ` (${t.stop.wallet})` : ''}`
          : t.status === 'failed'
            ? `A ${kind} of ${amount}${into} failed on chain`
            : t.status === 'abandoned' || t.status === 'expired'
              ? `Built a ${kind} of ${amount}${into}, never signed`
              : `Built a ${kind} of ${amount}${into}, waiting`;
    steps.push({ at: t.createdAt, text: end, key: end });
  }
  steps.sort((a, b) => a.at.localeCompare(b.at));
  // Repeats in a row read once ("Opened jito" three times is one step)
  const lines: { day: string; steps: string[] }[] = [];
  let lastAt = 0;
  for (const step of steps) {
    const at = new Date(step.at).getTime();
    const day = step.at.slice(0, 10);
    const line = lines[lines.length - 1];
    // A gap of more than 30 minutes starts a new line, as a new visit does
    if (!line || at - lastAt > 30 * 60 * 1000 || line.day !== day) lines.push({ day, steps: [step.text] });
    else if (line.steps[line.steps.length - 1] !== step.text) line.steps.push(step.text);
    lastAt = at;
  }
  return lines.reverse().slice(0, 60);
}

export const tagsSchema = z.object({
  tags: z.array(z.string().trim().toLowerCase().min(1).max(30).regex(/^[\w .+-]+$/)).max(12),
  note: z.string().trim().max(500).nullable().optional(),
});

export async function walletTags(address: string): Promise<{ tags: string[]; note: string | null } | null> {
  const row = (await pool!.query(`select tags, tags_note from wallets where address = $1 and network = $2`, [address, solanaNetwork()])).rows[0];
  return row ? { tags: row.tags ?? [], note: row.tags_note ?? null } : null;
}

export async function setWalletTags(address: string, value: z.infer<typeof tagsSchema>): Promise<void> {
  await pool!.query(`update wallets set tags = $3, tags_note = $4 where address = $1 and network = $2`, [
    address,
    solanaNetwork(),
    [...new Set(value.tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))],
    value.note || null,
  ]);
}

export const classSchema = z.object({
  class: z.enum(['user', 'internal', 'test']),
  note: z.string().trim().max(200).nullable().optional(),
});

export async function walletClass(address: string): Promise<{ class: string; note: string | null } | null> {
  const row = (await pool!.query(`select class, class_note from wallets where address = $1 and network = $2`, [address, solanaNetwork()])).rows[0];
  return row ? { class: row.class, note: row.class_note ?? null } : null;
}

export async function setWalletClass(address: string, value: z.infer<typeof classSchema>): Promise<void> {
  await pool!.query(`update wallets set class = $3, class_note = $4 where address = $1 and network = $2`, [address, solanaNetwork(), value.class, value.note || null]);
  // The shared count leaves internal and test wallets out from now on
  forgetTeam();
}

// ---------- Activity ----------

export const activitySchema = filtersSchema.extend({
  wallet: z.string().trim().max(64).optional(),
  name: z
    .string()
    .refine((value) => EVENT_NAMES.includes(value), 'Unknown event')
    .optional(),
  category: z.enum(CATEGORIES).optional(),
  outcome: z.enum(TX_STAGES).optional(),
  source: z.enum(['app', 'api']).optional(),
  before: z.coerce.number().int().positive().optional(),
});

export async function activityFeed(query: z.infer<typeof activitySchema>) {
  const window = windowOf(query, 7);
  const p = new Params();
  const where = [eventWhere(query, window, p)];
  if (query.wallet) where.push(`w.address = ${p.add(query.wallet)}`);
  if (query.name) where.push(`e.event_name = ${p.add(query.name)}`);
  if (query.category) where.push(`e.event_name = any(${p.add(EVENT_NAMES.filter((name) => categoryOf(name) === query.category))})`);
  if (query.outcome) where.push(`e.event_name = any(${p.add(TX_FAMILIES.map((family) => `${family}_${query.outcome}`))})`);
  if (query.source === 'app') where.push(`e.source <> 'api'`);
  if (query.source === 'api') where.push(`e.source = 'api'`);
  if (query.before) where.push(`e.id < ${p.add(query.before)}`);
  const rows = (await pool!.query(`select ${EVENT_SELECT} from ${EVENT_JOIN} where ${where.join(' and ')} order by e.id desc limit ${PAGE + 1}`, p.values)).rows;
  const events = rows.slice(0, PAGE).map(eventRow);
  return { window, events, next: rows.length > PAGE ? events[events.length - 1].id : null, names: EVENT_NAMES, definitions: DEFINITIONS };
}

// The deposit funnel: distinct wallets, each step after the one before, in the window
export const FUNNEL = [
  { key: 'connected', label: 'Connected a wallet', names: ['wallet_connected'] },
  { key: 'viewed', label: 'Opened a route', names: ['opportunity_viewed', 'protocol_detail_viewed'] },
  { key: 'decided', label: 'Typed an amount or chose a strategy', names: ['amount_entered', 'strategy_selected'] },
  { key: 'quoted', label: 'Opened a deposit review', names: ['quote_requested'] },
  { key: 'initiated', label: 'Built a deposit', names: ['deposit_initiated'] },
  { key: 'landed', label: 'Deposit confirmed on chain', names: ['deposit_confirmed', 'deposit_finalized'] },
] as const;

export async function activityInsights(filters: Filters) {
  const window = windowOf(filters, 7);
  const p = new Params();
  const from = p.add(window.from);
  const to = p.add(window.to);
  const cls = classOk(filters);
  // Each step: a wallet's first time doing it, no earlier than its time at the step before
  const steps = FUNNEL.map((step, index) => {
    const names = p.add(step.names);
    if (index === 0) {
      return `s0 as (select e.wallet_id, min(e.received_at) as at from activity_events e join wallets w on w.id = e.wallet_id
        where e.event_name = any(${names}) and e.received_at >= ${from} and e.received_at < ${to} and ${cls} group by 1)`;
    }
    return `s${index} as (select s.wallet_id, min(e.received_at) as at from s${index - 1} s join activity_events e on e.wallet_id = s.wallet_id
      and e.event_name = any(${names}) and e.received_at >= s.at and e.received_at < ${to} group by 1)`;
  });
  const funnelQ = pool!.query(`with ${steps.join(',\n')} select ${FUNNEL.map((_, i) => `(select count(*) from s${i}) as s${i}`).join(', ')}`, p.values);

  const pd = new Params();
  const ew = eventWhere(filters, window, pd);
  const byDayQ = pool!.query(
    `select (e.received_at at time zone 'UTC')::date as day, e.event_name, count(*) as events
     from activity_events e left join wallets w on w.id = e.wallet_id where ${ew} group by 1, 2`,
    pd.values
  );
  const [funnel, byDay] = await Promise.all([funnelQ, byDayQ]);
  const counts = FUNNEL.map((_, i) => num(funnel.rows[0]?.[`s${i}`]));

  const days = new Map<string, Record<string, number>>();
  for (let t = Date.parse(window.from); t < Date.parse(window.to); t += DAY_MS) {
    days.set(isoDay(t), Object.fromEntries(CATEGORIES.map((c) => [c, 0])));
  }
  for (const row of byDay.rows) {
    const key = isoDay(new Date(row.day).getTime());
    const entry = days.get(key);
    if (entry) entry[categoryOf(row.event_name)] = (entry[categoryOf(row.event_name)] ?? 0) + num(row.events);
  }

  return {
    window,
    definitions: DEFINITIONS,
    funnel: FUNNEL.map((step, i) => ({
      key: step.key,
      label: step.label,
      events: [...step.names],
      wallets: counts[i],
      fromPrevious: i === 0 ? null : counts[i - 1] > 0 ? counts[i] / counts[i - 1] : null,
      dropped: i === 0 ? null : counts[i - 1] - counts[i],
    })),
    days: [...days.entries()].map(([day, byCategory]) => ({ day, ...byCategory })),
    categories: CATEGORIES,
  };
}

// ---------- Transactions ----------

export const transactionsSchema = filtersSchema.extend({
  status: z.enum(['pending', 'initiated', 'signature_received', 'verification_error', 'confirmed', 'finalized', 'failed', 'expired', 'abandoned', 'mismatch']).optional(),
  family: z.enum(['deposit', 'withdrawal', 'reroute', 'claim-link', 'step']).optional(),
  route: z
    .string()
    .refine((value) => !!getRoute(value), 'Unknown route')
    .optional(),
  wallet: z.string().trim().max(64).optional(),
  q: z.string().trim().max(100).optional(),
  flagged: z.enum(['amount', 'any']).optional(),
  source: z.enum(['android', 'web']).optional(),
  before: z.coerce.number().int().positive().optional(),
});

const FAMILY_KINDS: Record<string, string[]> = { deposit: DEPOSIT_KINDS, withdrawal: WITHDRAW_KINDS, reroute: REROUTE_KINDS, 'claim-link': ['gift', 'claim'], step: ['step'] };

// The list's filters as SQL: the summary's (every status) and the list's (its status too)
function transactionFilter(query: z.infer<typeof transactionsSchema>) {
  const window = windowOf(query, 7);
  const p = new Params();
  const base = txWhere(query, window, p);
  const where = [base];
  if (query.route) where.push(`(t.route_id = ${p.add(query.route)} or t.from_route_id = $${p.values.length})`);
  if (query.wallet) where.push(`w.address = ${p.add(query.wallet)}`);
  if (query.family) where.push(`t.kind = any(${p.add(FAMILY_KINDS[query.family])})`);
  if (query.source) where.push(`t.source = ${p.add(query.source)}`);
  if (query.flagged === 'amount') where.push('t.amount_mismatch');
  if (query.flagged === 'any') where.push(`(t.amount_mismatch or t.status in ('mismatch', 'verification_error'))`);
  if (query.q) {
    const ref = txIdOf(query.q);
    if (ref != null) where.push(`t.id = ${p.add(ref)}`);
    else where.push(`(t.signature = ${p.add(query.q)} or t.build_id = $${p.values.length})`);
  }
  // The summary covers every status; the list follows the status filter too
  const summaryWhere = where.join(' and ');
  const summaryValues = [...p.values];
  if (query.status === 'pending') where.push(`t.status = any(${p.add(PENDING)})`);
  else if (query.status) where.push(`t.status = ${p.add(query.status)}`);
  return { window, p, where, summaryWhere, summaryValues };
}

export async function transactionList(query: z.infer<typeof transactionsSchema>) {
  const { window, p, where, summaryWhere, summaryValues } = transactionFilter(query);
  if (query.before) where.push(`t.id < ${p.add(query.before)}`);

  const [rows, summary, landed, users] = await Promise.all([
    pool!.query(`select ${TX_SELECT} from transactions t left join wallets w on w.id = t.wallet_id where ${where.join(' and ')} order by t.id desc limit ${PAGE + 1}`, p.values),
    pool!.query(
      `select t.status, count(*) as n, count(*) filter (where t.amount_mismatch) as amount_mismatch, coalesce(sum(t.verify_attempts), 0) as attempts
       from transactions t left join wallets w on w.id = t.wallet_id where ${summaryWhere} group by 1`,
      summaryValues
    ),
    pool!.query(
      `select percentile_cont(0.5) within group (order by extract(epoch from (t.block_time - t.created_at))) as median
       from transactions t left join wallets w on w.id = t.wallet_id
       where ${summaryWhere} and t.block_time is not null and t.status in (${list(OK)}) and t.block_time >= t.created_at - interval '1 minute'`,
      summaryValues
    ),
    // The users behind these transactions: every wallet one was built for, and those with one that landed
    pool!.query(
      `select count(distinct t.wallet_id) as wallets, count(distinct t.wallet_id) filter (where t.status in (${list(OK)})) as landed
       from transactions t left join wallets w on w.id = t.wallet_id where ${summaryWhere}`,
      summaryValues
    ),
  ]);
  const byStatus: Record<string, number> = {};
  let amountMismatch = 0;
  let attempts = 0;
  const landedMedian = landed.rows[0]?.median != null ? Math.max(0, Number(landed.rows[0].median)) : null;
  for (const row of summary.rows) {
    byStatus[row.status] = num(row.n);
    amountMismatch += num(row.amount_mismatch);
    attempts += num(row.attempts);
  }
  const succeeded = OK.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0);
  const ended = ENDED.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0);
  const transactions = rows.rows.slice(0, PAGE).map(txRow);
  return {
    window,
    definitions: DEFINITIONS,
    summary: {
      byStatus,
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      succeeded,
      pending: PENDING.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0),
      successRate: ended > 0 ? succeeded / ended : null,
      amountMismatch,
      retries: attempts,
      landedMedianSeconds: landedMedian != null ? Math.round(landedMedian) : null,
      wallets: num(users.rows[0]?.wallets),
      walletsLanded: num(users.rows[0]?.landed),
    },
    transactions,
    next: rows.rows.length > PAGE ? transactions[transactions.length - 1].id : null,
  };
}

export async function transactionDetail(key: string) {
  const ref = txIdOf(key);
  const where = ref != null ? 't.id = $1' : '(t.signature = $1 or t.build_id = $1)';
  const row = (await pool!.query(`select ${TX_SELECT} from transactions t left join wallets w on w.id = t.wallet_id where ${where} limit 1`, [ref ?? key])).rows[0];
  if (!row) return null;
  const [transfers, events] = await Promise.all([
    pool!.query(`select token_mint, amount_raw, decimals, amount_decimal, direction from transaction_transfers where transaction_id = $1 order by direction, token_mint`, [row.id]),
    pool!.query(`select ${EVENT_SELECT} from ${EVENT_JOIN} where e.transaction_id = $1 order by e.id`, [row.id]),
  ]);
  return {
    ...txRow(row),
    buildId: row.build_id as string | null,
    fingerprintSize: Array.isArray(row.fingerprint) ? row.fingerprint.length : 0,
    transfers: transfers.rows.map((t) => ({ mint: t.token_mint as string, raw: String(t.amount_raw), decimals: Number(t.decimals), amount: num(t.amount_decimal), direction: t.direction as string })),
    events: events.rows.map(eventRow),
  };
}

// ---------- Protocols ----------

export async function protocolInsights(filters: Filters) {
  const window = windowOf(filters);
  const split = await splitWindow(window);
  const rw = split.recordsWindow;
  const p = new Params();
  const tw = txWhere({ ...filters, protocol: undefined }, rw, p);
  const txQ = pool!.query(
    `select t.protocol_id, count(distinct t.wallet_id) as tx_wallets, count(*) as built, ${txSums()},
            count(*) filter (where t.status in (${list(ENDED)})) as ended
     from transactions t left join wallets w on w.id = t.wallet_id where ${tw} and t.protocol_id is not null group by 1`,
    p.values
  );
  const pe = new Params();
  const ew = eventWhere({ ...filters, protocol: undefined }, window, pe);
  const evQ = pool!.query(
    `select e.protocol_id, count(*) filter (where e.source <> 'api') as interactions,
            count(*) filter (where e.event_name in ('opportunity_viewed', 'protocol_detail_viewed')) as views
     from activity_events e left join wallets w on w.id = e.wallet_id where ${ew} and e.protocol_id is not null group by 1`,
    pe.values
  );
  // Unique and returning wallets per protocol: active with it in the window, and before the window too
  const pu = new Params();
  const act = activitySqlByProtocol(filters, window.from, window.to, pu);
  const before = pu.add(window.from);
  const net = pu.add(solanaNetwork());
  const uniqueQ = pool!.query(
    `select a.protocol_id, count(distinct a.wallet_id) as wallets,
            count(distinct a.wallet_id) filter (where exists (
              select 1 from transactions t0 where t0.wallet_id = a.wallet_id and t0.protocol_id = a.protocol_id and t0.created_at < ${before} and t0.network = ${net}
              union all
              select 1 from activity_events e0 where e0.wallet_id = a.wallet_id and e0.protocol_id = a.protocol_id and e0.received_at < ${before}
            )) as returning
     from ${act} a join wallets w on w.id = a.wallet_id where ${classOk(filters)} group by 1`,
    pu.values
  );
  const pa = new Params();
  const ta = txWhere({ ...filters, protocol: undefined }, rw, pa);
  const assetsQ = pool!.query(
    `select t.protocol_id, t.token, ${txSums()} from transactions t left join wallets w on w.id = t.wallet_id
     where ${ta} and t.protocol_id is not null group by 1, 2`,
    pa.values
  );
  const [tx, ev, unique, assets, countedAll] = await Promise.all([txQ, evQ, uniqueQ, assetsQ, dailyCounts({ ...filters, protocol: undefined }, split)]);
  const counted = countedAll.filter((row) => row.protocol);

  const ids = new Set<string>(OFFERED);
  for (const row of [...tx.rows, ...ev.rows, ...unique.rows]) if (row.protocol_id) ids.add(row.protocol_id);
  for (const row of counted) ids.add(row.protocol!);
  const get = (rows: Record<string, any>[], id: string) => rows.find((row) => row.protocol_id === id);
  const protocols = [...ids].map((id) => {
    const t = get(tx.rows, id);
    const e = get(ev.rows, id);
    const u = get(unique.rows, id);
    const mine = counted.filter((row) => row.protocol === id);
    const flows = addFlows(flowsOf(t), mine);
    const ended = num(t?.ended) + sumOf(mine, 'ended');
    const tokens = new Map<string, { token: string } & Flows>();
    for (const row of assets.rows.filter((row) => row.protocol_id === id)) tokens.set(row.token, { token: row.token as string, ...flowsOf(row) });
    for (const row of mine) tokens.set(row.token, addFlows(tokens.get(row.token) ?? { token: row.token, ...flowsOf(undefined) }, [row]));
    return {
      protocol: id,
      routes: HERMES_ROUTES.filter((route) => route.protocol === id).map((route) => route.id),
      offered: OFFERED.includes(id),
      wallets: num(u?.wallets),
      returning: num(u?.returning),
      interactions: num(e?.interactions),
      views: num(e?.views),
      built: num(t?.built) + sumOf(mine, 'built'),
      ...flows,
      volumeUsd: flows.depositUsd + flows.withdrawalUsd + flows.rerouteUsd,
      successRate: ended > 0 ? flows.succeeded / ended : null,
      assets: [...tokens.values()],
    };
  });
  protocols.sort((a, b) => b.volumeUsd - a.volumeUsd || b.wallets - a.wallets || b.interactions - a.interactions || a.protocol.localeCompare(b.protocol));

  // One protocol over time, and by route
  let detail = null;
  if (filters.protocol) {
    const pd = new Params();
    const twd = txWhere(filters, rw, pd);
    const d1 = pd.add(window.fromDay);
    const d2 = pd.add(window.toDay);
    const [series, routes] = await Promise.all([
      pool!.query(
        `with days as (select generate_series(${d1}::date, ${d2}::date, interval '1 day')::date as day),
         x as (select (t.created_at at time zone 'UTC')::date as x_day, count(distinct t.wallet_id) as wallets, ${txSums()}
               from transactions t left join wallets w on w.id = t.wallet_id where ${twd} group by 1)
         select days.day, x.* from days left join x on x.x_day = days.day order by days.day`,
        pd.values
      ),
      (() => {
        const pr = new Params();
        const twr = txWhere(filters, rw, pr);
        return pool!.query(
          `select t.route_id, count(*) as built, count(distinct t.wallet_id) as wallets, ${txSums()}, count(*) filter (where t.status in (${list(ENDED)})) as ended
           from transactions t left join wallets w on w.id = t.wallet_id where ${twr} group by 1`,
          pr.values
        );
      })(),
    ]);
    const mine = counted.filter((row) => row.protocol === filters.protocol);
    const routeRows = new Map<string, { route: string; built: number; wallets: number; ended: number } & Flows>();
    for (const row of routes.rows) {
      routeRows.set(row.route_id, { route: row.route_id as string, built: num(row.built), wallets: num(row.wallets), ended: num(row.ended), ...flowsOf(row) });
    }
    for (const row of mine) {
      const entry = routeRows.get(row.route) ?? { route: row.route, built: 0, wallets: 0, ended: 0, ...flowsOf(undefined) };
      const next = addFlows(entry, [row]);
      next.built += row.built;
      next.ended += row.ended;
      routeRows.set(row.route, next);
    }
    detail = {
      protocol: filters.protocol,
      days: series.rows.map((row) => {
        const day = isoDay(new Date(row.day).getTime());
        return { day, wallets: num(row.wallets), ...addFlows(flowsOf(row), mine.filter((entry) => entry.day === day)) };
      }),
      routes: [...routeRows.values()].map(({ ended, ...row }) => ({ ...row, successRate: ended > 0 ? row.succeeded / ended : null })),
    };
  }
  return { window, definitions: DEFINITIONS, history: historyOf(split), protocols, detail };
}

function activitySqlByProtocol(filters: Filters, from: string, to: string, p: Params): string {
  const a = p.add(from);
  const b = p.add(to);
  const tokenE = filters.token ? ` and e.token = ${p.add(filters.token)}` : '';
  const tokenT = filters.token ? ` and t.token = ${p.add(filters.token)}` : '';
  return `(
    select e.wallet_id, e.protocol_id from activity_events e where e.wallet_id is not null and e.protocol_id is not null and e.received_at >= ${a} and e.received_at < ${b}${tokenE}
    union all
    select t.wallet_id, t.protocol_id from transactions t where t.wallet_id is not null and t.protocol_id is not null and t.created_at >= ${a} and t.created_at < ${b}${tokenT}
  )`;
}

// ---------- Pipeline health ----------

export async function pipelineHealth(days: number) {
  const since = isoDay(startOfDay(Date.now()) - (days - 1) * DAY_MS);
  const [counts, queue, events, unlinked] = await Promise.all([
    pool!.query(`select day, metric, detail, count from analytics_health where day >= $1 order by day, metric, detail`, [since]),
    pool!.query(
      `select count(*) filter (where status = 'initiated') as initiated,
              count(*) filter (where status = 'signature_received') as awaiting,
              count(*) filter (where status = 'verification_error') as errors,
              min(updated_at) filter (where status in ('signature_received', 'verification_error')) as oldest_pending,
              max(verified_at) filter (where status in ('confirmed', 'finalized', 'failed')) as last_verified,
              max(verified_at) filter (where status = 'finalized') as last_finalized,
              count(*) filter (where verify_attempts > 0) as retried,
              coalesce(sum(verify_attempts), 0) as attempts,
              count(*) filter (where status = 'confirmed' and verified_at < now() - interval '10 minutes') as unfinalized,
              max(created_at) as last_recorded
       from transactions`
    ),
    pool!.query(
      `select max(received_at) filter (where source <> 'api') as last_client,
              max(received_at) filter (where source = 'api') as last_server,
              count(*) filter (where received_at > now() - interval '1 hour' and source <> 'api') as client_hour,
              count(*) filter (where received_at > now() - interval '1 hour' and source = 'api') as server_hour
       from activity_events where received_at > now() - interval '30 days'`
    ),
    // A transaction whose stages were never written as events: the server's own events failed to write
    pool!.query(
      `select count(*) as n from transactions t
       where t.created_at > now() - interval '30 days' and t.created_at < now() - interval '1 minute' and t.kind <> 'step'
         and not exists (select 1 from activity_events e where e.transaction_id = t.id and e.source = 'api')`
    ),
  ]);
  const q = queue.rows[0] ?? {};
  const e = events.rows[0] ?? {};
  return {
    days,
    provider: verificationProvider(),
    buffer: eventBufferSize(),
    counts: counts.rows.map((row) => ({ day: isoDay(new Date(row.day).getTime()), metric: row.metric as string, detail: row.detail as string, count: num(row.count) })),
    queue: {
      initiated: num(q.initiated),
      awaiting: num(q.awaiting),
      errors: num(q.errors),
      oldestPending: iso(q.oldest_pending),
      lastVerified: iso(q.last_verified),
      lastFinalized: iso(q.last_finalized),
      retried: num(q.retried),
      attempts: num(q.attempts),
      unfinalized: num(q.unfinalized),
      lastRecorded: iso(q.last_recorded),
    },
    events: {
      lastClient: iso(e.last_client),
      lastServer: iso(e.last_server),
      clientHour: num(e.client_hour),
      serverHour: num(e.server_hour),
    },
    unlinked: num(unlinked.rows[0]?.n),
  };
}

// ---------- Downloads ----------
// The admin's lists as tables for Excel or CSV (report-table.ts): everything the filters match, not one page

export const EXPORT_CAP = 100_000;
const routeName = (id: string | null) => {
  if (!id) return '';
  const route = getRoute(id);
  return route ? `${route.name} ${route.token}` : id;
};
const KIND_NAMES: Record<string, string> = {
  deposit: 'Deposit',
  split: 'Split part',
  withdraw: 'Withdrawal',
  move: 'Reroute',
  'move-out': 'Reroute, first step',
  gift: 'Claim link made',
  claim: 'Claim link claimed',
  step: 'Step of a flow',
};
const STATUS_NAMES: Record<string, string> = {
  initiated: 'Built',
  signature_received: 'Signed',
  verification_error: 'Retrying the check',
  confirmed: 'Confirmed',
  finalized: 'Finalized',
  failed: 'Failed',
  expired: 'Never landed',
  abandoned: 'Never signed',
  mismatch: 'Not this build',
};

export async function transactionsTable(query: z.infer<typeof transactionsSchema>): Promise<Table> {
  const { p, where } = transactionFilter(query);
  const rows = (
    await pool!.query(
      `select ${TX_SELECT} from transactions t left join wallets w on w.id = t.wallet_id where ${where.join(' and ')} order by t.id desc limit ${EXPORT_CAP}`,
      p.values
    )
  ).rows.map(txRow);
  return {
    name: 'Transactions',
    columns: [
      { key: 'ref', label: 'Transaction ID', kind: 'text' },
      { key: 'createdAt', label: 'Built (UTC)', kind: 'datetime' },
      { key: 'blockTime', label: 'Landed (UTC)', kind: 'datetime' },
      { key: 'kind', label: 'Type', kind: 'text' },
      { key: 'route', label: 'Route', kind: 'text' },
      { key: 'fromRoute', label: 'From route', kind: 'text' },
      { key: 'token', label: 'Token', kind: 'text' },
      { key: 'requested', label: 'Asked', kind: 'amount' },
      { key: 'usd', label: 'Asked (USD)', kind: 'usd' },
      { key: 'verifiedAmount', label: 'Verified', kind: 'amount' },
      { key: 'verifiedUsd', label: 'Verified (USD)', kind: 'usd' },
      { key: 'status', label: 'Status', kind: 'text' },
      { key: 'wallet', label: 'Wallet', kind: 'text' },
      { key: 'walletClass', label: 'Wallet class', kind: 'text' },
      { key: 'signature', label: 'Signature', kind: 'tx' },
      { key: 'sentVia', label: 'Sent by', kind: 'text' },
      { key: 'source', label: 'From', kind: 'text' },
      { key: 'fee', label: 'Fee (SOL)', kind: 'amount' },
      { key: 'landedSeconds', label: 'Seconds to land', kind: 'int' },
      { key: 'failure', label: 'Failure', kind: 'text' },
    ],
    rows: rows.map((tx) => ({
      ...tx,
      kind: KIND_NAMES[tx.kind] ?? tx.kind,
      route: routeName(tx.route),
      fromRoute: routeName(tx.fromRoute),
      status: STATUS_NAMES[tx.status] ?? tx.status,
      source: tx.source === 'android' ? 'Android app' : tx.source === 'web' ? 'Website' : null,
      fee: tx.feeLamports != null ? tx.feeLamports / 1e9 : null,
    })),
  };
}

export async function walletsTable(query: z.infer<typeof walletsSchema>): Promise<Table> {
  const { wallets } = await walletDirectory(query, EXPORT_CAP);
  return {
    name: 'Wallets',
    columns: [
      { key: 'address', label: 'Wallet', kind: 'text' },
      { key: 'class', label: 'Class', kind: 'text' },
      { key: 'firstSeen', label: 'First seen (UTC)', kind: 'datetime' },
      { key: 'lastActive', label: 'Last active (UTC)', kind: 'datetime' },
      { key: 'walletApp', label: 'Wallet app', kind: 'text' },
      { key: 'interactions', label: 'Interactions', kind: 'int' },
      { key: 'transactions', label: 'Transactions', kind: 'int' },
      { key: 'protocols', label: 'Protocols', kind: 'int' },
      { key: 'deposits', label: 'Deposits', kind: 'int' },
      { key: 'depositUsd', label: 'Deposited (USD)', kind: 'usd' },
      { key: 'withdrawals', label: 'Withdrawals', kind: 'int' },
      { key: 'withdrawalUsd', label: 'Withdrawn (USD)', kind: 'usd' },
      { key: 'reroutes', label: 'Reroutes', kind: 'int' },
      { key: 'rerouteUsd', label: 'Rerouted (USD)', kind: 'usd' },
      { key: 'volumeUsd', label: 'Volume (USD)', kind: 'usd' },
    ],
    rows: wallets,
  };
}

export async function activityTable(query: z.infer<typeof activitySchema>): Promise<Table> {
  const window = windowOf(query, 7);
  const p = new Params();
  const where = [eventWhere(query, window, p)];
  if (query.wallet) where.push(`w.address = ${p.add(query.wallet)}`);
  if (query.name) where.push(`e.event_name = ${p.add(query.name)}`);
  if (query.category) where.push(`e.event_name = any(${p.add(EVENT_NAMES.filter((name) => categoryOf(name) === query.category))})`);
  if (query.outcome) where.push(`e.event_name = any(${p.add(TX_FAMILIES.map((family) => `${family}_${query.outcome}`))})`);
  if (query.source === 'app') where.push(`e.source <> 'api'`);
  if (query.source === 'api') where.push(`e.source = 'api'`);
  const rows = (await pool!.query(`select ${EVENT_SELECT} from ${EVENT_JOIN} where ${where.join(' and ')} order by e.id desc limit ${EXPORT_CAP}`, p.values)).rows.map(eventRow);
  return {
    name: 'Activity',
    columns: [
      { key: 'at', label: 'Time (UTC)', kind: 'datetime' },
      { key: 'name', label: 'Event', kind: 'text' },
      { key: 'category', label: 'Category', kind: 'text' },
      { key: 'source', label: 'From', kind: 'text' },
      { key: 'wallet', label: 'Wallet', kind: 'text' },
      { key: 'walletClass', label: 'Wallet class', kind: 'text' },
      { key: 'visit', label: 'Visit', kind: 'text' },
      { key: 'route', label: 'Route', kind: 'text' },
      { key: 'token', label: 'Token', kind: 'text' },
      { key: 'amount', label: 'Amount', kind: 'amount' },
      { key: 'transaction', label: 'Transaction ID', kind: 'text' },
      { key: 'details', label: 'Details', kind: 'text' },
    ],
    rows: rows.map((e) => ({
      ...e,
      source: e.source === 'api' ? 'API' : e.source,
      route: routeName(e.route),
      transaction: e.transaction ? txRef(e.transaction.id) : '',
      details: Object.keys(e.properties).length ? JSON.stringify(e.properties) : '',
    })),
  };
}

export async function daysTable(filters: Filters): Promise<Table> {
  const summary = await insightsSummary(filters);
  return {
    name: 'Daily',
    columns: [
      { key: 'day', label: 'Date', kind: 'date' },
      { key: 'active', label: 'Active wallets', kind: 'int' },
      { key: 'new', label: 'New wallets', kind: 'int' },
      { key: 'returning', label: 'Returning wallets', kind: 'int' },
      { key: 'deposits', label: 'Deposits', kind: 'int' },
      { key: 'depositUsd', label: 'Deposited (USD)', kind: 'usd' },
      { key: 'withdrawals', label: 'Withdrawals', kind: 'int' },
      { key: 'withdrawalUsd', label: 'Withdrawn (USD)', kind: 'usd' },
      { key: 'reroutes', label: 'Reroutes', kind: 'int' },
      { key: 'rerouteUsd', label: 'Rerouted (USD)', kind: 'usd' },
      { key: 'volumeUsd', label: 'Volume (USD)', kind: 'usd' },
      { key: 'netUsd', label: 'Net (USD)', kind: 'usd' },
      { key: 'succeeded', label: 'Landed', kind: 'int' },
      { key: 'failed', label: 'Failed or never landed', kind: 'int' },
    ],
    rows: summary.days.map((d) => ({ ...d, volumeUsd: d.depositUsd + d.withdrawalUsd + d.rerouteUsd, netUsd: d.depositUsd - d.withdrawalUsd })),
    total: {
      day: 'Total',
      deposits: summary.flows.deposits,
      depositUsd: summary.flows.depositUsd,
      withdrawals: summary.flows.withdrawals,
      withdrawalUsd: summary.flows.withdrawalUsd,
      reroutes: summary.flows.reroutes,
      rerouteUsd: summary.flows.rerouteUsd,
      volumeUsd: summary.flows.volumeUsd,
      netUsd: summary.flows.netUsd,
      succeeded: summary.flows.succeeded,
      failed: summary.flows.failed,
    },
  };
}

export async function protocolsTable(filters: Filters): Promise<Table> {
  const { protocols } = await protocolInsights({ ...filters, protocol: undefined });
  return {
    name: 'Protocols',
    columns: [
      { key: 'protocol', label: 'Protocol', kind: 'text' },
      { key: 'wallets', label: 'Wallets', kind: 'int' },
      { key: 'returning', label: 'Returning', kind: 'int' },
      { key: 'interactions', label: 'Interactions', kind: 'int' },
      { key: 'views', label: 'Views', kind: 'int' },
      { key: 'built', label: 'Built', kind: 'int' },
      { key: 'deposits', label: 'Deposits', kind: 'int' },
      { key: 'depositUsd', label: 'Deposited (USD)', kind: 'usd' },
      { key: 'withdrawals', label: 'Withdrawals', kind: 'int' },
      { key: 'withdrawalUsd', label: 'Withdrawn (USD)', kind: 'usd' },
      { key: 'reroutes', label: 'Reroutes', kind: 'int' },
      { key: 'rerouteUsd', label: 'Rerouted (USD)', kind: 'usd' },
      { key: 'volumeUsd', label: 'Volume (USD)', kind: 'usd' },
      { key: 'succeeded', label: 'Landed', kind: 'int' },
      { key: 'failed', label: 'Failed or never landed', kind: 'int' },
    ],
    rows: protocols.map((row) => ({ ...row, protocol: protocolName(row.protocol) })),
  };
}
