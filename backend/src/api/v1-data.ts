import { solanaNetwork } from '../config/runtime';
import { InputToken, TOKENS, TOKENS_OFF_SITE, getRoute } from '../registry/routes';
import { getYieldRoutes, YieldRoute } from '../services/yields';
import { HISTORY_RANGES, HistoryRange, routeHistory } from '../services/history';
import { marketChanges, marketTrackedSince } from '../services/market';
import { globalControls } from '../services/controls';
import { fillStats } from '../services/fills';
import { fitsLearned } from '../services/fuse';
import { methodology, scoreMethodMeta } from './v1-method';
import { healthNow, uptimeRecord } from '../services/uptime';
import { BASE58, exitTight, mintsOf, publicRoute, routeSlug } from './v1-shape';
import { exposureOf, solanaWatchReport, STAKE_POOL_PROGRAMS, symbolOf } from '../services/solana-watch';
import { openValueEvents, SOLANA_PREFIX } from '../services/watch';

/**
 * The public API's answers, shared by the REST endpoints (api/v1.ts) and the MCP server (api/mcp.ts), so an agent and
 * an app read the same numbers. Each function takes plain values, checks them, and returns { data, meta } or throws
 * ApiFail with the status, code and message the REST endpoint sends.
 */

export class ApiFail extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export interface Answer<T = unknown> {
  data: T;
  meta: Record<string, unknown>;
}

// Fills are published only for a pair and size with at least this many landed swaps, so no one trade can be picked out
const MIN_PUBLISHED_FILLS = 5;
const MODERATE_MIN_SCORE = 60;

// scoreMethod: the score's method version and a hash of its live settings. Two scores compare only while both match.
export const meta = (extra: Record<string, unknown> = {}) => ({
  network: solanaNetwork(),
  asOf: new Date().toISOString(),
  scoreMethod: scoreMethodMeta(),
  ...extra,
});

export const siteTokens = () => Object.keys(TOKENS).filter((t) => !TOKENS_OFF_SITE.has(t as InputToken));

/** A token as given (any case), or undefined when none was given */
export function parseToken(value: unknown): InputToken | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const token = String(value).toUpperCase();
  if (!(token in TOKENS) || TOKENS_OFF_SITE.has(token as InputToken)) throw new ApiFail(400, 'bad_token', `token must be one of ${siteTokens().join(', ')}`);
  return token as InputToken;
}

export const byScore = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy;

// A route by its id (jito), its page's slug (jitosol) or the mint of the token it gives (JitoSOL's mint)
export const routeMatches = (r: YieldRoute, id: string) => r.id === id || routeSlug(r) === id || (BASE58.test(id) && mintsOf(r).receiptMint === id);

export async function findLiveRoute(id: string): Promise<YieldRoute> {
  const route = (await getYieldRoutes()).find((r) => routeMatches(r, id));
  if (!route) throw new ApiFail(404, 'not_found', getRoute(id) ? 'This route has no live rate right now, or is off Hermes.' : 'Unknown route.');
  return route;
}

/** Every live route, Safety Score first, then APY */
export async function routesAnswer(params: { token?: unknown; topRated?: boolean; mint?: unknown }): Promise<Answer<YieldRoute[]>> {
  const token = parseToken(params.token);
  const mint = params.mint === undefined || params.mint === null || params.mint === '' ? undefined : String(params.mint);
  if (mint !== undefined && !BASE58.test(mint)) throw new ApiFail(400, 'bad_mint', 'mint must be a Solana token address');
  let routes = (await getYieldRoutes(token)).sort(byScore);
  if (params.topRated) routes = routes.filter((r) => r.topRated);
  // A deposit token's mint (USDC) lists every route for it; a staking or jl token's mint, the one route that gives it
  if (mint) routes = routes.filter((r) => mintsOf(r).mint === mint || mintsOf(r).receiptMint === mint);
  return { data: routes, meta: meta({ count: routes.length, topRatedMin: globalControls().scoring.topRatedMin }) };
}

/** One route with its swap depth */
export async function routeAnswer(id: string) {
  return { data: publicRoute(await findLiveRoute(id), true), meta: meta() };
}

/** Hermes's own readings: APY, TVL and deposits as each bin's median, the Safety Score as its lowest */
export async function historyAnswer(id: string, daysGiven: unknown) {
  const route = await findLiveRoute(id);
  const days = Number(daysGiven ?? 30) as HistoryRange;
  if (!HISTORY_RANGES.includes(days)) throw new ApiFail(400, 'bad_days', `days must be ${HISTORY_RANGES.join(', ')}`);
  const history = await routeHistory(route.id, days);
  if (!history) throw new ApiFail(503, 'unavailable', 'Rate history is unavailable right now.');
  return { data: { routeId: route.id, ...history }, meta: meta({ source: "Hermes's own readings every 10 minutes" }) };
}

/** Every change to the route's market parameters in the last 90 days */
export async function changesAnswer(id: string) {
  const route = await findLiveRoute(id);
  const config = getRoute(route.id)!;
  const [changes, since] = await Promise.all([marketChanges(config), marketTrackedSince(route.id)]);
  if (!changes) throw new ApiFail(503, 'unavailable', 'The change record is unavailable right now.');
  return { data: { routeId: route.id, trackedSince: since, changes }, meta: meta({ sources: route.market?.sources ?? [] }) };
}

/** Each protocol's routes, score range, worst backing check and incidents */
export async function protocolsAnswer() {
  const routes = await getYieldRoutes();
  const groups = new Map<string, YieldRoute[]>();
  for (const r of routes) groups.set(r.protocol, [...(groups.get(r.protocol) ?? []), r]);
  const order = { loss: 3, short: 2, waiting: 1, ok: 0 } as const;
  const data = [...groups.entries()].map(([protocol, list]) => {
    const scores = list.map((r) => r.safety?.score).filter((s): s is number => typeof s === 'number');
    const backings = list.map((r) => r.market?.backing).filter((b): b is NonNullable<typeof b> => !!b);
    const worst = backings.sort((a, b) => order[b.status] - order[a.status])[0] ?? null;
    const incidents = new Map<string, { label: string; points: number; detail: string; source: string; link: string | null }>();
    for (const r of list)
      for (const d of r.safety?.deductions ?? [])
        if (d.key === 'incident' && d.points < 0) incidents.set(d.detail, { label: d.label, points: d.points, detail: d.detail, source: d.source, link: d.link ?? null });
    return {
      protocol,
      website: list[0].website,
      routes: list.sort(byScore).map((r) => ({ id: r.id, name: r.name, token: r.token, score: r.safety?.score ?? null, topRated: r.topRated, apy: r.apy })),
      tvlUsd: list.reduce((sum, r) => sum + r.tvl, 0),
      score: scores.length ? { min: Math.min(...scores), max: Math.max(...scores) } : null,
      backing: worst,
      incidents: [...incidents.values()],
    };
  });
  data.sort((a, b) => (b.score?.min ?? -1) - (a.score?.min ?? -1));
  return { data, meta: meta({ count: data.length }) };
}

export interface MatchQuery {
  token?: unknown;
  risk?: unknown;
  horizon?: unknown;
  access?: unknown;
  amount?: unknown;
}

/**
 * The app's Match: the routes that fit, ranked by what the amount leaves over the horizon at today's APY once the exit
 * cost is taken off. Ties go to the Safety Score. A liquid staking route whose exit cost hasn't loaded goes last.
 */
export async function matchAnswer(q: MatchQuery): Promise<Answer<{ rank: number; leaves: number | null; route: YieldRoute }[]>> {
  const token = parseToken(q.token);
  if (!token) throw new ApiFail(400, 'bad_token', 'token is required');
  const risk = String(q.risk ?? 'low');
  const horizon = String(q.horizon ?? '1y');
  const access = String(q.access ?? 'any-day');
  const amount = Number(q.amount ?? 1);
  if (!['low', 'moderate', 'any'].includes(risk)) throw new ApiFail(400, 'bad_risk', 'risk must be low, moderate or any');
  const years = ({ '1m': 1 / 12, '6m': 0.5, '1y': 1 } as Record<string, number>)[horizon];
  if (!years) throw new ApiFail(400, 'bad_horizon', 'horizon must be 1m, 6m or 1y');
  if (!['any-day', 'can-wait'].includes(access)) throw new ApiFail(400, 'bad_access', 'access must be any-day or can-wait');
  if (!Number.isFinite(amount) || amount <= 0) throw new ApiFail(400, 'bad_amount', 'amount must be a positive number');

  const fits = (r: YieldRoute) =>
    (access === 'can-wait' || !exitTight(r)) &&
    (risk === 'any' || (risk === 'low' ? r.topRated : !!r.safety && r.safety.score >= MODERATE_MIN_SCORE && r.risk !== 'high'));
  const leaves = (r: YieldRoute) =>
    r.category === 'liquid-staking' && r.exitCost == null ? null : amount * (1 + r.apy) ** years * (1 - (r.exitCost ?? 0)) - amount;
  const ranked = (await getYieldRoutes(token))
    .filter(fits)
    .map((r) => ({ route: r, leaves: leaves(r) }))
    .sort((a, b) =>
      a.leaves === null || b.leaves === null
        ? (a.leaves === null ? 1 : 0) - (b.leaves === null ? 1 : 0) || (b.route.safety?.score ?? -1) - (a.route.safety?.score ?? -1)
        : b.leaves - a.leaves || (b.route.safety?.score ?? -1) - (a.route.safety?.score ?? -1)
    );
  return {
    data: ranked.map(({ route, leaves: left }, i) => ({ rank: i + 1, leaves: left, route })),
    meta: meta({
      count: ranked.length,
      query: { token, risk, horizon, access, amount },
      method:
        "What the amount leaves over the horizon at today's APY, the exit cost taken off (a swap back for liquid staking, none for lending). APY is today's rate, not a promise.",
    }),
  };
}

/** What Hermes's own swaps really filled at against their quotes, over 30 days (Engine IV) */
export async function fillsAnswer() {
  const pairs = (await fillStats())
    .filter((p) => p.landed >= MIN_PUBLISHED_FILLS)
    .map(({ pair, size, landed, refused, meanBps, sdBps, p95Bps, slippageBps, via }) => ({ pair, size, landed, refused, meanBps, sdBps, p95Bps, slippageBps, via }));
  return {
    data: { pairs, fits: fitsLearned() },
    meta: meta({
      windowDays: 30,
      minLanded: MIN_PUBLISHED_FILLS,
      method:
        "Each landed swap Hermes built: what reached the wallet against the quote, in basis points (below zero: more than quoted). slippageBps is what Hermes sets for that pair and size now, null while it uses Jupiter's live estimate.",
    }),
  };
}

/** Whether deposits are open on Hermes, and the banner */
export function statusAnswer() {
  const controls = globalControls();
  return {
    data: {
      deposits: { open: !controls.depositsPaused && !controls.maintenance, reason: controls.depositsPaused ? controls.pauseReason : null },
      maintenance: controls.maintenance,
      banner: controls.banner,
      topRatedMin: controls.scoring.topRatedMin,
    },
    meta: meta(),
  };
}

/** How the Safety Score is worked out today, the live settings, and every change to the method */
export function methodologyAnswer() {
  return { data: methodology(), meta: meta() };
}

/**
 * Whether Hermes is working right now, and its uptime from its own record: a mark every 5 minutes the API ran, with
 * how many listed routes had a live rate and whether deposits were open. uptime is null while the record can't be read.
 */
export async function healthAnswer() {
  const [now, uptime] = await Promise.all([healthNow(), uptimeRecord().catch(() => null)]);
  return {
    data: { ...now, uptime },
    meta: meta({
      method:
        "Hermes's own record: the API marks every 5 minutes it runs, with how many listed routes had a live rate and whether deposits were open. A slot with no mark counts as down, with no live rate and deposits closed. Days are UTC. The slot under way isn't counted yet.",
    }),
  };
}

/**
 * The Solana-wide watch (services/solana-watch.ts, 12 Dec 2026, after Hylo): every staking token over 1,000 SOL, every
 * token Sanctum Infinity holds and every collateral token behind a lending route, read from its stake pool every 15
 * seconds. Open signs (a value jump or fall past its line, in the last day) with the Hermes routes exposed to each, and
 * with tokens=true every token watched and its last reading. All of it read on chain by Hermes.
 */
export function watchAnswer(params: { tokens?: unknown }) {
  const report = solanaWatchReport();
  const withTokens = params.tokens === true || params.tokens === 'true' || params.tokens === '1';
  const signs = openValueEvents().map((event) => {
    const sol = event.routeId.startsWith(SOLANA_PREFIX);
    const route = sol ? undefined : getRoute(event.routeId);
    const mint = sol ? event.routeId.slice(SOLANA_PREFIX.length) : (route?.receipt?.mint ?? null);
    return {
      token: mint ? symbolOf(mint) : (route?.name ?? event.routeId),
      mint,
      route: route?.id ?? null,
      kind: event.kind as 'value-jump' | 'value-fall',
      title: event.title,
      detail: event.detail,
      move: event.measured,
      threshold: event.threshold,
      inEpoch: event.inEpoch ?? null,
      depositsPaused: !sol && event.hold,
      since: new Date(event.firstAt).toISOString(),
      lastSeen: new Date(event.lastAt).toISOString(),
      exposure: mint
        ? exposureOf(mint, event, route?.id ?? null).map((e) => ({ route: e.routeId, name: e.name, how: e.how, share: e.share, action: e.action }))
        : [],
    };
  });
  return {
    data: {
      everySeconds: Math.round(report.everyMs / 1000),
      minSol: report.minSol,
      watched: report.watched,
      programs: report.programs.map((p) => ({ program: p.program, name: p.name, pools: p.pools, watched: p.watched })),
      lastRead: report.lastPass && !report.lastPass.error ? report.lastPass.at : null,
      signs,
      tokens: withTokens
        ? report.pools.map((p) => ({
            symbol: p.symbol,
            mint: p.mint,
            pool: p.address,
            program: STAKE_POOL_PROGRAMS[p.program] ?? p.program,
            sol: p.sol,
            value: p.value,
            epoch: p.epoch,
            readAt: p.readAt,
            infinityShare: p.infinityShare,
            route: p.routeId,
          }))
        : null,
    },
    meta: meta({
      method:
        "Every stake pool of the SPL, Sanctum multi-validator and Sanctum single-validator programs, listed every hour; those with 1,000 SOL or more, Hermes's routes, every token Sanctum Infinity holds and every collateral token behind a lending route are read every 15 seconds. A sign: the value (SOL per token) rising 0.25% or more between two readings (plus twice each crossed epoch's staking), or falling 0.05% or more and holding at the next reading. A staking token's value moves only when its pool counts a new epoch, so a move inside one epoch is the signature of the Hylo exploit of 11 Dec 2026.",
    }),
  };
}
