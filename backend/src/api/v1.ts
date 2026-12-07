import { Router, Request, Response, NextFunction } from 'express';
import { timingSafeEqual } from 'crypto';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { logger } from '../utils/logger';
import { solanaNetwork } from '../config/runtime';
import { InputToken, TOKENS, TOKENS_OFF_SITE, getRoute } from '../registry/routes';
import { getYieldRoutes, YieldRoute } from '../services/yields';
import { HISTORY_RANGES, HistoryRange, routeHistory } from '../services/history';
import { marketChanges, marketTrackedSince } from '../services/market';
import { globalControls } from '../services/controls';
import { fillStats } from '../services/fills';
import { fitsLearned } from '../services/fuse';
import { OPENAPI } from './v1-openapi';

/**
 * PUBLIC API v1
 * Hermes's judgement for other apps (owner, 7 Dec 2026: "we have to make Hermes really really intelligent"): every
 * live route with its rate, Safety Score part by part, market terms, backing check, exit cost and swap depth, what
 * Hermes's own swaps really filled at, and the Match ranking. Read only: nothing here builds a transaction or reads a
 * wallet. Every number carries its source and when it was read.
 *
 * Open to any site (CORS *, no credentials). Without a key: 60 requests a minute per client. A partner key
 * (`x-api-key`, listed in PUBLIC_API_KEYS as name:key pairs on Render) gets 600 a minute of its own.
 */

const SITE = 'https://www.hermesagg.xyz';
const KEYLESS_PER_MINUTE = Number(process.env.PUBLIC_API_PER_MINUTE || 60);
const KEYED_PER_MINUTE = Number(process.env.PUBLIC_API_KEYED_PER_MINUTE || 600);
// Fills are published only for a pair and size with at least this many landed swaps, so no one trade can be picked out
const MIN_PUBLISHED_FILLS = 5;
const HIGH_UTILIZATION = 0.95;
const MODERATE_MIN_SCORE = 60;

// "partner-a:<key>,partner-b:<key>", each key 16 characters or more: the names tell partners apart in the limiter, keys stay on the server
const KEYS: { name: string; key: Buffer }[] = (process.env.PUBLIC_API_KEYS || '')
  .split(',')
  .map((entry) => entry.trim())
  .filter(Boolean)
  .map((entry) => {
    const at = entry.indexOf(':');
    return { name: entry.slice(0, at), key: Buffer.from(entry.slice(at + 1)) };
  })
  .filter((k) => k.name && k.key.length >= 16);

function partnerOf(req: Request): string | null {
  const given = req.headers['x-api-key'];
  if (typeof given !== 'string' || !given) return null;
  const buf = Buffer.from(given);
  for (const k of KEYS) if (k.key.length === buf.length && timingSafeEqual(k.key, buf)) return k.name;
  return null;
}

function clientKey(req: Request): string {
  const forwarded = req.headers['cf-connecting-ip'];
  const cfip = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return ipKeyGenerator(cfip || req.ip || 'unknown');
}

const fail = (res: Response, status: number, code: string, message: string): void => {
  res.status(status).json({ error: { code, message } });
};

const limiter = rateLimit({
  windowMs: 60_000,
  standardHeaders: true,
  legacyHeaders: false,
  limit: (req: Request) => (partnerOf(req) ? KEYED_PER_MINUTE : KEYLESS_PER_MINUTE),
  keyGenerator: (req: Request) => {
    const partner = partnerOf(req);
    return partner ? `key:${partner}` : clientKey(req);
  },
  skip: (req: Request) => req.method === 'OPTIONS',
  handler: (_req: Request, res: Response) =>
    fail(res, 429, 'rate_limited', `Too many requests. Without a key the limit is ${KEYLESS_PER_MINUTE} a minute.`),
  validate: { keyGeneratorIpFallback: false },
});

const router = Router();
router.use(limiter);
router.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method !== 'GET' && req.method !== 'OPTIONS') return fail(res, 405, 'method_not_allowed', 'The public API is read only.');
  res.set('X-Hermes-Api', 'v1');
  return next();
});

const meta = (extra: Record<string, unknown> = {}) => ({ network: solanaNetwork(), asOf: new Date().toISOString(), ...extra });

// ---------- The public shape of a route ----------

function routeSlug(route: YieldRoute): string {
  const label =
    route.category === 'liquid-staking' && route.receipt
      ? route.receipt
      : route.name.toLowerCase().includes(route.token.toLowerCase())
        ? route.name
        : `${route.name} ${route.token}`;
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const typeOf = (route: YieldRoute) => (route.category === 'liquid-staking' ? 'liquid-staking' : route.curator ? 'lending-vault' : 'lending');

function exitTight(route: YieldRoute): boolean {
  if (typeof route.utilization === 'number') return route.utilization >= HIGH_UTILIZATION;
  return typeof route.withdrawable === 'number' && route.withdrawable <= 1 - HIGH_UTILIZATION;
}

function depositOpen(route: YieldRoute): boolean {
  const controls = globalControls();
  return !!route.deposit && route.status === 'live' && !controls.depositsPaused && !controls.maintenance;
}

function publicRoute(route: YieldRoute, detail = false) {
  return {
    id: route.id,
    slug: routeSlug(route),
    name: route.name,
    protocol: route.protocol,
    type: typeOf(route),
    token: route.token,
    receipt: route.receipt,
    curator: route.curator,
    apy: route.apy,
    apyWindow: route.apyWindow ?? 'today',
    tvlUsd: route.tvl,
    utilization: route.utilization,
    withdrawable: route.withdrawable,
    exitCost: route.exitCost,
    risk: route.risk,
    topRated: route.topRated,
    safety: route.safety
      ? {
          score: route.safety.score,
          parts: route.safety.parts.map(({ key, label, points, max, detail: what, source }) => ({ key, label, points, max, detail: what, source })),
          deductions: route.safety.deductions.map(({ key, label, points, detail: what, source, link }) => ({ key, label, points, detail: what, source, link: link ?? null })),
        }
      : null,
    backing: route.market?.backing ?? null,
    market: route.market ? { terms: route.market.terms, sources: route.market.sources } : null,
    ...(detail ? { depth: route.depth } : {}),
    deposit: {
      status: route.deposit,
      open: depositOpen(route),
      cap: route.depositCap,
      routeStatus: route.status,
      reason: route.statusReason,
    },
    source: route.source,
    updatedAt: route.updatedAt,
    links: {
      app: `${SITE}/app?route=${encodeURIComponent(route.id)}`,
      page: `${SITE}/routes/${routeSlug(route)}`,
      protocol: route.website,
    },
  };
}

function tokenParam(req: Request, res: Response): InputToken | undefined | false {
  if (req.query.token === undefined) return undefined;
  const token = String(req.query.token).toUpperCase();
  if (!(token in TOKENS) || TOKENS_OFF_SITE.has(token as InputToken)) {
    fail(res, 400, 'bad_token', `token must be one of ${Object.keys(TOKENS).filter((t) => !TOKENS_OFF_SITE.has(t as InputToken)).join(', ')}`);
    return false;
  }
  return token as InputToken;
}

const byScore = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy;

async function liveRoute(req: Request, res: Response): Promise<YieldRoute | null> {
  const id = String(req.params.id);
  const routes = await getYieldRoutes();
  const route = routes.find((r) => r.id === id || routeSlug(r) === id);
  if (!route) {
    fail(res, 404, 'not_found', getRoute(id) ? 'This route has no live rate right now, or is off Hermes.' : 'Unknown route.');
    return null;
  }
  return route;
}

const wrap =
  (handler: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response) =>
    handler(req, res).catch((error) => {
      logger.error(`Public API ${req.path} failed: ${error instanceof Error ? error.message : error}`);
      if (!res.headersSent) fail(res, 500, 'internal', 'Something failed on Hermes. Try again shortly.');
    });

// ---------- Endpoints ----------

router.get('/', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    data: {
      name: 'Hermes public API',
      version: '1',
      docs: `${SITE}/docs/api`,
      openapi: '/v1/openapi.json',
      endpoints: [
        'GET /v1/routes',
        'GET /v1/routes/{id}',
        'GET /v1/routes/{id}/history',
        'GET /v1/routes/{id}/changes',
        'GET /v1/protocols',
        'GET /v1/match',
        'GET /v1/swaps/fills',
        'GET /v1/status',
      ],
      limits: { keyless: `${KEYLESS_PER_MINUTE} a minute`, withKey: `${KEYED_PER_MINUTE} a minute` },
    },
    meta: meta(),
  });
});

router.get('/openapi.json', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(OPENAPI);
});

/**
 * GET /v1/routes?token=SOL&topRated=true
 * Every live route, Safety Score first, then APY
 */
router.get(
  '/routes',
  wrap(async (req, res) => {
    const token = tokenParam(req, res);
    if (token === false) return;
    let routes = (await getYieldRoutes(token)).sort(byScore);
    if (req.query.topRated === 'true') routes = routes.filter((r) => r.topRated);
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ data: routes.map((r) => publicRoute(r)), meta: meta({ count: routes.length, topRatedMin: globalControls().scoring.topRatedMin }) });
  })
);

/**
 * GET /v1/routes/{id}: one route by id (jito) or page slug (jitosol), with its swap depth
 */
router.get(
  '/routes/:id',
  wrap(async (req, res) => {
    const route = await liveRoute(req, res);
    if (!route) return;
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ data: publicRoute(route, true), meta: meta() });
  })
);

/**
 * GET /v1/routes/{id}/history?days=7|30|90: Hermes's own readings, every 10 minutes, as medians
 */
router.get(
  '/routes/:id/history',
  wrap(async (req, res) => {
    const route = await liveRoute(req, res);
    if (!route) return;
    const days = Number(req.query.days ?? 30) as HistoryRange;
    if (!HISTORY_RANGES.includes(days)) return fail(res, 400, 'bad_days', `days must be ${HISTORY_RANGES.join(', ')}`);
    const history = await routeHistory(route.id, days);
    if (!history) return fail(res, 503, 'unavailable', 'Rate history is unavailable right now.');
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ data: { routeId: route.id, ...history }, meta: meta({ source: "Hermes's own readings every 10 minutes" }) });
  })
);

/**
 * GET /v1/routes/{id}/changes: every change to the route's market parameters in the last 90 days
 */
router.get(
  '/routes/:id/changes',
  wrap(async (req, res) => {
    const route = await liveRoute(req, res);
    if (!route) return;
    const config = getRoute(route.id)!;
    const [changes, since] = await Promise.all([marketChanges(config), marketTrackedSince(route.id)]);
    if (!changes) return fail(res, 503, 'unavailable', 'The change record is unavailable right now.');
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ data: { routeId: route.id, trackedSince: since, changes }, meta: meta({ sources: route.market?.sources ?? [] }) });
  })
);

/**
 * GET /v1/protocols: each protocol's routes, score range, backing and incidents
 */
router.get(
  '/protocols',
  wrap(async (_req, res) => {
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
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ data, meta: meta({ count: data.length }) });
  })
);

/**
 * GET /v1/match?token=SOL&risk=low|moderate|any&horizon=1m|6m|1y&access=any-day|can-wait&amount=1
 * The app's Match: the routes that fit, ranked by what the amount leaves over the horizon at today's APY once the exit
 * cost is taken off. Ties go to the Safety Score. A liquid staking route whose exit cost hasn't loaded goes last.
 */
router.get(
  '/match',
  wrap(async (req, res) => {
    const token = tokenParam(req, res);
    if (token === false) return;
    if (!token) return fail(res, 400, 'bad_token', 'token is required');
    const risk = String(req.query.risk ?? 'low');
    const horizon = String(req.query.horizon ?? '1y');
    const access = String(req.query.access ?? 'any-day');
    const amount = Number(req.query.amount ?? 1);
    if (!['low', 'moderate', 'any'].includes(risk)) return fail(res, 400, 'bad_risk', 'risk must be low, moderate or any');
    const years = ({ '1m': 1 / 12, '6m': 0.5, '1y': 1 } as Record<string, number>)[horizon];
    if (!years) return fail(res, 400, 'bad_horizon', 'horizon must be 1m, 6m or 1y');
    if (!['any-day', 'can-wait'].includes(access)) return fail(res, 400, 'bad_access', 'access must be any-day or can-wait');
    if (!Number.isFinite(amount) || amount <= 0) return fail(res, 400, 'bad_amount', 'amount must be a positive number');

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
    res.set('Cache-Control', 'public, max-age=30');
    res.json({
      data: ranked.map(({ route, leaves: left }, i) => ({ rank: i + 1, leaves: left, route: publicRoute(route) })),
      meta: meta({
        count: ranked.length,
        query: { token, risk, horizon, access, amount },
        method:
          "What the amount leaves over the horizon at today's APY, the exit cost taken off (a swap back for liquid staking, none for lending). APY is today's rate, not a promise.",
      }),
    });
  })
);

/**
 * GET /v1/swaps/fills: what Hermes's own swaps really filled at against their quotes, over 30 days (Engine IV).
 * Only a pair and size with at least 5 landed swaps is published.
 */
router.get(
  '/swaps/fills',
  wrap(async (_req, res) => {
    const pairs = (await fillStats())
      .filter((p) => p.landed >= MIN_PUBLISHED_FILLS)
      .map(({ pair, size, landed, refused, meanBps, sdBps, p95Bps, slippageBps, via }) => ({ pair, size, landed, refused, meanBps, sdBps, p95Bps, slippageBps, via }));
    res.set('Cache-Control', 'public, max-age=300');
    res.json({
      data: { pairs, fits: fitsLearned() },
      meta: meta({
        windowDays: 30,
        minLanded: MIN_PUBLISHED_FILLS,
        method:
          "Each landed swap Hermes built: what reached the wallet against the quote, in basis points (below zero: more than quoted). slippageBps is what Hermes sets for that pair and size now, null while it uses Jupiter's live estimate.",
      }),
    });
  })
);

/**
 * GET /v1/status: whether deposits are open on Hermes, and the banner
 */
router.get('/status', (_req, res) => {
  const controls = globalControls();
  res.set('Cache-Control', 'public, max-age=15');
  res.json({
    data: {
      deposits: { open: !controls.depositsPaused && !controls.maintenance, reason: controls.depositsPaused ? controls.pauseReason : null },
      maintenance: controls.maintenance,
      banner: controls.banner,
      topRatedMin: controls.scoring.topRatedMin,
    },
    meta: meta(),
  });
});

router.use((_req: Request, res: Response) => fail(res, 404, 'not_found', 'No such endpoint. See /v1 for the list.'));

export default router;
