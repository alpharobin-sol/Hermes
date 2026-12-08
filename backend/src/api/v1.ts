import { Router, Request, Response, NextFunction } from 'express';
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
import { methodology, scoreMethodMeta } from './v1-method';
import { badgeSvg, BadgeTone } from './v1-badge';
import { BASE58, SITE, exitTight, mintsOf, publicRoute, routeLabel, routeSlug } from './v1-shape';
import { ApiClient, clientForKey, countCall, DEFAULT_KEYED_PER_MINUTE, KEYLESS } from '../services/api-keys';
import { createWebhook, deleteWebhook, EVENT_NAMES, listWebhooks, testWebhook, WEBHOOK_EVENTS, WebhookError, webhooksOn } from '../services/webhooks';

/**
 * PUBLIC API v1
 * Hermes's judgement for other apps (owner, 7 Dec 2026: "we have to make Hermes really really intelligent"): every
 * live route with its rate, Safety Score part by part, market terms, backing check, exit cost and swap depth, what
 * Hermes's own swaps really filled at, and the Match ranking. Read only: nothing here builds a transaction or reads a
 * wallet. Every number carries its source and when it was read.
 *
 * Open to any site (CORS *, no credentials, GET only). Without a key: 60 requests a minute per client. A key
 * (`x-api-key`: made in the admin's API page, or a PUBLIC_API_KEYS name:key pair on Render) gets 600 a minute of its
 * own, or the limit the admin set, and may register webhooks (POST and DELETE under /v1/webhooks, from a server).
 */

const KEYLESS_PER_MINUTE = Number(process.env.PUBLIC_API_PER_MINUTE || 60);
// Fills are published only for a pair and size with at least this many landed swaps, so no one trade can be picked out
const MIN_PUBLISHED_FILLS = 5;
const MODERATE_MIN_SCORE = 60;

function clientKey(req: Request): string {
  const forwarded = req.headers['cf-connecting-ip'];
  const cfip = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return ipKeyGenerator(cfip || req.ip || 'unknown');
}

const fail = (res: Response, status: number, code: string, message: string): void => {
  res.status(status).json({ error: { code, message } });
};

// The key's client, read once per request: an admin key (services/api-keys.ts) or a PUBLIC_API_KEYS pair
const clientOf = (res: Response): ApiClient | null => res.locals.apiClient ?? null;

const limiter = rateLimit({
  windowMs: 60_000,
  standardHeaders: true,
  legacyHeaders: false,
  limit: (_req: Request, res: Response) => clientOf(res)?.perMinute ?? KEYLESS_PER_MINUTE,
  keyGenerator: (req: Request, res: Response) => {
    const client = clientOf(res);
    return client ? `key:${client.id}` : clientKey(req);
  },
  skip: (req: Request) => req.method === 'OPTIONS',
  handler: (_req: Request, res: Response) =>
    fail(
      res,
      429,
      'rate_limited',
      clientOf(res)
        ? `Too many requests. This key's limit is ${clientOf(res)!.perMinute} a minute.`
        : `Too many requests. Without a key the limit is ${KEYLESS_PER_MINUTE} a minute.`
    ),
  validate: { keyGeneratorIpFallback: false },
});

const router = Router();
router.use((req: Request, res: Response, next: NextFunction) => {
  res.locals.apiClient = clientForKey(req.headers['x-api-key']);
  return next();
});
router.use(limiter);
router.use((req: Request, res: Response, next: NextFunction) => {
  // Read only, but for a key's own webhooks
  const writable = req.path === '/webhooks' || req.path.startsWith('/webhooks/');
  if (req.method !== 'GET' && req.method !== 'OPTIONS' && !(writable && (req.method === 'POST' || req.method === 'DELETE')))
    return fail(res, 405, 'method_not_allowed', 'The public API is read only, but for a key\'s webhooks.');
  res.set('X-Hermes-Api', 'v1');
  // Counted per day, client and endpoint once the answer goes: never an IP, a query or the answer
  res.on('finish', () => {
    if (req.method === 'OPTIONS') return;
    const endpoint = req.route?.path ? `${req.method} /v1${req.route.path}` : 'other';
    countCall(clientOf(res)?.id ?? KEYLESS, endpoint);
  });
  return next();
});

// scoreMethod: the score's method version and a hash of its live settings. Two scores compare only while both match.
const meta = (extra: Record<string, unknown> = {}) => ({
  network: solanaNetwork(),
  asOf: new Date().toISOString(),
  scoreMethod: scoreMethodMeta(),
  ...extra,
});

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

// A route by its id (jito), its page's slug (jitosol) or the mint of the token it gives (JitoSOL's mint)
const routeMatches = (r: YieldRoute, id: string) => r.id === id || routeSlug(r) === id || (BASE58.test(id) && mintsOf(r).receiptMint === id);

async function liveRoute(req: Request, res: Response): Promise<YieldRoute | null> {
  const id = String(req.params.id);
  const routes = await getYieldRoutes();
  const route = routes.find((r) => routeMatches(r, id));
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
        'GET /v1/methodology',
        'GET /v1/status',
        'GET /v1/badge/{id}.svg',
        'GET /v1/webhooks/events',
        'GET /v1/webhooks (key)',
        'POST /v1/webhooks (key)',
        'DELETE /v1/webhooks/{id} (key)',
        'POST /v1/webhooks/{id}/test (key)',
      ],
      limits: { keyless: `${KEYLESS_PER_MINUTE} a minute`, withKey: `${DEFAULT_KEYED_PER_MINUTE} a minute` },
    },
    meta: meta(),
  });
});

router.get('/openapi.json', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(OPENAPI);
});

/**
 * GET /v1/routes?token=SOL&topRated=true&mint=<address>
 * Every live route, Safety Score first, then APY
 */
router.get(
  '/routes',
  wrap(async (req, res) => {
    const token = tokenParam(req, res);
    if (token === false) return;
    const mint = req.query.mint === undefined ? undefined : String(req.query.mint);
    if (mint !== undefined && !BASE58.test(mint)) return fail(res, 400, 'bad_mint', 'mint must be a Solana token address');
    let routes = (await getYieldRoutes(token)).sort(byScore);
    if (req.query.topRated === 'true') routes = routes.filter((r) => r.topRated);
    // A deposit token's mint (USDC) lists every route for it; a staking or jl token's mint, the one route that gives it
    if (mint) routes = routes.filter((r) => mintsOf(r).mint === mint || mintsOf(r).receiptMint === mint);
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ data: routes.map((r) => publicRoute(r)), meta: meta({ count: routes.length, topRatedMin: globalControls().scoring.topRatedMin }) });
  })
);

/**
 * GET /v1/routes/{id}: one route by id (jito), page slug (jitosol) or the mint of the token it gives, with its swap depth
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
 * GET /v1/routes/{id}/history?days=7|30|90: Hermes's own readings, every 10 minutes: APY, TVL and deposits as each
 * bin's median, the Safety Score as its lowest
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

/**
 * GET /v1/methodology: how the Safety Score is worked out today, the live settings, and every change to the method
 */
router.get('/methodology', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ data: methodology(), meta: meta() });
});

/**
 * GET /v1/badge/{id}.svg: the route's Safety Score as an SVG for any site, by id, slug or the mint of its token.
 * Always answers with an image (a grey one for an unknown route), the way badge services do, so a page never shows a
 * broken image. Cross-origin, since other sites load it with <img>.
 */
router.get(
  '/badge/:file',
  wrap(async (req, res) => {
    const file = String(req.params.file);
    if (!file.endsWith('.svg')) return fail(res, 404, 'not_found', 'A badge ends in .svg, e.g. /v1/badge/jitosol.svg');
    const id = file.slice(0, -4);
    const route = (await getYieldRoutes()).find((r) => routeMatches(r, id));
    let value = 'unknown route';
    let tone: BadgeTone = 'none';
    let title = 'Hermes Safety Score: unknown route';
    if (route) {
      const name = routeLabel(route);
      if (route.safety) {
        value = String(route.safety.score);
        tone = route.risk;
        title = `Hermes Safety Score for ${name}: ${route.safety.score} out of 100${route.topRated ? ', Top rated' : ''}`;
      } else {
        value = 'not scored';
        title = `Hermes Safety Score for ${name}: not scored yet`;
      }
    } else if (getRoute(id)) {
      value = 'no live rate';
      title = 'Hermes Safety Score: this route has no live rate right now';
    }
    res.set({
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    res.send(badgeSvg(value, tone, title));
  })
);

// ---------- Webhooks, for a key ----------

/** GET /v1/webhooks/events: what a webhook can follow (no key needed) */
router.get('/webhooks/events', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json({
    data: EVENT_NAMES.map((name) => ({ name, when: WEBHOOK_EVENTS[name] })),
    meta: meta({
      signature:
        'Hermes-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with the webhook\'s secret>. Refuse a t more than 5 minutes old.',
      cadence: 'Checked every 10 minutes. Each event goes at most once a day per webhook and route.',
    }),
  });
});

// Webhooks belong to a key: without one they are refused
function keyed(res: Response): ApiClient | null {
  const client = clientOf(res);
  if (!client) {
    fail(res, 401, 'key_required', 'Webhooks need an API key in x-api-key. Ask Hermes for one: see /docs/api.');
    return null;
  }
  if (!webhooksOn()) {
    fail(res, 503, 'unavailable', 'Webhooks are off on this server right now.');
    return null;
  }
  return client;
}

const webhookWrap =
  (handler: (req: Request, res: Response, client: ApiClient) => Promise<unknown>) =>
  (req: Request, res: Response) => {
    const client = keyed(res);
    if (!client) return;
    res.set('Cache-Control', 'no-store');
    handler(req, res, client).catch((error) => {
      if (error instanceof WebhookError) return fail(res, error.status, error.code, error.message);
      logger.error(`Public API ${req.path} failed: ${error instanceof Error ? error.message : error}`);
      if (!res.headersSent) fail(res, 500, 'internal', 'Something failed on Hermes. Try again shortly.');
    });
  };

/** GET /v1/webhooks: this key's webhooks */
router.get(
  '/webhooks',
  webhookWrap(async (_req, res, client) => {
    res.json({ data: await listWebhooks(client.id), meta: meta() });
  })
);

/**
 * POST /v1/webhooks {url, events?, routes?}: a new webhook. events defaults to every event, routes to every route
 * (ids, page slugs or a staking or jl token's mint). The secret is in this answer only: keep it.
 */
router.post(
  '/webhooks',
  webhookWrap(async (req, res, client) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const hook = await createWebhook(client.id, { url: body.url, events: body.events, routes: body.routes });
    res.status(201).json({ data: hook, meta: meta() });
  })
);

/** DELETE /v1/webhooks/{id} */
router.delete(
  '/webhooks/:id',
  webhookWrap(async (req, res, client) => {
    if (!(await deleteWebhook(client.id, String(req.params.id)))) return fail(res, 404, 'not_found', 'No such webhook for this key.');
    res.json({ data: { deleted: true }, meta: meta() });
  })
);

/** POST /v1/webhooks/{id}/test: a signed ping now. A webhook turned off after failures comes back when it lands. */
router.post(
  '/webhooks/:id/test',
  webhookWrap(async (req, res, client) => {
    res.json({ data: await testWebhook(client.id, String(req.params.id)), meta: meta() });
  })
);

router.use((_req: Request, res: Response) => fail(res, 404, 'not_found', 'No such endpoint. See /v1 for the list.'));

export default router;
