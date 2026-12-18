import { Router, Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';
import { getRoute } from '../registry/routes';
import { getYieldRoutes } from '../services/yields';
import { OPENAPI } from './v1-openapi';
import { badgeSvg, BadgeTone } from './v1-badge';
import { SITE, publicRoute, routeLabel } from './v1-shape';
import { ApiClient, countCall, DEFAULT_KEYED_PER_MINUTE, KEYLESS } from '../services/api-keys';
import { noteCall } from '../services/api-callers';
import { createWebhook, deleteWebhook, EVENT_NAMES, listWebhooks, testWebhook, WEBHOOK_EVENTS, WebhookError, webhooksOn } from '../services/webhooks';
import { callerOf, clientOf, fail, identify, KEYLESS_PER_MINUTE, limiter } from './v1-access';
import { x402 } from './x402';
import {
  ApiFail,
  changesAnswer,
  fillsAnswer,
  healthAnswer,
  historyAnswer,
  matchAnswer,
  meta,
  methodologyAnswer,
  protocolsAnswer,
  routeAnswer,
  routeMatches,
  routesAnswer,
  statusAnswer,
  watchAnswer,
} from './v1-data';

/**
 * PUBLIC API v1
 * Hermes's judgement for other apps (owner, 7 Dec 2026: "we have to make Hermes really really intelligent"): every
 * live route with its rate, Safety Score part by part, market terms, backing check, exit cost and swap depth, what
 * Hermes's own swaps really filled at, and the Match ranking. Read only: nothing here builds a transaction or reads a
 * wallet. Every number carries its source and when it was read. The answers themselves are in v1-data.ts, shared with
 * the MCP server (/mcp).
 *
 * Open to any site (CORS *, no credentials, GET only). Without a key: 30 requests a minute per client. A key
 * (`x-api-key`: made in the admin's API page, or a PUBLIC_API_KEYS name:key pair on Render) gets 600 a minute of its
 * own, or the limit the admin set, and may register webhooks (POST and DELETE under /v1/webhooks, from a server).
 */

const router = Router();
router.use(identify);
router.use(x402);
router.use(limiter);
router.use((req: Request, res: Response, next: NextFunction) => {
  // Read only, but for a key's own webhooks
  const writable = req.path === '/webhooks' || req.path.startsWith('/webhooks/');
  if (req.method !== 'GET' && req.method !== 'OPTIONS' && !(writable && (req.method === 'POST' || req.method === 'DELETE')))
    return fail(res, 405, 'method_not_allowed', 'The public API is read only, but for a key\'s webhooks.');
  res.set('X-Hermes-Api', 'v1');
  // Counted per day, client and endpoint once the answer goes, and where the call came from (services/api-callers.ts):
  // never an IP, a query or the answer
  res.on('finish', () => {
    if (req.method === 'OPTIONS') return;
    const endpoint = req.route?.path ? `${req.method} /v1${req.route.path}` : 'other';
    const client = callerOf(res, KEYLESS);
    countCall(client, endpoint);
    noteCall(req, client, endpoint);
  });
  return next();
});

const wrap =
  (handler: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response) =>
    handler(req, res).catch((error) => {
      if (error instanceof ApiFail) return fail(res, error.status, error.code, error.message);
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
      // The same answers as tools for AI agents (api/mcp.ts)
      mcp: '/mcp',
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
        'GET /v1/health',
        'GET /v1/watch',
        'GET /v1/badge/{id}.svg',
        'GET /v1/webhooks/events',
        'GET /v1/webhooks (key)',
        'POST /v1/webhooks (key)',
        'DELETE /v1/webhooks/{id} (key)',
        'POST /v1/webhooks/{id}/test (key)',
      ],
      limits: { keyless: `${KEYLESS_PER_MINUTE} a minute`, withKey: `${DEFAULT_KEYED_PER_MINUTE} a minute` },
      getAKey: 'https://www.hermesagg.xyz/docs/api#keys',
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
    const { data, meta: m } = await routesAnswer({ token: req.query.token, topRated: req.query.topRated === 'true', mint: req.query.mint });
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ data: data.map((r) => publicRoute(r)), meta: m });
  })
);

/**
 * GET /v1/routes/{id}: one route by id (jito), page slug (jitosol) or the mint of the token it gives, with its swap depth
 */
router.get(
  '/routes/:id',
  wrap(async (req, res) => {
    const answer = await routeAnswer(String(req.params.id));
    res.set('Cache-Control', 'public, max-age=30');
    res.json(answer);
  })
);

/**
 * GET /v1/routes/{id}/history?days=7|30|90: Hermes's own readings, every 10 minutes: APY, TVL and deposits as each
 * bin's median, the Safety Score as its lowest
 */
router.get(
  '/routes/:id/history',
  wrap(async (req, res) => {
    const answer = await historyAnswer(String(req.params.id), req.query.days);
    res.set('Cache-Control', 'public, max-age=300');
    res.json(answer);
  })
);

/**
 * GET /v1/routes/{id}/changes: every change to the route's market parameters in the last 90 days
 */
router.get(
  '/routes/:id/changes',
  wrap(async (req, res) => {
    const answer = await changesAnswer(String(req.params.id));
    res.set('Cache-Control', 'public, max-age=300');
    res.json(answer);
  })
);

/**
 * GET /v1/protocols: each protocol's routes, score range, backing and incidents
 */
router.get(
  '/protocols',
  wrap(async (_req, res) => {
    const answer = await protocolsAnswer();
    res.set('Cache-Control', 'public, max-age=60');
    res.json(answer);
  })
);

/**
 * GET /v1/match?token=SOL&risk=low|moderate|any&horizon=1m|6m|1y&access=any-day|can-wait&amount=1
 * The app's Match: the routes that fit, ranked by what the amount leaves over the horizon at today's APY once the exit
 * cost is taken off.
 */
router.get(
  '/match',
  wrap(async (req, res) => {
    const { query } = req;
    const { data, meta: m } = await matchAnswer({ token: query.token, risk: query.risk, horizon: query.horizon, access: query.access, amount: query.amount });
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ data: data.map(({ rank, leaves, route }) => ({ rank, leaves, route: publicRoute(route) })), meta: m });
  })
);

/**
 * GET /v1/swaps/fills: what Hermes's own swaps really filled at against their quotes, over 30 days (Engine IV).
 * Only a pair and size with at least 5 landed swaps is published.
 */
router.get(
  '/swaps/fills',
  wrap(async (_req, res) => {
    const answer = await fillsAnswer();
    res.set('Cache-Control', 'public, max-age=300');
    res.json(answer);
  })
);

/**
 * GET /v1/status: whether deposits are open on Hermes, and the banner
 */
router.get('/status', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=15');
  res.json(statusAnswer());
});

/**
 * GET /v1/health: whether Hermes is working right now (the API, live rates, rate history, deposits), and its uptime
 * over 90 days from its own record. The site's status page (/status) reads it.
 */
router.get(
  '/health',
  wrap(async (_req, res) => {
    const answer = await healthAnswer();
    res.set('Cache-Control', 'public, max-age=30');
    res.json(answer);
  })
);

/**
 * GET /v1/watch: the Solana-wide watch (after Hylo): open signs on staking tokens, and the Hermes routes exposed to each.
 * What is read, how often and the lines stay off the public API (owner's call, 12 Dec 2026): the admin's Intelligence page
 */
router.get('/watch', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=10');
  res.json(watchAnswer());
});

/**
 * GET /v1/methodology: how the Safety Score is worked out today, the live settings, and every change to the method
 */
router.get('/methodology', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(methodologyAnswer());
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
    fail(res, 401, 'key_required', 'Webhooks need an API key in x-api-key. Get one at https://www.hermesagg.xyz/docs/api#keys.');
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
