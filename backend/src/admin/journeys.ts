/**
 * JOURNEYS (29 Dec 2026, owner's ask: "what is missing in the admin dashboard ... to make tracking and understanding
 * user activity simpler"): where people stop before a transaction lands, weekly cohorts of new wallets and how many
 * deposit and still hold, saved segments of wallets with a count and a download, and the time from first visit to
 * first deposit. Read from the intelligence records (services/transactions.ts, services/events.ts). Internal and test
 * wallets stay out unless every wallet is asked for.
 */
import { z } from 'zod';
import { pool } from '../services/db';
import { solanaNetwork } from '../config/runtime';
import { getRoute } from '../registry/routes';
import type { Table } from '../services/report-table';
import { filtersSchema, windowOf, type Filters } from './insights';

const OK = `('confirmed', 'finalized')`;
const DEPOSITS = `('deposit', 'split')`;
const STOPPED = `('abandoned', 'expired', 'failed')`;
const num = (value: unknown): number => (value == null ? 0 : Number(value));
const iso = (value: unknown): string | null => (value instanceof Date ? value.toISOString() : value == null ? null : String(value));
const users = (filters: Pick<Filters, 'include'>, alias = 'w') => (filters.include === 'all' ? 'true' : `${alias}.class = 'user'`);
const routeName = (id: string) => getRoute(id)?.name ?? id;
const txRef = (id: number) => `HX-${String(id).padStart(6, '0')}`;

// Why a transaction stopped, from the send report kept on it, else from where it ended
const REASON_SQL = `coalesce(t.stop_result, case t.status when 'abandoned' then 'never-signed' when 'expired' then 'not-landed' when 'failed' then 'failed-on-chain' end)`;

// ---------- Drop-off ----------

async function dropoff(filters: Filters) {
  const w = windowOf(filters);
  const net = solanaNetwork();
  const base = `from transactions t left join wallets w on w.id = t.wallet_id
    where t.created_at >= $1 and t.created_at < $2 and t.network = $3 and (t.wallet_id is null or ${users(filters)})
    ${filters.token ? `and t.token = $4` : ''}`;
  const args = [w.from, w.to, net, ...(filters.token ? [filters.token] : [])];
  const [totals, reasons, apps, routes, recent, reviews] = await Promise.all([
    pool!.query(
      `select count(*) as built, count(*) filter (where t.signature is not null) as signed,
              count(*) filter (where t.status in ${OK}) as landed, count(*) filter (where t.status in ${STOPPED}) as stopped,
              count(distinct t.wallet_id) filter (where t.status in ${STOPPED}) as stopped_wallets ${base}`,
      args
    ),
    pool!.query(
      `select ${REASON_SQL} as reason, count(*) as n, count(distinct t.wallet_id) as wallets ${base} and t.status in ${STOPPED}
       group by 1 order by 2 desc`,
      args
    ),
    pool!.query(
      `select coalesce(t.stop_wallet, 'Not reported') as app, coalesce(t.stop_device, 'unknown') as device, ${REASON_SQL} as reason,
              count(*) as n, count(distinct t.wallet_id) as wallets ${base} and t.status in ${STOPPED}
       group by 1, 2, 3 order by 4 desc limit 30`,
      args
    ),
    pool!.query(
      `select t.route_id, count(*) as built, count(*) filter (where t.status in ${OK}) as landed,
              count(*) filter (where t.status in ${STOPPED}) as stopped ${base} group by 1 order by 2 desc`,
      args
    ),
    pool!.query(
      `select t.id, t.created_at, t.kind, t.route_id, t.token, t.requested_amount, w.address, ${REASON_SQL} as reason,
              t.stop_wallet, t.stop_device, t.stop_reason ${base} and t.status in ${STOPPED} order by t.id desc limit 50`,
      args
    ),
    // Reviews closed unsigned: the dialog opened and was left without a signature (after Accept All, or from the app)
    pool!.query(
      `select count(*) as n, count(distinct e.wallet_id) as wallets from activity_events e left join wallets w on w.id = e.wallet_id
       where e.received_at >= $1 and e.received_at < $2 and e.event_name = 'quote_rejected' and (e.wallet_id is null or ${users(filters)})`,
      [w.from, w.to]
    ),
  ]);
  const t = totals.rows[0] ?? {};
  return {
    built: num(t.built),
    signed: num(t.signed),
    landed: num(t.landed),
    stopped: num(t.stopped),
    stoppedWallets: num(t.stopped_wallets),
    reviewsClosed: num(reviews.rows[0]?.n),
    reviewsClosedWallets: num(reviews.rows[0]?.wallets),
    reasons: reasons.rows.map((row) => ({ reason: row.reason as string, count: num(row.n), wallets: num(row.wallets) })),
    apps: apps.rows.map((row) => ({ app: row.app as string, device: row.device as string, reason: row.reason as string, count: num(row.n), wallets: num(row.wallets) })),
    routes: routes.rows.map((row) => ({ route: row.route_id as string, name: routeName(row.route_id), built: num(row.built), landed: num(row.landed), stopped: num(row.stopped) })),
    recent: recent.rows.map((row) => ({
      ref: txRef(Number(row.id)),
      at: iso(row.created_at)!,
      kind: row.kind as string,
      route: row.route_id as string,
      name: routeName(row.route_id),
      amount: num(row.requested_amount),
      token: row.token as string,
      wallet: (row.address as string | null) ?? null,
      reason: row.reason as string,
      app: (row.stop_wallet as string | null) ?? null,
      device: (row.stop_device as string | null) ?? null,
      detail: (row.stop_reason as string | null) ?? null,
    })),
  };
}

// ---------- Time to first deposit ----------

async function firstDeposit(filters: Filters) {
  const w = windowOf(filters);
  const rows = (
    await pool!.query(
      `select w.id, extract(epoch from (fd.at - w.first_seen_at)) as seconds,
              (select count(distinct e.session_id) from activity_events e where e.wallet_id = w.id and e.session_id is not null and e.received_at <= coalesce(fd.at, now())) as visits
       from wallets w
       left join lateral (select min(t.created_at) as at from transactions t where t.wallet_id = w.id and t.kind in ${DEPOSITS} and t.status in ${OK}) fd on true
       where w.network = $1 and w.first_seen_at >= $2 and w.first_seen_at < $3 and ${users(filters)}`,
      [solanaNetwork(), w.from, w.to]
    )
  ).rows;
  const done = rows.filter((row) => row.seconds != null).map((row) => Math.max(0, num(row.seconds))).sort((a, b) => a - b);
  const at = (q: number) => (done.length ? done[Math.min(done.length - 1, Math.floor(q * done.length))] : null);
  const BUCKETS: [string, number][] = [
    ['Under 10 minutes', 600],
    ['Under an hour', 3600],
    ['Under a day', 86400],
    ['Under a week', 604800],
    ['Later', Infinity],
  ];
  let from = 0;
  const buckets = BUCKETS.map(([label, upTo]) => {
    const count = done.filter((s) => s >= from && s < upTo).length;
    from = upTo;
    return { label, count };
  });
  const visits = rows.filter((row) => row.seconds != null).map((row) => num(row.visits)).sort((a, b) => a - b);
  return {
    newWallets: rows.length,
    deposited: done.length,
    medianSeconds: at(0.5),
    p75Seconds: at(0.75),
    medianVisits: visits.length ? visits[Math.floor(visits.length / 2)] : null,
    buckets,
  };
}

// ---------- Cohorts ----------

const WEEK_MS = 7 * 86_400_000;
const mondayOf = (ms: number) => {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
};

/**
 * New wallets by the week Hermes first saw them, the last 12 weeks: how many had a deposit land by 1, 4 and 8 weeks
 * after their first week began, and how many still held something then (deposited more in dollars than they took
 * out, at the prices when built). A mark that lies in the future is null.
 */
async function cohorts(filters: Pick<Filters, 'include'>) {
  const now = Date.now();
  const start = mondayOf(now) - 11 * WEEK_MS;
  const rows = (
    await pool!.query(
      `select w.id, w.first_seen_at,
              array_agg(t.created_at order by t.created_at) filter (where t.id is not null) as ats,
              array_agg(t.kind order by t.created_at) filter (where t.id is not null) as kinds,
              array_agg(coalesce(t.verified_usd, t.usd_value, 0) order by t.created_at) filter (where t.id is not null) as usds
       from wallets w left join transactions t on t.wallet_id = w.id and t.status in ${OK} and t.kind in ('deposit', 'split', 'withdraw', 'move')
       where w.network = $1 and w.first_seen_at >= $2 and ${users(filters)}
       group by w.id`,
      [solanaNetwork(), new Date(start).toISOString()]
    )
  ).rows;
  const weeks = new Map<number, { size: number; marks: Record<number, { deposited: number; holding: number }> }>();
  const MARKS = [1, 4, 8];
  for (let i = 0; i < 12; i++) weeks.set(start + i * WEEK_MS, { size: 0, marks: { 1: { deposited: 0, holding: 0 }, 4: { deposited: 0, holding: 0 }, 8: { deposited: 0, holding: 0 } } });
  for (const row of rows) {
    const week = mondayOf(new Date(row.first_seen_at).getTime());
    const cohort = weeks.get(week);
    if (!cohort) continue;
    cohort.size++;
    const ats: Date[] = row.ats ?? [];
    const kinds: string[] = row.kinds ?? [];
    const usds: unknown[] = row.usds ?? [];
    for (const mark of MARKS) {
      const cutoff = week + mark * WEEK_MS;
      let deposited = 0;
      let out = 0;
      let any = false;
      ats.forEach((at, i) => {
        if (new Date(at).getTime() >= cutoff) return;
        const usd = num(usds[i]);
        if (kinds[i] === 'deposit' || kinds[i] === 'split') {
          any = true;
          deposited += usd;
        } else if (kinds[i] === 'withdraw') out += usd;
      });
      if (any) cohort.marks[mark].deposited++;
      if (any && deposited - out > Math.max(0.5, deposited * 0.01)) cohort.marks[mark].holding++;
    }
  }
  return [...weeks.entries()]
    .reverse()
    .map(([week, cohort]) => ({
      week: new Date(week).toISOString().slice(0, 10),
      size: cohort.size,
      marks: MARKS.map((mark) =>
        week + mark * WEEK_MS > now
          ? { weeks: mark, deposited: null, holding: null }
          : { weeks: mark, deposited: cohort.marks[mark].deposited, holding: cohort.marks[mark].holding }
      ),
    }));
}

// ---------- Segments ----------

const activeIn = (from: string, to: string) =>
  `(exists (select 1 from transactions x where x.wallet_id = w.id and x.created_at >= ${from} and x.created_at < ${to})
    or exists (select 1 from activity_events x where x.wallet_id = w.id and x.source <> 'api' and x.received_at >= ${from} and x.received_at < ${to}))`;
const landedDeposits = `(select count(*) from transactions x where x.wallet_id = w.id and x.kind in ${DEPOSITS} and x.status in ${OK})`;

export const SEGMENTS: { id: string; name: string; note: string; where: string }[] = [
  {
    id: 'first-100',
    name: 'First 100 users',
    note: 'The first 100 user wallets Hermes saw',
    where: `w.id in (select o.id from wallets o where o.network = w.network and o.class = 'user' order by o.first_seen_at, o.id limit 100)`,
  },
  { id: 'depositors', name: 'Deposited', note: 'At least one deposit landed', where: `${landedDeposits} > 0` },
  {
    id: 'holders',
    name: 'Still holding',
    note: 'Deposited more in dollars than they took out, at the prices when built',
    where: `(select coalesce(sum(coalesce(x.verified_usd, x.usd_value, 0)) filter (where x.kind in ${DEPOSITS}), 0)
              - coalesce(sum(coalesce(x.verified_usd, x.usd_value, 0)) filter (where x.kind = 'withdraw'), 0)
             from transactions x where x.wallet_id = w.id and x.status in ${OK}) > 0.5`,
  },
  {
    id: 'one-and-done',
    name: 'Deposited once, not back',
    note: 'One deposit landed and nothing in the last 14 days',
    where: `${landedDeposits} = 1 and w.last_active_at < now() - interval '14 days'`,
  },
  {
    id: 'multi-protocol',
    name: 'Two or more protocols',
    note: 'Deposits landed in two or more protocols',
    where: `(select count(distinct x.protocol_id) from transactions x where x.wallet_id = w.id and x.kind in ${DEPOSITS} and x.status in ${OK}) >= 2`,
  },
  {
    id: 'rerouters',
    name: 'Rerouted',
    note: 'At least one Reroute landed',
    where: `exists (select 1 from transactions x where x.wallet_id = w.id and x.kind = 'move' and x.status in ${OK})`,
  },
  {
    id: 'declined-never-deposited',
    name: 'Declined, never deposited',
    note: 'Said no in the wallet at least once and no deposit has landed',
    where: `exists (select 1 from transactions x where x.wallet_id = w.id and x.stop_result = 'declined') and ${landedDeposits} = 0`,
  },
  {
    id: 'built-never-landed',
    name: 'Built, nothing landed',
    note: 'Hermes built transactions for it and none landed',
    where: `exists (select 1 from transactions x where x.wallet_id = w.id) and not exists (select 1 from transactions x where x.wallet_id = w.id and x.status in ${OK})`,
  },
  {
    id: 'weekly-regulars',
    name: 'Back 4 weeks running',
    note: 'Active in each of the last 4 weeks',
    where: [0, 1, 2, 3].map((k) => activeIn(`now() - interval '${(k + 1) * 7} days'`, `now() - interval '${k * 7} days'`)).join(' and '),
  },
  {
    id: 'android',
    name: 'Android only',
    note: 'Every transaction and event from the Android app',
    where: `exists (select 1 from transactions x where x.wallet_id = w.id and x.source = 'android')
            and not exists (select 1 from transactions x where x.wallet_id = w.id and x.source = 'web')
            and not exists (select 1 from activity_events x where x.wallet_id = w.id and x.source = 'web')`,
  },
  {
    id: 'gifters',
    name: 'Sent a claim link',
    note: 'A claim link it made landed',
    where: `exists (select 1 from transactions x where x.wallet_id = w.id and x.kind = 'gift' and x.status in ${OK})`,
  },
  { id: 'alerts', name: 'Alerts on', note: 'Turned alerts on in the app', where: `exists (select 1 from activity_events x where x.wallet_id = w.id and x.event_name = 'alerts_enabled')` },
  { id: 'tagged', name: 'Tagged by the team', note: 'Carries a tag from a wallet profile', where: `cardinality(w.tags) > 0` },
];

async function segmentCounts(filters: Pick<Filters, 'include'>) {
  const parts = SEGMENTS.map((s, i) => `count(*) filter (where ${s.where}) as s${i}`).join(', ');
  const row = (await pool!.query(`select ${parts} from wallets w where w.network = $1 and ${users(filters)}`, [solanaNetwork()])).rows[0] ?? {};
  return SEGMENTS.map((s, i) => ({ id: s.id, name: s.name, note: s.note, count: num(row[`s${i}`]) }));
}

export const segmentSchema = z.object({ include: z.enum(['users', 'all']).default('users') });

export async function segmentTable(id: string, filters: Pick<Filters, 'include'>): Promise<Table> {
  const segment = SEGMENTS.find((s) => s.id === id);
  if (!segment) throw new RangeError('Unknown segment');
  const rows = (
    await pool!.query(
      `select w.address, w.class, w.first_seen_at, w.last_active_at, array_to_string(w.tags, ', ') as tags,
              (select count(*) from transactions x where x.wallet_id = w.id and x.kind in ${DEPOSITS} and x.status in ${OK}) as deposits,
              (select coalesce(sum(coalesce(x.verified_usd, x.usd_value, 0)), 0) from transactions x where x.wallet_id = w.id and x.kind in ${DEPOSITS} and x.status in ${OK}) as deposit_usd
       from wallets w where w.network = $1 and ${users(filters)} and ${segment.where}
       order by w.first_seen_at limit 100000`,
      [solanaNetwork()]
    )
  ).rows;
  return {
    name: segment.name.slice(0, 31),
    columns: [
      { key: 'address', label: 'Wallet', kind: 'text' },
      { key: 'class', label: 'Class', kind: 'text' },
      { key: 'firstSeen', label: 'First seen (UTC)', kind: 'datetime' },
      { key: 'lastActive', label: 'Last active (UTC)', kind: 'datetime' },
      { key: 'deposits', label: 'Deposits landed', kind: 'int' },
      { key: 'depositUsd', label: 'Deposited (USD)', kind: 'usd' },
      { key: 'tags', label: 'Tags', kind: 'text' },
    ],
    rows: rows.map((row) => ({
      address: row.address,
      class: row.class,
      firstSeen: iso(row.first_seen_at),
      lastActive: iso(row.last_active_at),
      deposits: num(row.deposits),
      depositUsd: num(row.deposit_usd),
      tags: row.tags ?? '',
    })),
  };
}

// ---------- Who left, and top wallets ----------

const FLOWS = `select w.id, w.address, w.first_seen_at, w.last_active_at,
    coalesce(sum(coalesce(t.verified_usd, t.usd_value, 0)) filter (where t.kind in ${DEPOSITS}), 0) as deposit_usd,
    coalesce(sum(coalesce(t.verified_usd, t.usd_value, 0)) filter (where t.kind = 'withdraw'), 0) as withdrawal_usd,
    coalesce(sum(coalesce(t.verified_usd, t.usd_value, 0)) filter (where t.kind = 'move'), 0) as reroute_usd,
    count(*) filter (where t.kind = 'move') as reroutes,
    count(distinct t.protocol_id) filter (where t.kind in ${DEPOSITS}) as protocols,
    min(t.created_at) filter (where t.kind in ${DEPOSITS}) as first_deposit_at,
    max(t.created_at) filter (where t.kind = 'withdraw') as last_withdrawal_at,
    max(t.created_at) as last_tx_at
  from wallets w join transactions t on t.wallet_id = w.id and t.status in ${OK}`;

/**
 * Wallets that took out (in dollars, at the prices when built) 95% or more of what they put in: when they left,
 * how long they had stayed from their first deposit, and whether they had rerouted first. Top wallets by volume,
 * by how long they have held, and by how many protocols they used.
 */
async function leaversAndTop(filters: Pick<Filters, 'include'>) {
  const rows = (
    await pool!.query(`${FLOWS} where w.network = $1 and ${users(filters)} group by w.id`, [solanaNetwork()])
  ).rows.map((row) => ({
    address: row.address as string,
    depositUsd: num(row.deposit_usd),
    withdrawalUsd: num(row.withdrawal_usd),
    rerouteUsd: num(row.reroute_usd),
    reroutes: num(row.reroutes),
    protocols: num(row.protocols),
    firstDepositAt: iso(row.first_deposit_at),
    lastWithdrawalAt: iso(row.last_withdrawal_at),
    lastActive: iso(row.last_active_at)!,
  }));
  const depositors = rows.filter((r) => r.firstDepositAt);
  const left = depositors
    .filter((r) => r.depositUsd > 0 && r.withdrawalUsd >= r.depositUsd * 0.95 && r.lastWithdrawalAt)
    .map((r) => ({
      ...r,
      stayedDays: Math.max(0, Math.round((Date.parse(r.lastWithdrawalAt!) - Date.parse(r.firstDepositAt!)) / 86_400_000)),
    }))
    .sort((a, b) => b.lastWithdrawalAt!.localeCompare(a.lastWithdrawalAt!));
  const holders = depositors.filter((r) => r.depositUsd - r.withdrawalUsd > 0.5);
  const now = Date.now();
  const top = (list: typeof rows, by: (r: (typeof rows)[number]) => number) => [...list].sort((a, b) => by(b) - by(a)).slice(0, 10);
  const stayed = left.map((r) => r.stayedDays).sort((a, b) => a - b);
  return {
    leavers: {
      count: left.length,
      depositors: depositors.length,
      reroutedFirst: left.filter((r) => r.reroutes > 0).length,
      medianStayedDays: stayed.length ? stayed[Math.floor(stayed.length / 2)] : null,
      recent: left.slice(0, 25),
    },
    // Held = deposited more than taken out; the days from the first deposit to now
    top: {
      volume: top(depositors, (r) => r.depositUsd + r.withdrawalUsd + r.rerouteUsd).map((r) => ({ ...r, value: r.depositUsd + r.withdrawalUsd + r.rerouteUsd })),
      held: top(holders, (r) => now - Date.parse(r.firstDepositAt!)).map((r) => ({ ...r, value: Math.round((now - Date.parse(r.firstDepositAt!)) / 86_400_000) })),
      protocols: top(depositors.filter((r) => r.protocols > 0), (r) => r.protocols * 1e9 + r.depositUsd).map((r) => ({ ...r, value: r.protocols })),
    },
  };
}

// ---------- Where they come from ----------

// A visit's source: its UTM source, else its ref, else the site that sent it, else Direct
const SOURCE_SQL = `coalesce(nullif(e.properties->>'utmSource', ''), nullif(e.properties->>'ref', ''), nullif(e.properties->>'referrer', ''), 'Direct')`;

/**
 * Visits by where they came from and the page they landed on (visit_started, after Accept All), with how many of
 * those visits' wallets connected and how many have had a deposit land. A visit's earlier events are tied to its
 * wallet when it connects, so its first page counts for the wallet.
 */
async function sources(filters: Filters) {
  const w = windowOf(filters);
  const base = `from activity_events e left join wallets w on w.id = e.wallet_id
    where e.event_name = 'visit_started' and e.received_at >= $1 and e.received_at < $2 and (e.wallet_id is null or ${users(filters)})`;
  const deposited = `exists (select 1 from transactions x where x.wallet_id = e.wallet_id and x.kind in ${DEPOSITS} and x.status in ${OK})`;
  const [bySource, byPage, total] = await Promise.all([
    pool!.query(
      `select ${SOURCE_SQL} as source, max(e.properties->>'utmMedium') as medium, count(*) as visits,
              count(distinct e.wallet_id) as wallets, count(distinct e.wallet_id) filter (where ${deposited}) as depositors
       ${base} group by 1 order by 3 desc limit 40`,
      [w.from, w.to]
    ),
    pool!.query(
      `select e.properties->>'landing' as page, count(*) as visits, count(distinct e.wallet_id) as wallets,
              count(distinct e.wallet_id) filter (where ${deposited}) as depositors
       ${base} group by 1 order by 4 desc, 2 desc limit 30`,
      [w.from, w.to]
    ),
    pool!.query(`select count(*) as visits ${base}`, [w.from, w.to]),
  ]);
  return {
    visits: num(total.rows[0]?.visits),
    bySource: bySource.rows.map((row) => ({ source: row.source as string, medium: (row.medium as string | null) ?? null, visits: num(row.visits), wallets: num(row.wallets), depositors: num(row.depositors) })),
    byPage: byPage.rows.map((row) => ({ page: (row.page as string) ?? '/', visits: num(row.visits), wallets: num(row.wallets), depositors: num(row.depositors) })),
  };
}

export const journeysSchema = filtersSchema;

export async function journeys(filters: Filters) {
  const w = windowOf(filters);
  const [drop, first, weeks, segments, money, from] = await Promise.all([
    dropoff(filters),
    firstDeposit(filters),
    cohorts(filters),
    segmentCounts(filters),
    leaversAndTop(filters),
    sources(filters),
  ]);
  return { window: { from: w.fromDay, to: w.toDay, days: w.days }, dropoff: drop, firstDeposit: first, cohorts: weeks, segments, ...money, sources: from };
}
