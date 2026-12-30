import { createHash } from 'crypto';
import { pool } from './db';
import { ROUTES, HERMES_ROUTES, getRoute, TOKENS, InputToken } from '../registry/routes';
import { solanaNetwork } from '../config/runtime';
import type { Column, Table } from './report-table';

/**
 * PARTNER REPORTING
 * What a protocol Hermes routes to reads about the activity Hermes sent into it (the private notes). One module, so
 * the partner API (api/partner.ts) and the admin's view of a partner (admin/router.ts) count the same way.
 *
 * Every number comes from reporting legs (services/legs.ts): one leg per protocol a transaction touched. A leg shows
 * once its transaction has a signature, and never when its transaction was mismatched or never signed, or when the
 * chain didn't show it reaching the protocol (unresolved). Verified volume counts legs that landed on chain and
 * reached the protocol, through its own program or on the market, shown apart (decision D2).
 *
 * Scope comes from the server (the partner's key, or the admin's pick), never from the request.
 */

export interface Scope {
  protocols: string[]; // protocol ids, never empty
  include: 'users' | 'all'; // wallets marked internal or test: left out for partners
  walletLevel: boolean; // wallet addresses and signatures in the answer (decision D1)
  audience: 'admin' | 'partner';
  /** Read as a partner reads it, with an admin's exact counts: the admin's exports, made to hand to a partner */
  asPartner?: boolean;
}

/**
 * As a partner sees it (owner's call, 15 Dec 2026: "the only reroute they need to see is rerouting from other
 * protocols into them"): a Reroute into the partner's protocol is a Reroute in, and one out of it reads as the
 * withdrawal it starts with. Every leg still counts, so out and net stay whole.
 */
export const partnerView = (scope: Scope) => scope.audience === 'partner' || !!scope.asPartner;

export interface ReportWindow {
  from: string; // ISO, inclusive
  to: string; // ISO, exclusive
  tz: string; // IANA name; days are counted in it
}

export const DEFINITIONS_VERSION = '2026-12-15';
export const DEFINITIONS = {
  version: DEFINITIONS_VERSION,
  scope: 'Only transactions Hermes built into or out of your protocols, and in-app activity on your routes. Nothing from other protocols.',
  leg: 'Each transaction counts once per protocol it touched: in (a deposit, or a Reroute into your protocol from another) or out (a withdrawal: money taken out of your protocol). A Reroute between two of your routes is two legs, a withdrawal and a Reroute in.',
  method:
    'How a leg reached your protocol, read from the transaction on chain. protocol_program: your program ran with your pool, reserve, vault, bank or token in the instruction. market_purchase (in) or market_sale (out): your token reached or left the wallet through a swap and your program did not run. A swap that went partly through your program counts as protocol_program. Both are counted, and shown apart.',
  states:
    'submitted: signed and sent, not yet read on chain. confirmed: landed and succeeded. finalized: confirmed and final. failed: landed with an error. expired: never landed.',
  attribution:
    'verified: the chain shows the leg reaching or leaving your protocol. pending: not read yet. rejected: the transaction failed or expired. Legs the chain could not tie to your protocol are never shown to you.',
  volume:
    'Verified volume: legs confirmed or finalized with attribution verified. Amounts are in the route’s token (SOL or USDC). amount_source chain: what the chain shows leaving the wallet on a deposit or reaching it on a withdrawal. asked: the amount Hermes built, used when the route’s token itself did not move (a Reroute between staking tokens). USD is that amount at Jupiter’s price when Hermes built it.',
  receipt: 'Receipt: your token that reached or left the wallet (JitoSOL, jlUSDC), from the chain. Empty for positions with no token in the wallet.',
  wallets: 'Wallets: distinct wallets with a verified leg in the period. Returning: of those, the ones with a verified leg before the period.',
  interactions:
    'Interactions: in-app events on your routes, sent only by visitors who allowed analytics: a route opened, its details or Why opened, a deposit review opened or left unsigned, alerts turned on.',
  funnel: 'Funnel: distinct wallets, each step at or after the one before, in the period: opened a route, opened a deposit review, signed, deposit verified.',
  privacy:
    'A count of distinct wallets from 1 to 4 in any slice finer than the whole period (a day, an asset, a route) shows as "fewer than 5". Transaction counts are exact, since they are on chain.',
  walletLevel: 'Wallet addresses and transaction signatures appear only when Hermes has turned on wallet-level detail for your key’s partner.',
  timezone: 'Times are ISO 8601 in UTC. Days are counted in the timezone you ask for (tz), UTC by default. from is inclusive, to exclusive.',
  coverage: 'Records begin 14 Dec 2026. In-app events come only from visitors who allowed analytics; transactions cover every wallet.',
} as const;

export const MASK = 'fewer than 5';
export type Masked = number | typeof MASK;
const mask = (n: number): Masked => (n > 0 && n < 5 ? MASK : n);

// Shown to partners: signed and past. Never initiated (unsigned), abandoned or mismatch.
const SHOWN = ['signature_received', 'verification_error', 'confirmed', 'finalized', 'failed', 'expired'];
const VERIFIED = `t.status in ('confirmed', 'finalized') and l.attribution_status = 'verified'`;
const PARTNER_STATE = `case when t.status in ('signature_received', 'verification_error') then 'submitted' else t.status end`;
const TYPE = `case when t.kind in ('deposit', 'split') then 'deposit' when t.kind = 'withdraw' then 'withdrawal' else 'reroute' end`;
// As a partner sees it: a Reroute's out leg is a withdrawal, and a reroute is always one coming in
const PARTNER_TYPE = `case when t.kind in ('deposit', 'split') then 'deposit' when t.kind = 'withdraw' or l.leg = 'out' then 'withdrawal' else 'reroute' end`;
const typeOf = (scope: Scope) => (partnerView(scope) ? PARTNER_TYPE : TYPE);

const NAMES: Record<string, string> = {
  blazestake: 'BlazeStake',
  sanctum: 'Sanctum',
  jito: 'Jito',
  jupiter: 'Jupiter',
  marinade: 'Marinade',
  helius: 'Helius',
  drift: 'Drift',
  jpool: 'JPool',
  bybit: 'Bybit',
  binance: 'Binance',
  project0: 'Project 0',
  'jupiter-lend': 'Jupiter Lend',
  kamino: 'Kamino',
  lulo: 'Lulo',
  nysa: 'Nysa',
};
export const REGISTRY_PROTOCOLS = [...new Set(ROUTES.map((route) => route.protocol))];
/** The protocols Hermes offers today: the admin's partner picker lists these */
export const OFFERED_PROTOCOLS = [...new Set(HERMES_ROUTES.map((route) => route.protocol))];
export const protocolName = (id: string): string => NAMES[id] ?? id;
export const protocolInfo = (id: string) => ({ id, name: protocolName(id), routed: REGISTRY_PROTOCOLS.includes(id) });

const SYMBOLS: Record<string, string> = Object.fromEntries(Object.values(TOKENS).map((t) => [t.mint, t.symbol]));
for (const route of ROUTES) if (route.receipt) SYMBOLS[route.receipt.mint] = route.receipt.symbol;
export const symbolOf = (mint: string | null): string | null => (mint ? SYMBOLS[mint] ?? null : null);

const num = (value: unknown): number => (value == null ? 0 : Number(value));
const numOrNull = (value: unknown): number | null => (value == null ? null : Number(value));
const iso = (value: unknown): string | null => (value instanceof Date ? value.toISOString() : value == null ? null : String(value));

class Params {
  values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

// ---------- Windows and timezones ----------

const DAY_MS = 86_400_000;

export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function offsetMs(at: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - at;
}

/** Midnight of a calendar day in a timezone, as a UTC instant */
export function zonedMidnight(day: string, tz: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`);
  const first = utc - offsetMs(utc, tz);
  return utc - offsetMs(first, tz);
}

/** The day a UTC instant falls on in a timezone */
export function zonedDay(at: number, tz: string): string {
  return new Date(at + offsetMs(at, tz)).toISOString().slice(0, 10);
}

export class ReportError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

/**
 * The period asked for: from and to as days (YYYY-MM-DD, midnight in tz) or ISO times, to exclusive. Defaults to the
 * last 30 days through today. At most 366 days.
 */
export function reportWindow(query: { from?: unknown; to?: unknown; tz?: unknown }): ReportWindow {
  const tz = typeof query.tz === 'string' && query.tz ? query.tz : 'UTC';
  if (tz.length > 64 || !validTimezone(tz)) throw new ReportError(400, 'bad_request', 'tz is not an IANA timezone, such as UTC or Africa/Lagos');
  const point = (value: unknown, name: string): number | null => {
    if (value == null || value === '') return null;
    if (typeof value !== 'string' || value.length > 40) throw new ReportError(400, 'bad_request', `${name} is a date (YYYY-MM-DD) or an ISO time`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return zonedMidnight(value, tz);
    const at = Date.parse(value);
    if (!/^\d{4}-\d{2}-\d{2}T/.test(value) || Number.isNaN(at)) throw new ReportError(400, 'bad_request', `${name} is a date (YYYY-MM-DD) or an ISO time`);
    return at;
  };
  const tomorrow = new Date(Date.parse(`${zonedDay(Date.now(), tz)}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  const to = point(query.to, 'to') ?? zonedMidnight(tomorrow, tz);
  const from = point(query.from, 'from') ?? to - 30 * DAY_MS;
  if (!(to > from)) throw new ReportError(400, 'bad_request', 'to must be after from');
  if (to - from > 366 * DAY_MS + 2 * 3_600_000) throw new ReportError(400, 'bad_request', 'A period is at most 366 days');
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), tz };
}

// Every day in the window, in its timezone
function daysOf(window: ReportWindow): string[] {
  const days: string[] = [];
  let at = Date.parse(window.from);
  const end = Date.parse(window.to);
  let day = zonedDay(at, window.tz);
  while (at < end) {
    days.push(day);
    const next = new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
    at = zonedMidnight(next, window.tz);
    day = next;
  }
  return days;
}

// ---------- Scope ----------

/** Legs this scope may see in the window, as a where clause on transaction_legs l, transactions t and wallets w */
function legWhere(scope: Scope, window: ReportWindow, p: Params, opts: { before?: boolean } = {}): string {
  const parts = [`l.protocol_id = any(${p.add(scope.protocols)})`, `t.network = ${p.add(solanaNetwork())}`];
  if (opts.before) parts.push(`t.created_at < ${p.add(window.from)}`);
  else parts.push(`t.created_at >= ${p.add(window.from)}`, `t.created_at < ${p.add(window.to)}`);
  parts.push(`t.signature is not null`, `t.status = any(${p.add(SHOWN)})`, `l.attribution_status <> 'unresolved'`);
  if (scope.include !== 'all' || scope.audience === 'partner') parts.push(`(t.wallet_id is null or w.class = 'user')`);
  return parts.join(' and ');
}

const LEG_FROM = `transaction_legs l join transactions t on t.id = l.transaction_id left join wallets w on w.id = t.wallet_id`;

function eventWhere(scope: Scope, window: ReportWindow, p: Params): string {
  const parts = [
    `e.protocol_id = any(${p.add(scope.protocols)})`,
    `e.received_at >= ${p.add(window.from)}`,
    `e.received_at < ${p.add(window.to)}`,
    `e.event_name = any(${p.add(INTERACTIONS)})`,
  ];
  if (scope.include !== 'all' || scope.audience === 'partner') parts.push(`(e.wallet_id is null or w.class = 'user')`);
  return parts.join(' and ');
}
const INTERACTIONS = ['opportunity_viewed', 'protocol_detail_viewed', 'quote_requested', 'quote_rejected', 'alerts_enabled'];

// ---------- Freshness ----------

async function freshness(scope: Scope, window: ReportWindow) {
  const p = new Params();
  const where = legWhere(scope, window, p);
  const pu = new Params();
  const unresolvedWhere = [
    `l.protocol_id = any(${pu.add(scope.protocols)})`,
    `t.network = ${pu.add(solanaNetwork())}`,
    `t.created_at >= ${pu.add(window.from)}`,
    `t.created_at < ${pu.add(window.to)}`,
    `l.attribution_status = 'unresolved'`,
  ].join(' and ');
  const [last, pending, unresolved] = await Promise.all([
    pool!.query(`select max(verified_at) as at from transactions where network = $1`, [solanaNetwork()]),
    pool!.query(`select count(*) as n from ${LEG_FROM} where ${where} and (t.status in ('signature_received', 'verification_error') or l.attribution_status = 'pending')`, p.values),
    pool!.query(`select count(*) as n from transaction_legs l join transactions t on t.id = l.transaction_id where ${unresolvedWhere}`, pu.values),
  ]);
  return { recordsThrough: iso(last.rows[0]?.at), pending: num(pending.rows[0]?.n), unresolved: num(unresolved.rows[0]?.n) };
}

export async function meta(scope: Scope, window: ReportWindow) {
  return {
    protocols: scope.protocols.map(protocolInfo),
    window,
    generatedAt: new Date().toISOString(),
    freshness: await freshness(scope, window),
    definitions: DEFINITIONS,
  };
}

// ---------- Sums ----------

const sums = `
  count(*) filter (where ${VERIFIED} and l.leg = 'in' and t.kind in ('deposit', 'split')) as deposits,
  count(*) filter (where ${VERIFIED} and l.leg = 'out' and t.kind = 'withdraw') as withdrawals,
  count(*) filter (where ${VERIFIED} and l.leg = 'in' and t.kind = 'move') as reroutes_in,
  count(*) filter (where ${VERIFIED} and l.leg = 'out' and t.kind in ('move', 'move-out')) as reroutes_out,
  coalesce(sum(l.usd_value) filter (where ${VERIFIED} and l.leg = 'in'), 0) as in_usd,
  coalesce(sum(l.usd_value) filter (where ${VERIFIED} and l.leg = 'in' and t.kind in ('deposit', 'split')), 0) as deposit_usd,
  coalesce(sum(l.usd_value) filter (where ${VERIFIED} and l.leg = 'in' and t.kind = 'move'), 0) as reroute_in_usd,
  coalesce(sum(l.usd_value) filter (where ${VERIFIED} and l.leg = 'in' and l.method = 'protocol_program'), 0) as in_usd_program,
  coalesce(sum(l.usd_value) filter (where ${VERIFIED} and l.leg = 'in' and l.method = 'market_purchase'), 0) as in_usd_market,
  coalesce(sum(l.usd_value) filter (where ${VERIFIED} and l.leg = 'out'), 0) as out_usd,
  coalesce(sum(l.usd_value) filter (where ${VERIFIED} and l.leg = 'out' and l.method = 'protocol_program'), 0) as out_usd_program,
  coalesce(sum(l.usd_value) filter (where ${VERIFIED} and l.leg = 'out' and l.method = 'market_sale'), 0) as out_usd_market,
  count(*) filter (where ${VERIFIED} and l.leg = 'in' and l.method = 'protocol_program') as in_program,
  count(*) filter (where ${VERIFIED} and l.leg = 'in' and l.method = 'market_purchase') as in_market,
  count(*) filter (where ${VERIFIED} and l.leg = 'out' and l.method = 'protocol_program') as out_program,
  count(*) filter (where ${VERIFIED} and l.leg = 'out' and l.method = 'market_sale') as out_market,
  count(distinct t.wallet_id) filter (where ${VERIFIED}) as wallets,
  count(distinct t.id) filter (where t.status in ('confirmed', 'finalized')) as succeeded,
  count(distinct t.id) filter (where t.status in ('failed', 'expired')) as failed,
  count(distinct t.id) filter (where t.status in ('signature_received', 'verification_error')) as submitted`;

const usd = (value: unknown) => Math.round(num(value) * 100) / 100;

function flowsOf(row: Record<string, unknown> | undefined, asPartner = false) {
  const reroutesOut = num(row?.reroutes_out);
  return {
    deposits: num(row?.deposits),
    // As a partner sees it, a Reroute out is the withdrawal it starts with
    withdrawals: num(row?.withdrawals) + (asPartner ? reroutesOut : 0),
    reroutesIn: num(row?.reroutes_in),
    ...(asPartner ? {} : { reroutesOut }),
    inflow: {
      usd: usd(row?.in_usd),
      protocolProgram: { legs: num(row?.in_program), usd: usd(row?.in_usd_program) },
      marketPurchase: { legs: num(row?.in_market), usd: usd(row?.in_usd_market) },
    },
    outflow: {
      usd: usd(row?.out_usd),
      protocolProgram: { legs: num(row?.out_program), usd: usd(row?.out_usd_program) },
      marketSale: { legs: num(row?.out_market), usd: usd(row?.out_usd_market) },
    },
    netUsd: usd(num(row?.in_usd) - num(row?.out_usd)),
  };
}

// ---------- Endpoints ----------

export async function overview(scope: Scope, window: ReportWindow) {
  const p = new Params();
  const where = legWhere(scope, window, p);
  // One set of parameters for both clauses, so each is numbered once
  const pr = new Params();
  const whereBefore = legWhere(scope, window, pr, { before: true });
  const whereWithin = legWhere(scope, window, pr);
  const pe = new Params();
  const ew = eventWhere(scope, window, pe);
  const [totals, returning, events] = await Promise.all([
    pool!.query(`select ${sums} from ${LEG_FROM} where ${where}`, p.values),
    pool!.query(
      `with earlier as (select distinct t.wallet_id from ${LEG_FROM} where ${whereBefore} and ${VERIFIED})
       select count(distinct t.wallet_id) as n from ${LEG_FROM}
       where ${whereWithin} and ${VERIFIED} and t.wallet_id in (select wallet_id from earlier)`,
      pr.values
    ),
    pool!.query(`select e.event_name, count(*) as n from activity_events e left join wallets w on w.id = e.wallet_id where ${ew} group by 1`, pe.values),
  ]);
  const row = totals.rows[0];
  const ev: Record<string, number> = Object.fromEntries(events.rows.map((r) => [r.event_name, num(r.n)]));
  const ended = num(row?.succeeded) + num(row?.failed);
  return {
    wallets: num(row?.wallets),
    returningWallets: num(returning.rows[0]?.n),
    interactions: Object.values(ev).reduce((a, b) => a + b, 0),
    routeOpens: ev.opportunity_viewed ?? 0,
    detailViews: ev.protocol_detail_viewed ?? 0,
    quotesOpened: ev.quote_requested ?? 0,
    quotesLeftUnsigned: ev.quote_rejected ?? 0,
    alertsOn: ev.alerts_enabled ?? 0,
    ...flowsOf(row, partnerView(scope)),
    transactions: { submitted: num(row?.submitted), succeeded: num(row?.succeeded), failed: num(row?.failed) },
    successRate: ended > 0 ? num(row?.succeeded) / ended : null,
  };
}

export async function activity(scope: Scope, window: ReportWindow) {
  const p = new Params();
  const where = legWhere(scope, window, p);
  const tzParam = p.add(window.tz);
  const pe = new Params();
  const ew = eventWhere(scope, window, pe);
  const etz = pe.add(window.tz);
  const [legDays, eventDays, funnel] = await Promise.all([
    pool!.query(
      `select to_char(t.created_at at time zone ${tzParam}, 'YYYY-MM-DD') as day, count(distinct t.wallet_id) as wallets,
         count(*) filter (where ${VERIFIED} and l.leg = 'in' and t.kind in ('deposit', 'split')) as deposits,
         count(*) filter (where ${VERIFIED} and l.leg = 'out' and ${partnerView(scope) ? `t.kind in ('withdraw', 'move', 'move-out')` : `t.kind = 'withdraw'`}) as withdrawals,
         count(*) filter (where ${VERIFIED} and ${partnerView(scope) ? `l.leg = 'in' and t.kind = 'move'` : `t.kind in ('move', 'move-out')`}) as reroutes
       from ${LEG_FROM} where ${where} group by 1`,
      p.values
    ),
    pool!.query(
      `select to_char(e.received_at at time zone ${etz}, 'YYYY-MM-DD') as day, count(*) as interactions,
         count(*) filter (where e.event_name = 'opportunity_viewed') as opens, count(distinct e.wallet_id) as wallets
       from activity_events e left join wallets w on w.id = e.wallet_id where ${ew} group by 1`,
      pe.values
    ),
    funnelOf(scope, window),
  ]);
  const byDay = new Map<string, Record<string, number>>();
  for (const day of daysOf(window)) byDay.set(day, { wallets: 0, eventWallets: 0, interactions: 0, routeOpens: 0, deposits: 0, withdrawals: 0, reroutes: 0 });
  for (const row of legDays.rows) {
    const entry = byDay.get(row.day);
    if (!entry) continue;
    Object.assign(entry, { wallets: num(row.wallets), deposits: num(row.deposits), withdrawals: num(row.withdrawals), reroutes: num(row.reroutes) });
  }
  for (const row of eventDays.rows) {
    const entry = byDay.get(row.day);
    if (!entry) continue;
    Object.assign(entry, { interactions: num(row.interactions), routeOpens: num(row.opens), eventWallets: num(row.wallets) });
  }
  return {
    days: [...byDay.entries()].map(([day, v]) => ({
      day,
      transactingWallets: mask(v.wallets),
      interactingWallets: mask(v.eventWallets),
      interactions: v.interactions,
      routeOpens: v.routeOpens,
      deposits: v.deposits,
      withdrawals: v.withdrawals,
      reroutes: v.reroutes,
    })),
    funnel,
  };
}

// Distinct wallets, each step at or after the one before. Whole period, so not masked.
async function funnelOf(scope: Scope, window: ReportWindow) {
  const p = new Params();
  const protocols = p.add(scope.protocols);
  const from = p.add(window.from);
  const to = p.add(window.to);
  const shown = p.add(SHOWN);
  const network = p.add(solanaNetwork());
  const cls = scope.include !== 'all' || scope.audience === 'partner' ? `w.class = 'user'` : 'true';
  const sql = `
    with s0 as (select e.wallet_id, min(e.received_at) as at from activity_events e join wallets w on w.id = e.wallet_id
      where e.protocol_id = any(${protocols}) and e.event_name in ('opportunity_viewed', 'protocol_detail_viewed')
        and e.received_at >= ${from} and e.received_at < ${to} and ${cls} group by 1),
    s1 as (select s.wallet_id, min(e.received_at) as at from s0 s join activity_events e on e.wallet_id = s.wallet_id
      and e.protocol_id = any(${protocols}) and e.event_name = 'quote_requested' and e.received_at >= s.at and e.received_at < ${to} group by 1),
    s2 as (select s.wallet_id, min(t.created_at) as at from s1 s join transactions t on t.wallet_id = s.wallet_id
      join transaction_legs l on l.transaction_id = t.id and l.leg = 'in' and l.protocol_id = any(${protocols})
      where t.network = ${network} and t.signature is not null and t.status = any(${shown}) and l.attribution_status <> 'unresolved'
        and t.created_at >= s.at - interval '1 minute' and t.created_at < ${to} group by 1),
    s3 as (select s.wallet_id from s2 s join transactions t on t.wallet_id = s.wallet_id
      join transaction_legs l on l.transaction_id = t.id and l.leg = 'in' and l.protocol_id = any(${protocols})
      where t.network = ${network} and ${VERIFIED} and t.created_at >= s.at and t.created_at < ${to} group by 1)
    select (select count(*) from s0) as s0, (select count(*) from s1) as s1, (select count(*) from s2) as s2, (select count(*) from s3) as s3`;
  const row = (await pool!.query(sql, p.values)).rows[0];
  return [
    { key: 'opened', label: 'Opened one of your routes', wallets: num(row?.s0) },
    { key: 'review', label: 'Opened a deposit review', wallets: num(row?.s1) },
    { key: 'signed', label: 'Signed a deposit', wallets: num(row?.s2) },
    { key: 'verified', label: 'Deposit verified on chain', wallets: num(row?.s3) },
  ];
}

// ---------- Report tables: what a person downloads ----------

/** The first and last day a window covers, in its timezone */
export function windowDays(window: ReportWindow): { first: string; last: string } {
  const days = daysOf(window);
  return { first: days[0] ?? window.from.slice(0, 10), last: days[days.length - 1] ?? window.from.slice(0, 10) };
}

/**
 * The daily report: a row per day (and protocol, when there are several) with what came in, what left and what it
 * was worth. Deposits and Reroutes in apart; withdrawals as a partner sees them, with a Reroute out among them.
 * Rows start on each protocol's first day with any activity in the window: days before carry nothing. The bought and
 * sold on market columns show only when the period has any (decision D2: shown apart from the protocol's program).
 * A partner's wallets per day read "fewer than 5" from 1 to 4; the total is the distinct wallets over the period.
 */
export async function dailyReport(scope: Scope, window: ReportWindow, name: string): Promise<Table> {
  const p = new Params();
  const where = legWhere(scope, window, p);
  const tz = p.add(window.tz);
  const pe = new Params();
  const ew = eventWhere(scope, window, pe);
  const etz = pe.add(window.tz);
  const pt = new Params();
  const tw = legWhere(scope, window, pt);
  const [legs, events, totals] = await Promise.all([
    pool!.query(`select to_char(t.created_at at time zone ${tz}, 'YYYY-MM-DD') as day, l.protocol_id, ${sums} from ${LEG_FROM} where ${where} group by 1, 2`, p.values),
    pool!.query(
      `select to_char(e.received_at at time zone ${etz}, 'YYYY-MM-DD') as day, e.protocol_id,
         count(*) filter (where e.event_name = 'opportunity_viewed') as opens
       from activity_events e left join wallets w on w.id = e.wallet_id where ${ew} group by 1, 2`,
      pe.values
    ),
    pool!.query(`select count(distinct t.wallet_id) filter (where ${VERIFIED}) as wallets from ${LEG_FROM} where ${tw}`, pt.values),
  ]);
  const legRows = new Map(legs.rows.map((row) => [`${row.day}|${row.protocol_id}`, row]));
  const openRows = new Map(events.rows.map((row) => [`${row.day}|${row.protocol_id}`, num(row.opens)]));
  const firstDay = new Map<string, string>();
  for (const row of [...legs.rows, ...events.rows]) {
    const seen = firstDay.get(row.protocol_id);
    if (!seen || row.day < seen) firstDay.set(row.protocol_id, row.day);
  }
  const protocols = [...scope.protocols].sort((a, b) => protocolName(a).localeCompare(protocolName(b)));
  const several = protocols.length > 1;
  const masked = scope.audience === 'partner';
  const rows: Record<string, unknown>[] = [];
  for (const day of daysOf(window)) {
    for (const protocol of protocols) {
      const first = firstDay.get(protocol);
      if (!first || day < first) continue;
      const leg = legRows.get(`${day}|${protocol}`);
      const reroutesOut = num(leg?.reroutes_out);
      const wallets = num(leg?.wallets);
      rows.push({
        day,
        protocol: protocolName(protocol),
        deposits: num(leg?.deposits),
        deposited: usd(leg?.deposit_usd),
        reroutesIn: num(leg?.reroutes_in),
        reroutedIn: usd(leg?.reroute_in_usd),
        boughtOnMarket: usd(leg?.in_usd_market),
        withdrawals: num(leg?.withdrawals) + reroutesOut,
        withdrawn: usd(leg?.out_usd),
        soldOnMarket: usd(leg?.out_usd_market),
        net: usd(num(leg?.in_usd) - num(leg?.out_usd)),
        wallets: masked ? mask(wallets) : wallets,
        routeViews: openRows.get(`${day}|${protocol}`) ?? 0,
      });
    }
  }
  const sum = (key: string) => rows.reduce((total, row) => total + (typeof row[key] === 'number' ? (row[key] as number) : 0), 0);
  const market = rows.some((row) => (row.boughtOnMarket as number) > 0 || (row.soldOnMarket as number) > 0);
  const columns: Column[] = [
    { key: 'day', label: 'Date', kind: 'date' },
    ...(several ? [{ key: 'protocol', label: 'Protocol', kind: 'text' as const }] : []),
    { key: 'deposits', label: 'Deposits', kind: 'int' },
    { key: 'deposited', label: 'Deposited (USD)', kind: 'usd' },
    { key: 'reroutesIn', label: 'Reroutes in', kind: 'int' },
    { key: 'reroutedIn', label: 'Rerouted in (USD)', kind: 'usd' },
    ...(market ? [{ key: 'boughtOnMarket', label: 'Bought on market (USD)', kind: 'usd' as const }] : []),
    { key: 'withdrawals', label: 'Withdrawals', kind: 'int' },
    { key: 'withdrawn', label: 'Withdrawn (USD)', kind: 'usd' },
    ...(market ? [{ key: 'soldOnMarket', label: 'Sold on market (USD)', kind: 'usd' as const }] : []),
    { key: 'net', label: 'Net (USD)', kind: 'usd' },
    { key: 'wallets', label: 'Wallets', kind: 'int' },
    { key: 'routeViews', label: 'Route views', kind: 'int' },
  ];
  const total: Record<string, unknown> = { day: 'Total', protocol: '', wallets: num(totals.rows[0]?.wallets), routeViews: sum('routeViews') };
  for (const key of ['deposits', 'reroutesIn', 'withdrawals']) total[key] = sum(key);
  for (const key of ['deposited', 'reroutedIn', 'boughtOnMarket', 'withdrawn', 'soldOnMarket', 'net']) total[key] = usd(sum(key));
  return { name, columns, rows, total };
}

const TYPE_LABELS: Record<string, string> = { deposit: 'Deposit', withdrawal: 'Withdrawal', reroute: 'Reroute in' };
const STATE_LABELS: Record<string, string> = { submitted: 'Submitted', confirmed: 'Confirmed', finalized: 'Finalized', failed: 'Failed', expired: 'Expired' };

/**
 * The transactions report: every leg, oldest first, as a person reads it. Time, type (Deposit, Reroute in,
 * Withdrawal), amount, token, value, and the wallet and signature when wallet-level detail is on. Protocol (several
 * protocols), Route (two routes of one protocol by different names), How (its program, or the market) and Status
 * (some haven't landed) show only when they say something.
 */
export function transactionsReport(scope: Scope, records: TransactionRecord[], name: string): Table {
  const rows = [...records]
    .sort((a, b) => (a.block_time ?? a.hermes_recorded_at).localeCompare(b.block_time ?? b.hermes_recorded_at))
    .map((r) => ({
      time: r.block_time ?? r.hermes_recorded_at,
      protocol: r.protocol_name,
      route: getRoute(r.opportunity_id)?.name ?? r.opportunity_id,
      type: r.transaction_type === 'reroute' && r.leg === 'out' ? 'Reroute out' : TYPE_LABELS[r.transaction_type] ?? r.transaction_type,
      how: r.method === 'market_purchase' ? 'Bought on market' : r.method === 'market_sale' ? 'Sold on market' : r.method === 'protocol_program' ? `${r.protocol_name}'s program` : '',
      amount: r.token_amount,
      token: r.asset_symbol,
      value: r.usd_value,
      wallet: r.wallet_address,
      transaction: r.transaction_signature,
      status: STATE_LABELS[r.verification_status] ?? r.verification_status,
    }));
  // A Route column only when one protocol's rows hold two routes by different names (Kamino Lend and a Kamino vault)
  const names = new Map<string, Set<string>>();
  for (const row of rows) names.set(row.protocol, (names.get(row.protocol) ?? new Set()).add(row.route));
  const manyRoutes = [...names.values()].some((set) => set.size > 1);
  const market = records.some((r) => r.method === 'market_purchase' || r.method === 'market_sale');
  const settled = records.every((r) => (r.verification_status === 'confirmed' || r.verification_status === 'finalized') && r.attribution_status === 'verified');
  const columns: Column[] = [
    { key: 'time', label: 'Time (UTC)', kind: 'datetime' },
    ...(scope.protocols.length > 1 ? [{ key: 'protocol', label: 'Protocol', kind: 'text' as const }] : []),
    ...(manyRoutes ? [{ key: 'route', label: 'Route', kind: 'text' as const }] : []),
    { key: 'type', label: 'Type', kind: 'text' },
    ...(market ? [{ key: 'how', label: 'How', kind: 'text' as const }] : []),
    { key: 'amount', label: 'Amount', kind: 'amount' },
    { key: 'token', label: 'Token', kind: 'text' },
    { key: 'value', label: 'Value (USD)', kind: 'usd' },
    ...(scope.walletLevel ? [{ key: 'wallet', label: 'Wallet', kind: 'text' as const }, { key: 'transaction', label: 'Transaction', kind: 'tx' as const }] : []),
    ...(settled ? [] : [{ key: 'status', label: 'Status', kind: 'text' as const }]),
  ];
  return { name, columns, rows };
}

export interface VolumeRow {
  day: string;
  leg: string;
  method: string;
  asset: string;
  assetMint: string | null;
  transactions: number;
  amount: number;
  usd: number;
}

export async function volume(scope: Scope, window: ReportWindow) {
  const p = new Params();
  const where = legWhere(scope, window, p);
  const tz = p.add(window.tz);
  const [rows, states] = await Promise.all([
    pool!.query(
      `select to_char(t.created_at at time zone ${tz}, 'YYYY-MM-DD') as day, l.leg, l.method, l.token, l.asset_mint,
         count(*) as legs, coalesce(sum(l.amount), 0) as amount, coalesce(sum(l.usd_value), 0) as usd
       from ${LEG_FROM} where ${where} and ${VERIFIED} group by 1, 2, 3, 4, 5 order by 1, 2, 3, 4`,
      p.values
    ),
    pool!.query(
      `select to_char(t.created_at at time zone ${tz}, 'YYYY-MM-DD') as day, ${PARTNER_STATE} as state, count(distinct t.id) as n
       from ${LEG_FROM} where ${where} group by 1, 2`,
      p.values
    ),
  ]);
  const byDay = new Map<string, Record<string, number>>();
  for (const day of daysOf(window)) byDay.set(day, { submitted: 0, confirmed: 0, finalized: 0, failed: 0, expired: 0 });
  for (const row of states.rows) {
    const entry = byDay.get(row.day);
    if (entry && row.state in entry) entry[row.state] = num(row.n);
  }
  return {
    rows: rows.rows.map(
      (row): VolumeRow => ({
        day: row.day,
        leg: row.leg,
        method: row.method,
        asset: row.token,
        assetMint: row.asset_mint,
        transactions: num(row.legs),
        amount: num(row.amount),
        usd: usd(row.usd),
      })
    ),
    states: [...byDay.entries()].map(([day, counts]) => ({ day, ...counts })),
  };
}

export async function assets(scope: Scope, window: ReportWindow) {
  const p = new Params();
  const where = legWhere(scope, window, p);
  const rows = (
    await pool!.query(
      `select l.token, l.asset_mint, count(distinct t.wallet_id) filter (where ${VERIFIED}) as wallets,
         count(*) filter (where ${VERIFIED} and l.leg = 'in') as in_legs, count(*) filter (where ${VERIFIED} and l.leg = 'out') as out_legs,
         coalesce(sum(l.amount) filter (where ${VERIFIED} and l.leg = 'in'), 0) as in_amount,
         coalesce(sum(l.amount) filter (where ${VERIFIED} and l.leg = 'in' and l.method = 'protocol_program'), 0) as in_amount_program,
         coalesce(sum(l.amount) filter (where ${VERIFIED} and l.leg = 'in' and l.method = 'market_purchase'), 0) as in_amount_market,
         coalesce(sum(l.usd_value) filter (where ${VERIFIED} and l.leg = 'in'), 0) as in_usd,
         coalesce(sum(l.amount) filter (where ${VERIFIED} and l.leg = 'out'), 0) as out_amount,
         coalesce(sum(l.amount) filter (where ${VERIFIED} and l.leg = 'out' and l.method = 'protocol_program'), 0) as out_amount_program,
         coalesce(sum(l.amount) filter (where ${VERIFIED} and l.leg = 'out' and l.method = 'market_sale'), 0) as out_amount_market,
         coalesce(sum(l.usd_value) filter (where ${VERIFIED} and l.leg = 'out'), 0) as out_usd
       from ${LEG_FROM} where ${where} group by 1, 2 order by in_usd desc`,
      p.values
    )
  ).rows;
  return rows.map((row) => ({
    asset: row.token,
    assetMint: row.asset_mint,
    wallets: mask(num(row.wallets)),
    inflow: {
      legs: num(row.in_legs),
      amount: num(row.in_amount),
      usd: usd(row.in_usd),
      protocolProgramAmount: num(row.in_amount_program),
      marketPurchaseAmount: num(row.in_amount_market),
    },
    outflow: {
      legs: num(row.out_legs),
      amount: num(row.out_amount),
      usd: usd(row.out_usd),
      protocolProgramAmount: num(row.out_amount_program),
      marketSaleAmount: num(row.out_amount_market),
    },
  }));
}

export async function opportunities(scope: Scope, window: ReportWindow) {
  const p = new Params();
  const where = legWhere(scope, window, p);
  const pe = new Params();
  const ew = eventWhere(scope, window, pe);
  const [legs, events] = await Promise.all([
    pool!.query(
      `select l.route_id, l.receipt_mint, ${sums},
         coalesce(sum(l.receipt_amount) filter (where ${VERIFIED} and l.leg = 'in'), 0) as receipt_in,
         coalesce(sum(l.receipt_amount) filter (where ${VERIFIED} and l.leg = 'out'), 0) as receipt_out
       from ${LEG_FROM} where ${where} group by 1, 2`,
      p.values
    ),
    pool!.query(
      `select e.route_id, e.event_name, count(*) as n from activity_events e left join wallets w on w.id = e.wallet_id where ${ew} group by 1, 2`,
      pe.values
    ),
  ]);
  // Every route Hermes lists for these protocols, and any other that has records
  const ids = new Set<string>(ROUTES.filter((r) => scope.protocols.includes(r.protocol)).map((r) => r.id));
  for (const row of legs.rows) ids.add(row.route_id);
  for (const row of events.rows) if (row.route_id) ids.add(row.route_id);
  return [...ids].map((id) => {
    const route = getRoute(id);
    const leg = legs.rows.find((row) => row.route_id === id);
    const ev = (name: string) => num(events.rows.find((row) => row.route_id === id && row.event_name === name)?.n);
    const flows = flowsOf(leg, partnerView(scope));
    return {
      opportunityId: id,
      name: route?.name ?? id,
      protocol: route?.protocol ?? null,
      asset: route?.token ?? null,
      receipt: route?.receipt ? { symbol: route.receipt.symbol, mint: route.receipt.mint, in: num(leg?.receipt_in), out: num(leg?.receipt_out) } : null,
      routeOpens: ev('opportunity_viewed'),
      detailViews: ev('protocol_detail_viewed'),
      quotesOpened: ev('quote_requested'),
      quotesLeftUnsigned: ev('quote_rejected'),
      wallets: mask(num(leg?.wallets)),
      ...flows,
    };
  });
}

// ---------- Transactions ----------

// An id for a leg that reveals nothing about how many legs Hermes holds for other protocols
const SALT = createHash('sha256')
  .update(`hermes-partner-records:${process.env.ADMIN_SECRET || process.env.PARTNER_RECORD_SECRET || 'hermes'}`)
  .digest('hex');
const RECORD_ID = (alias = 'l') => `('rec_' || substr(md5(${`'${SALT}'`} || ':' || ${alias}.id::text), 1, 20))`;

export interface TransactionQuery {
  cursor?: string;
  limit: number;
  asset?: string;
  type?: 'deposit' | 'withdrawal' | 'reroute';
  status?: 'submitted' | 'confirmed' | 'finalized' | 'failed' | 'expired';
  attribution?: 'verified' | 'pending' | 'rejected';
  method?: 'protocol_program' | 'market_purchase' | 'market_sale';
  opportunity?: string;
  leg?: 'in' | 'out';
}

export interface TransactionRecord {
  hermes_record_id: string;
  transaction_signature: string | null;
  wallet_address: string | null;
  protocol_id: string;
  protocol_name: string;
  opportunity_id: string;
  transaction_type: string;
  leg: string;
  method: string | null;
  asset_symbol: string;
  token_mint: string | null;
  token_amount: number | null;
  amount_source: string;
  receipt_symbol: string | null;
  receipt_mint: string | null;
  receipt_amount: number | null;
  usd_value: number | null;
  price_source: string | null;
  price_timestamp: string | null;
  block_time: string | null;
  slot: number | null;
  verification_status: string;
  attribution_status: string;
  hermes_recorded_at: string;
}

const recordSelect = (scope: Scope) =>
  `l.*, ${RECORD_ID()} as record_id, t.signature, t.kind, t.slot, t.block_time, w.address, ${PARTNER_STATE} as state, ${typeOf(scope)} as type`;

function recordOf(row: Record<string, any>, scope: Scope): TransactionRecord {
  return {
    hermes_record_id: row.record_id,
    transaction_signature: scope.walletLevel ? row.signature : null,
    wallet_address: scope.walletLevel ? row.address ?? null : null,
    protocol_id: row.protocol_id,
    protocol_name: protocolName(row.protocol_id),
    opportunity_id: row.route_id,
    transaction_type: row.type,
    leg: row.leg,
    method: row.method,
    asset_symbol: row.token,
    token_mint: row.asset_mint,
    token_amount: numOrNull(row.amount),
    amount_source: row.amount_source,
    receipt_symbol: symbolOf(row.receipt_mint),
    receipt_mint: row.receipt_mint,
    receipt_amount: numOrNull(row.receipt_amount),
    usd_value: row.usd_value == null ? null : usd(row.usd_value),
    price_source: row.price_source,
    price_timestamp: iso(row.price_at),
    block_time: iso(row.block_time),
    slot: numOrNull(row.slot),
    verification_status: row.state,
    attribution_status: row.attribution_status,
    hermes_recorded_at: iso(row.created_at)!,
  };
}

const encodeCursor = (createdAt: Date, recordId: string) => Buffer.from(`${createdAt.toISOString()}|${recordId}`).toString('base64url');
function decodeCursor(cursor: string): { at: string; id: string } {
  const text = Buffer.from(cursor, 'base64url').toString('utf8');
  const [at, id] = text.split('|');
  if (!at || !id || Number.isNaN(Date.parse(at)) || !/^rec_[0-9a-f]{20}$/.test(id)) throw new ReportError(400, 'bad_request', 'cursor is not one this API gave');
  return { at, id };
}

export async function transactions(scope: Scope, window: ReportWindow, query: TransactionQuery) {
  const p = new Params();
  const parts = [legWhere(scope, window, p)];
  if (query.asset) {
    const asset = query.asset.toUpperCase();
    const bySymbol = TOKENS[asset as InputToken]?.mint;
    parts.push(`l.asset_mint = ${p.add(bySymbol ?? query.asset)}`);
  }
  if (query.type) parts.push(`${typeOf(scope)} = ${p.add(query.type)}`);
  if (query.status) parts.push(`${PARTNER_STATE} = ${p.add(query.status)}`);
  if (query.attribution) parts.push(`l.attribution_status = ${p.add(query.attribution)}`);
  if (query.method) parts.push(`l.method = ${p.add(query.method)}`);
  if (query.opportunity) parts.push(`l.route_id = ${p.add(query.opportunity)}`);
  if (query.leg) parts.push(`l.leg = ${p.add(query.leg)}`);
  if (query.cursor) {
    const c = decodeCursor(query.cursor);
    const at = p.add(c.at);
    parts.push(`(date_trunc('milliseconds', l.created_at) < ${at}::timestamptz or (date_trunc('milliseconds', l.created_at) = ${at}::timestamptz and ${RECORD_ID()} < ${p.add(c.id)}))`);
  }
  const limit = p.add(query.limit + 1);
  const rows = (
    await pool!.query(
      `select ${recordSelect(scope)} from ${LEG_FROM} where ${parts.join(' and ')}
       order by date_trunc('milliseconds', l.created_at) desc, record_id desc limit ${limit}`,
      p.values
    )
  ).rows;
  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    records: page.map((row) => recordOf(row, scope)),
    nextCursor: rows.length > query.limit && last ? encodeCursor(new Date(last.created_at), last.record_id) : null,
  };
}

/** One transaction's legs in this scope, by its signature. Null when none are in scope: the same answer as unknown. */
export async function transactionBySignature(scope: Scope, signature: string) {
  const p = new Params();
  const parts = [
    `t.signature = ${p.add(signature)}`,
    `l.protocol_id = any(${p.add(scope.protocols)})`,
    `t.network = ${p.add(solanaNetwork())}`,
    `t.status = any(${p.add(SHOWN)})`,
    `l.attribution_status <> 'unresolved'`,
  ];
  if (scope.include !== 'all' || scope.audience === 'partner') parts.push(`(t.wallet_id is null or w.class = 'user')`);
  const rows = (await pool!.query(`select ${recordSelect(scope)} from ${LEG_FROM} where ${parts.join(' and ')} order by l.leg`, p.values)).rows;
  return rows.length ? rows.map((row) => recordOf(row, scope)) : null;
}

/** Every leg for a CSV, up to the cap */
export async function allTransactions(scope: Scope, window: ReportWindow, query: Omit<TransactionQuery, 'cursor' | 'limit'>, cap: number) {
  const out: TransactionRecord[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await transactions(scope, window, { ...query, cursor, limit: 1000 });
    out.push(...page.records);
    if (out.length > cap) throw new ReportError(413, 'too_many_rows', `More than ${cap.toLocaleString('en-US')} rows: ask for a shorter period.`);
    if (!page.nextCursor) return out;
    cursor = page.nextCursor;
  }
}
