import { logger } from '../utils/logger';
import { getRoute, RouteConfig } from '../registry/routes';
import { getRate } from './rates';
import { adminRoutes, AdminRoute } from './yields';
import { backingApplies, changesSince } from './market';
import { pegList, PegToken } from './peg';
import { liquidityDrains } from './market-check';
import { isLendingRoute, routeCollateral } from './collateral';
import { usageFailures } from './usage';
import { dbReady, pool } from './db';
import { openValueEvents, openWatchEvents, PROGRAM_PREFIX, SOLANA_PREFIX, subjectName, watchReport, WatchReport, watchState } from './watch';
import { exposureOf, Exposure, FAST_MS, infinityBasket, programName, routePrograms, solanaWatchReport, SolanaWatchReport, symbolOf } from './solana-watch';

/**
 * THE INTELLIGENCE REPORT (12 Dec 2026, owner's ask after Hylo: "always send such intelligence report to the admin
 * dashboard so we know what failed or is failing with each protocol")
 * Every check Hermes runs around the clock, and where each protocol stands on it now: failing, watching, ok or not
 * read. Then a report for every sign the watch raised in 30 days: what it saw, what Hermes did (deposits paused,
 * alerts and webhooks sent), when it ended, and which routes were exposed to it. Served to the admin only
 * (GET /api/admin/intelligence). Built from what Hermes already reads: nothing new is fetched for it.
 */

export type CheckStatus = 'failing' | 'watching' | 'ok' | 'no-data';
const ORDER: Record<CheckStatus, number> = { failing: 0, watching: 1, 'no-data': 2, ok: 3 };
// The worst of what was read: failing or watching when any check is, OK when the rest read OK, and not read only when
// nothing was (one check not read yet, a price CoinGecko didn't answer, never hides that the rest are fine)
const worst = (statuses: CheckStatus[]): CheckStatus => {
  if (statuses.includes('failing')) return 'failing';
  if (statuses.includes('watching')) return 'watching';
  return statuses.includes('ok') ? 'ok' : 'no-data';
};

export type CheckKey = 'rate' | 'value' | 'outflow' | 'collateral' | 'exposure' | 'code' | 'backing' | 'terms' | 'exit' | 'peg' | 'pools' | 'incidents' | 'sends';

export interface CheckDef {
  key: CheckKey;
  label: string;
  every: string; // how often Hermes reads it
  what: string; // what it looks for
  acts: string; // what Hermes does when it fails
}

// Every check, in the order the report shows them. Change the Docs page "What Hermes checks" with these.
export const CHECKS: CheckDef[] = [
  {
    key: 'rate',
    label: 'Live rate',
    every: 'Every minute',
    what: "The APY, deposits and token value from the chain or the protocol's own API, against its 24-hour median.",
    acts: "A route whose source fails drops out of the site. An APY 3 times its median and 15 points above it is hidden until it settles.",
  },
  {
    key: 'value',
    label: 'Value',
    every: 'Every 15 seconds for every staking token (stake pools, mSOL, INF), every minute for lending and vault shares',
    what: "A staking token's or share's value jumping 0.25% or more, or falling 0.05% or more, between two readings. Inside one epoch is the Hylo signature.",
    acts: 'Pauses new deposits for a day after the last sign, takes 25 points off the score, alerts and webhooks within the minute.',
  },
  {
    key: 'outflow',
    label: 'Deposits running',
    every: 'Every minute',
    what: "10% or more of the route's deposits, in its token, leaving within 30 minutes, or twice its largest such fall in 30 days.",
    acts: 'Pauses new deposits for a day after the last sign, alerts and webhooks within the minute.',
  },
  {
    key: 'collateral',
    label: 'Collateral',
    every: 'Every 15 seconds for collateral worth 0.5% or more of a route, every minute for the rest',
    what: "Each token borrowers post behind a lending route's loans, in every market the route lends into, against its peg and against the price the protocol counts.",
    acts: 'Alerts from 0.5% of the route, pauses deposits from 5%.',
  },
  {
    key: 'exposure',
    label: 'Exposure',
    every: 'Every 15 seconds',
    what: "Every staking token on Solana over 1,000 SOL, every token Sanctum Infinity holds and every collateral token behind Kamino Lend, the Kamino vaults, Jupiter Lend and Project 0, read from its stake pool, linked to the routes that take it in or lend against it.",
    acts: "One rule for every protocol: pauses deposits when a token the route takes in or accepts as collateral jumps inside one epoch, whatever its share. Otherwise alerts from 0.5% of the route and pauses from 5%.",
  },
  {
    key: 'code',
    label: 'Program code',
    every: 'Every 15 seconds',
    what: "Every program a route runs on (the stake pool programs, Marinade, Infinity and its price calculators, Kamino Lend, vaults, farms and Scope, Jupiter Lend, Project 0): when its code was last deployed and who may upgrade it.",
    acts: 'Records an upgrade or a new upgrade authority for the admin, with the routes on it. No pause or alert: protocols upgrade often.',
  },
  {
    key: 'backing',
    label: 'Backing',
    every: 'Every 10 minutes',
    what: 'What backs the token or share on chain against what holders are owed, and a value that only rises.',
    acts: 'Takes 25 points off the score, leaves Top rated, alerts.',
  },
  {
    key: 'terms',
    label: 'Market terms',
    every: 'Every 10 minutes',
    what: 'Deposit and borrow limits, LTVs and liquidation thresholds, fees, the withdrawal cap, the rate curve and the price feed.',
    acts: 'Records each change with before and after, alerts followers once a day.',
  },
  {
    key: 'exit',
    label: 'Exit',
    every: 'Every minute for lending, every 30 minutes for swaps',
    what: 'What can be withdrawn now from a lending reserve, and what selling a staking token on Jupiter loses against its value.',
    acts: 'Warns at 95% borrowed, alerts at 5% withdrawable or a 1% sale loss, lowers the exit part of the score.',
  },
  {
    key: 'peg',
    label: 'Market price',
    every: 'Every minute',
    what: "A staking token's market price (CoinGecko) against the SOL behind it.",
    acts: 'Watch from 0.5% under, below from 1% under, shown on the route.',
  },
  {
    key: 'pools',
    label: 'Trading pools',
    every: 'Every 30 minutes',
    what: "A staking token's DEX pools against SOL and dollars, against the day's high.",
    acts: "Alerts when they hold 35% less than the day's high.",
  },
  {
    key: 'incidents',
    label: 'Incidents',
    every: 'Every day, and at once from the admin',
    what: "DefiLlama's hacks list for the protocol and its team, and incidents flagged in the admin.",
    acts: 'Up to 25 points off the score, named on the route.',
  },
  {
    key: 'sends',
    label: 'Builds and sends',
    every: 'Every transaction',
    what: "Every quote, build and send Hermes made for the route today that failed, and why.",
    acts: 'Counted in Data health. Repeated failures change how Hermes sends (the send plan).',
  },
];

export interface CheckResult {
  key: CheckKey;
  status: CheckStatus;
  detail: string;
}

export interface RouteIntel {
  id: string;
  name: string;
  protocol: string;
  token: string;
  category: string;
  status: CheckStatus; // the worst of its checks
  listing: string; // live, paused or delisted by the admin, or paused by the watch
  checks: CheckResult[]; // the checks that apply to it
  depends: Dependency[]; // what it runs on and what it holds or lends against
}

export interface Dependency {
  kind: 'program' | 'value' | 'token' | 'collateral' | 'stake';
  name: string;
  detail: string;
  share: number | null; // of the route, where it has one
  status: CheckStatus;
}

export interface ProtocolIntel {
  protocol: string;
  status: CheckStatus;
  routes: RouteIntel[];
  failing: number; // checks failing across its routes
  watching: number;
  noData: number; // checks not read yet across its routes
}

export interface Report {
  id: number | null;
  subject: string; // a route id, or "sol:<mint>"
  name: string;
  protocol: string | null; // null for a staking token Hermes doesn't route to
  kind: string;
  title: string;
  detail: string;
  reason: string;
  measured: number;
  threshold: number;
  hold: boolean;
  inEpoch: boolean | null;
  open: boolean;
  firstAt: string;
  lastAt: string;
  clearedAt: string | null;
  clearedBy: string | null;
  alertsSent: number;
  webhooksSent: number;
  exposure: (Exposure & { symbol: string })[]; // routes holding or lending against the token, for a value sign
}

export interface IntelReport {
  checks: CheckDef[];
  summary: { protocols: number; routes: number; failing: number; watching: number; ok: number; noData: number; openSigns: number; paused: number };
  protocols: ProtocolIntel[];
  reports: Report[];
  solana: SolanaWatchReport;
  generatedAt: string;
}

const percent = (value: number) => `${(value * 100).toFixed(Math.abs(value) >= 0.1 ? 1 : 2)}%`;
const ago = (ms: number) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} seconds ago` : ms < 90 * 60_000 ? `${Math.round(ms / 60_000)} minutes ago` : `${Math.round(ms / 3_600_000)} hours ago`);

function applies(key: CheckKey, config: RouteConfig, hasValue: boolean): boolean {
  const staking = config.category === 'liquid-staking';
  switch (key) {
    case 'value':
      return hasValue;
    case 'collateral':
      return isLendingRoute(config);
    case 'backing':
      return backingApplies(config);
    case 'peg':
    case 'pools':
      return staking;
    default:
      return true;
  }
}

async function routeChecks(
  row: AdminRoute,
  context: {
    pegs: Map<string, PegToken>;
    drains: Set<string>;
    failures: Map<string, { count: number; reason: string; stage: string }>;
    records: Map<string, string[]>;
    solana: SolanaWatchReport;
  }
): Promise<RouteIntel> {
  const config = getRoute(row.id)!;
  const route = row.route;
  const rate = await getRate(config.source).catch(() => undefined);
  const watch = watchState(row.id);
  const checks: CheckResult[] = [];
  const add = (key: CheckKey, status: CheckStatus, detail: string) => {
    if (applies(key, config, rate?.tokenValue !== undefined)) checks.push({ key, status, detail });
  };
  const event = (kinds: string[]) => watch.events.filter((e) => kinds.includes(e.kind));

  // Live rate
  if (!route) add('rate', 'failing', "No live rate: Hermes's read of its source is failing, so the route is off the site.");
  else if (row.suspect) add('rate', 'watching', `Today's APY ${percent(route.apy)} is far from its 24-hour median${row.median !== null ? ` of ${percent(row.median)}` : ''}: hidden until it settles.`);
  else if (row.rateAgeMs !== null && row.rateAgeMs > 15 * 60_000) add('rate', 'watching', `Last read ${ago(row.rateAgeMs)} from ${route.source}.`);
  else add('rate', 'ok', `${percent(route.apy)} APY, read ${ago(row.rateAgeMs ?? 0)} from ${route.source}.`);

  // Value and deposits running
  const stakePool = config.source.kind === 'stake-pool';
  const fast = stakePool || config.source.kind === 'marinade' || config.source.kind === 'infinity';
  const value = event(['value-jump', 'value-fall']);
  if (value.length) add('value', value.some((e) => e.hold) ? 'failing' : 'watching', value.map((e) => e.title).join('. '));
  else add('value', 'ok', fast ? `Read on chain every ${Math.round(FAST_MS() / 1000)} seconds. No move past its line.` : 'Read every minute. No move past its line.');
  const outflow = event(['fast-outflow']);
  if (outflow.length) add('outflow', 'failing', outflow.map((e) => e.title).join('. '));
  else add('outflow', 'ok', 'No fall of 10% or more within 30 minutes.');

  // Collateral
  if (isLendingRoute(config)) {
    const collateral = routeCollateral(row.id);
    const flagged = event(['collateral']);
    const small = collateral?.items.filter((item) => item.flag) ?? [];
    if (flagged.length) add('collateral', flagged.some((e) => e.hold) ? 'failing' : 'watching', flagged.map((e) => e.title).join('. '));
    else if (small.length) add('collateral', 'watching', `${small.map((item) => `${item.symbol} (${percent(item.share)})`).join(', ')} flagged, under the alert line.`);
    else if (!collateral) add('collateral', 'no-data', 'Not read in 30 minutes.');
    else add('collateral', 'ok', `${collateral.kinds} kinds, ${collateral.protocol}'s prices against the market: none off.`);
  }

  // Exposure to staking tokens anywhere on Solana
  const exposed = event(['exposure']);
  const recorded = context.records.get(row.id) ?? [];
  if (exposed.length) add('exposure', exposed.some((e) => e.hold) ? 'failing' : 'watching', exposed.map((e) => e.title).join('. '));
  else if (recorded.length) add('exposure', 'watching', `${recorded.join('. ')}. Under the alert line.`);
  else
    add(
      'exposure',
      'ok',
      config.source.kind === 'infinity'
        ? `Every token Infinity holds, read every ${Math.round(FAST_MS() / 1000)} seconds. None moved.`
        : isLendingRoute(config)
          ? `Every staking token posted as collateral, read every ${Math.round(FAST_MS() / 1000)} seconds. None moved.`
          : 'Holds stake only, no other token.'
    );

  // The programs it runs on
  const programs = routePrograms(config);
  const report = context.solana;
  const marks = new Map(report.code.map((c) => [c.program, c]));
  const changed = openWatchEvents().filter((e) => e.kind === 'program' && programs.includes(e.routeId.slice(PROGRAM_PREFIX.length)));
  const unread = programs.filter((p) => !marks.get(p)?.slot);
  if (changed.length) add('code', 'watching', changed.map((e) => e.title).join('. '));
  else if (unread.length === programs.length) add('code', 'no-data', 'Not read yet.');
  else add('code', 'ok', `${programs.length} ${programs.length === 1 ? 'program' : 'programs'}, none changed in a day.`);

  // Backing and terms
  const backing = route?.market?.backing ?? null;
  if (!backing) add('backing', 'no-data', 'Not read yet.');
  else add('backing', backing.status === 'ok' ? 'ok' : backing.status === 'waiting' ? 'watching' : 'failing', backing.detail);
  if (!route?.market) add('terms', 'no-data', 'Not read in a day.');
  else {
    const changes = await changesSince(config, new Date(Date.now() - 24 * 3_600_000)).catch(() => null);
    if (changes === null) add('terms', 'no-data', 'Change record not read.');
    else if (changes.length) add('terms', 'watching', `${changes.length} ${changes.length === 1 ? 'change' : 'changes'} in a day: ${changes.slice(0, 3).map((c) => `${c.label} ${c.before} → ${c.after}`).join(', ')}.`);
    else add('terms', 'ok', 'No change in a day.');
  }

  // Exit
  if (config.category === 'liquid-staking') {
    const cost = route?.exitCost ?? null;
    if (cost === null) add('exit', 'no-data', 'Swap depth not read yet.');
    else add('exit', cost >= 0.01 ? 'failing' : cost >= 0.005 ? 'watching' : 'ok', `Selling 10 tokens on Jupiter loses ${percent(cost)} against their value.`);
  } else if (route?.withdrawable !== null && route?.withdrawable !== undefined) {
    const free = route.withdrawable;
    add('exit', free <= 0.05 ? 'failing' : free <= 0.15 ? 'watching' : 'ok', `${percent(free)} of the reserve can be withdrawn now${route.utilization !== null ? `, ${percent(route.utilization)} borrowed` : ''}.`);
  } else if (route) add('exit', 'ok', 'Withdrawals at face value.');
  else add('exit', 'no-data', 'Not read.');

  // Market price and pools (staking tokens)
  const peg = context.pegs.get(row.id);
  if (!peg) add('peg', 'no-data', 'No market price read.');
  else if (peg.state === 'below') add('peg', 'failing', `Trades ${percent(-(peg.gap ?? 0))} under its value (CoinGecko).`);
  else if (peg.state === 'watch') add('peg', 'watching', `Trades ${percent(-(peg.gap ?? 0))} under its value (CoinGecko).`);
  else if (peg.state === 'stale' || peg.state === 'unknown') add('peg', 'no-data', 'CoinGecko has no fresh price.');
  else add('peg', 'ok', peg.gap !== null ? `Within ${percent(Math.abs(peg.gap))} of its value (CoinGecko).` : 'At its value.');
  add('pools', context.drains.has(row.id) ? 'failing' : 'ok', context.drains.has(row.id) ? "Its trading pools hold 35% or more less than the day's high." : 'No pool draining.');

  // Incidents
  const incident = route?.safety?.deductions.find((d) => d.key === 'incident');
  if (row.control.value.incident) add('incidents', 'failing', `Flagged in the admin: ${row.control.value.incident.note}`);
  else if (incident && incident.points < 0) add('incidents', 'watching', incident.detail);
  else if (route?.safety) add('incidents', 'ok', "None in DefiLlama's hacks list or flagged in the admin.");
  else add('incidents', 'no-data', 'Not scored yet.');

  // Builds and sends today
  const failed = context.failures.get(row.id);
  if (failed && failed.count > 0) add('sends', failed.count >= 5 ? 'failing' : 'watching', `${failed.count} failed today, most at ${failed.stage}: ${failed.reason}.`);
  else add('sends', 'ok', 'None failed today.');

  const control = row.control.value;
  const listing = control.status !== 'live' ? `${control.status} by the admin` : watch.held ? `paused by the watch: ${watch.hold?.reason}` : route ? 'live' : 'off the site';
  // What it runs on and what it holds or lends against
  const depends: Dependency[] = [];
  for (const program of programs) {
    const mark = marks.get(program);
    const event = changed.find((e) => e.routeId === `${PROGRAM_PREFIX}${program}`);
    depends.push({
      kind: 'program',
      name: programName(program),
      detail: event ? event.title : mark?.slot ? `Last deployed at slot ${mark.slot.toLocaleString('en-US')}. ${mark.authority ? `Upgradeable by ${mark.authority.slice(0, 4)}…${mark.authority.slice(-4)}` : 'No one can upgrade it'}.` : 'Not read yet.',
      share: null,
      status: event ? 'watching' : mark?.slot ? 'ok' : 'no-data',
    });
  }
  depends.push({
    kind: 'value',
    name: route?.receipt ?? `${row.name}'s share`,
    detail: fast ? `Its value, read on chain every ${Math.round(FAST_MS() / 1000)} seconds.` : 'Its value, read every minute.',
    share: null,
    status: value.length ? (value.some((e) => e.hold) ? 'failing' : 'watching') : 'ok',
  });
  if (config.category === 'liquid-staking' && config.source.kind !== 'infinity') {
    depends.push({ kind: 'stake', name: 'Validator stake', detail: 'Native stake across its validators, checked against what holders are owed (Backing).', share: null, status: backing ? (backing.status === 'ok' ? 'ok' : 'watching') : 'no-data' });
  }
  if (config.source.kind === 'infinity') {
    const held = [...infinityBasket()].sort((a, b) => b[1].share - a[1].share);
    for (const [mint, entry] of held.slice(0, 8)) {
      depends.push({ kind: 'token', name: symbolOf(mint), detail: entry.inputEnabled ? 'Held, and Infinity still takes it in.' : 'Held. Infinity no longer takes it in.', share: entry.share, status: 'ok' });
    }
    if (held.length > 8) depends.push({ kind: 'token', name: `${held.length - 8} more tokens`, detail: `Each read every ${Math.round(FAST_MS() / 1000)} seconds.`, share: held.slice(8).reduce((n, [, e]) => n + e.share, 0), status: 'ok' });
  }
  if (isLendingRoute(config)) {
    const collateral = routeCollateral(row.id);
    for (const item of collateral?.items.slice(0, 8) ?? []) {
      depends.push({ kind: 'collateral', name: item.symbol, detail: item.flag ?? `Posted where it can back the route's loans, valued by ${collateral!.protocol}.`, share: item.share, status: item.flag ? 'watching' : 'ok' });
    }
    if (collateral && collateral.kinds > 8) depends.push({ kind: 'collateral', name: `${collateral.kinds - 8} more kinds`, detail: 'Priced every minute.', share: null, status: 'ok' });
  }

  return { id: row.id, name: row.name, protocol: row.protocol, token: row.token, category: row.category, status: worst(checks.map((c) => c.status)), listing, checks, depends };
}

async function deliveries(): Promise<{ alerts: { routeId: string; kind: string; at: number }[]; webhooks: { routeId: string; kind: string; at: number }[] }> {
  if (!pool || !(await dbReady())) return { alerts: [], webhooks: [] };
  const read = (sql: string) =>
    pool!
      .query(sql)
      .then((result) => result.rows.map((row) => ({ routeId: row.route_id as string, kind: row.kind as string, at: new Date(row.sent_at).getTime() })))
      .catch((error) => {
        logger.warn(`Intelligence: deliveries not read: ${error instanceof Error ? error.message : error}`);
        return [];
      });
  const [alerts, webhooks] = await Promise.all([
    read(`select route_id, kind, sent_at from alert_log where sent_at > now() - interval '31 days' and kind in ('value-jump', 'value-fall', 'fast-outflow', 'collateral', 'exposure')`),
    read(`select route_id, kind, sent_at from api_webhook_log where sent_at > now() - interval '31 days' and kind in ('watch.flagged', 'collateral.flagged')`),
  ]);
  return { alerts, webhooks };
}

/**
 * The whole report, for the admin's Intelligence page
 */
export async function intelReport(): Promise<IntelReport> {
  const [rows, pegs, failures, watch, sent] = await Promise.all([
    adminRoutes(),
    pegList().catch(() => null),
    usageFailures(1).catch(() => []),
    watchReport(),
    deliveries(),
  ]);
  const pegMap = new Map<string, PegToken>((pegs?.tokens ?? []).map((token) => [token.id, token]));
  const drains = new Set(liquidityDrains().map((drain) => drain.routeId));
  const failureMap = new Map<string, { count: number; reason: string; stage: string }>();
  for (const failure of failures) {
    const found = failureMap.get(failure.routeId);
    if (!found) failureMap.set(failure.routeId, { count: failure.count, reason: failure.reason, stage: failure.stage });
    else found.count += failure.count;
  }
  // Exposure under the alert line, from every open value sign
  const records = new Map<string, string[]>();
  for (const event of openValueEvents()) {
    const mint = event.routeId.startsWith(SOLANA_PREFIX) ? event.routeId.slice(SOLANA_PREFIX.length) : getRoute(event.routeId)?.receipt?.mint;
    if (!mint) continue;
    for (const exposure of exposureOf(mint, event, event.routeId.startsWith(SOLANA_PREFIX) ? null : event.routeId)) {
      if (exposure.action !== 'record') continue;
      const list = records.get(exposure.routeId) ?? [];
      list.push(`${event.title}: ${percent(exposure.share)} of ${exposure.name}`);
      records.set(exposure.routeId, list);
    }
  }

  const solana = solanaWatchReport();
  const routeIntel = await Promise.all(rows.map((row) => routeChecks(row, { pegs: pegMap, drains, failures: failureMap, records, solana })));
  const protocols = new Map<string, RouteIntel[]>();
  for (const route of routeIntel) protocols.set(route.protocol, [...(protocols.get(route.protocol) ?? []), route]);
  const protocolIntel: ProtocolIntel[] = [...protocols.entries()]
    .map(([protocol, routes]) => ({
      protocol,
      status: worst(routes.map((r) => r.status)),
      routes,
      failing: routes.reduce((n, r) => n + r.checks.filter((c) => c.status === 'failing').length, 0),
      watching: routes.reduce((n, r) => n + r.checks.filter((c) => c.status === 'watching').length, 0),
      noData: routes.reduce((n, r) => n + r.checks.filter((c) => c.status === 'no-data').length, 0),
    }))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.failing - a.failing || b.watching - a.watching);

  const reports = reportsFrom(watch, sent);
  const allChecks = routeIntel.flatMap((r) => r.checks);
  return {
    checks: CHECKS,
    summary: {
      protocols: protocolIntel.length,
      routes: routeIntel.length,
      failing: allChecks.filter((c) => c.status === 'failing').length,
      watching: allChecks.filter((c) => c.status === 'watching').length,
      ok: allChecks.filter((c) => c.status === 'ok').length,
      noData: allChecks.filter((c) => c.status === 'no-data').length,
      openSigns: reports.filter((r) => r.open).length,
      paused: watch.holds.length,
    },
    protocols: protocolIntel,
    reports,
    solana,
    generatedAt: new Date().toISOString(),
  };
}

function reportsFrom(watch: WatchReport, sent: Awaited<ReturnType<typeof deliveries>>): Report[] {
  const now = Date.now();
  return watch.events.map((event) => {
    const first = Date.parse(event.firstAt);
    const lastAt = Date.parse(event.lastAt);
    const end = (event.clearedAt ? Date.parse(event.clearedAt) : lastAt) + 15 * 60_000;
    const within = (row: { routeId: string; at: number }) => row.routeId === event.routeId && row.at >= first && row.at <= end;
    const closesAfter = event.kind === 'collateral' ? 3_600_000 : 24 * 3_600_000;
    const open = !event.clearedAt && now - lastAt < closesAfter;
    const sol = event.routeId.startsWith(SOLANA_PREFIX);
    const mint = sol ? event.routeId.slice(SOLANA_PREFIX.length) : getRoute(event.routeId)?.receipt?.mint ?? null;
    const valueSign = event.kind === 'value-jump' || event.kind === 'value-fall';
    return {
      id: event.id,
      subject: event.routeId,
      name: sol ? symbolOf(mint!) : subjectName(event.routeId),
      protocol: sol ? null : getRoute(event.routeId)?.protocol ?? null,
      kind: event.kind,
      title: event.title,
      detail: event.detail,
      reason: event.reason,
      measured: event.measured,
      threshold: event.threshold,
      hold: event.hold,
      inEpoch: event.inEpoch ?? null,
      open,
      firstAt: event.firstAt,
      lastAt: event.lastAt,
      clearedAt: event.clearedAt,
      clearedBy: event.clearedBy,
      alertsSent: sent.alerts.filter((row) => within(row) && row.kind === event.kind).length,
      webhooksSent: sent.webhooks.filter((row) => within(row) && row.kind === (event.kind === 'collateral' ? 'collateral.flagged' : 'watch.flagged')).length,
      exposure:
        valueSign && mint
          ? exposureOf(mint, { kind: event.kind, inEpoch: event.inEpoch }, sol ? null : event.routeId).map((e) => ({ ...e, symbol: symbolOf(mint) }))
          : [],
    };
  });
}
