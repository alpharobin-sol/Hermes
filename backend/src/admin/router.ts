import { androidStats } from '../services/android-installs';
import { androidTransactions } from '../services/android-transactions';
import { Router, Response } from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { PublicKey } from '@solana/web3.js';
import { z } from 'zod';
import { logger } from '../utils/logger';
import { dbReady, pool } from '../services/db';
import { ROUTES, BETA_DEPOSIT_CAPS, HERMES_ROUTES, getRoute } from '../registry/routes';
import {
  GlobalControls,
  globalStamp,
  RouteControl,
  routeStamp,
  saveGlobal,
  saveRouteControl,
} from '../services/controls';
import { adminRoutes } from '../services/yields';
import { usageDays, usageFailures, usageTotals } from '../services/usage';
import { walletCounts, walletStats } from '../services/wallets';
import { checkAlertsNow } from '../services/alerts';
import { DepositError } from '../services/errors';
import { audit, auditQuietly, auditRows, verifyChain } from './audit';
import { recentRuns } from '../services/ingestion';
import {
  activityHealth,
  runNow as runActivityNow,
  saveConfig as saveActivityConfig,
  trackingConfig,
  validateConfig as validateActivityConfig,
} from '../services/solana-activity';
import { routeHasStakeMap, routeStakeGeography, solanaStakeGeography } from '../services/stake-geo';
import {
  AdminRequest,
  adminGate,
  adminOrigins,
  adminEmails,
  allowlistStatus,
  AuthError,
  clientIp,
  endSession,
  enrolledAdmins,
  finishCode,
  finishEmailCode,
  listSessions,
  normalEmail,
  requireAdmin,
  resetTotp,
  Role,
  startEmailSignIn,
} from './auth';
import { dataHealth } from './health';
import { feeLevels, fillStats, MIN_FILLS, MIN_SENDS, sendStats } from '../services/fills';
import { sendOutcomeStats } from '../services/send-outcomes';
import { fitsLearned } from '../services/fuse';
import { liftHold, openWatchEvents, subjectName, watchReport, watchState } from '../services/watch';
import { activeHolds } from '../services/holds';
import { intelReport } from '../services/intel';
import { intelModelReport, trainModel } from '../services/intel-model';
import { alertStats, broadcast, broadcastReach, testSend } from './alerts-admin';
import { buildBurn, burnHistory, burnStatus, creatorFees } from './burn';
import { burnRequestState, createBurnRequest } from './burn-pay';
import { paymentTerms } from '../services/api-pay';
import { keyPaymentsSummary } from '../services/key-orders';
import { apiUsageSummary, createApiKey, DEFAULT_KEYED_PER_MINUTE, envClients, listApiKeys, revokeApiKey } from '../services/api-keys';
import { KEYLESS_PER_MINUTE } from '../api/v1-access';
import { apiCallersSummary } from '../services/api-callers';
import { adminWebhooks, deleteWebhook, EVENT_NAMES, webhooksOn } from '../services/webhooks';
import { reverifyTransaction } from '../services/transactions';
import {
  createPartner,
  createPartnerKey,
  DEFAULT_PARTNER_PER_MINUTE,
  getPartner,
  listPartners,
  partnerActivity,
  revokePartnerKey,
  setPartnerProtocols,
  updatePartner,
} from '../services/partners';
import {
  allTransactions,
  dailyReport,
  overview as partnerOverview,
  protocolInfo,
  OFFERED_PROTOCOLS,
  ReportError,
  reportWindow,
  Scope,
  transactionsReport,
  windowDays,
} from '../services/reporting';
import { slug, tableCsv } from '../services/report-table';
import { tableXlsx, XLSX_TYPE } from '../services/xlsx';
import {
  activityFeed,
  activityInsights,
  activitySchema,
  classSchema,
  filtersSchema,
  insightsSummary,
  setWalletTags,
  tagsSchema,
  walletTags,
  transactionsTable,
  walletsTable,
  activityTable,
  daysTable,
  protocolsTable,
  pipelineHealth,
  protocolInsights,
  setWalletClass,
  transactionDetail,
  transactionList,
  transactionsSchema,
  walletClass,
  walletDirectory,
  walletProfile,
  walletsSchema,
} from './insights';
import { getPortfolio } from '../services/portfolio';
import { journeys, journeysSchema, SEGMENTS, segmentSchema, segmentTable } from './journeys';

/**
 * The admin API, under /api/admin, for the dashboard at admin.hermesagg.xyz. Every read needs a session; every change
 * needs the role it names and goes into the audit log with what it was before.
 *   viewer:   reads everything
 *   operator: pauses and resumes routes and deposits, maintenance, the banner, Top rated, incidents, rate checks,
 *             test sends, lifting a hold the minute watch put on a route
 *   owner:    all that, plus delisting, caps, the Safety Score's settings, the outlier check, broadcasts, sessions,
 *             authenticator resets, burns and the public API's keys and webhooks
 */

const router = Router();

// The dashboard's origin only. api/index.ts runs it ahead of every other middleware on /api/admin, so each answer
// carries it, a refusal included: without it the browser drops the answer and the dashboard reads the API as down.
export const adminCors = cors({
  origin: (origin, done) => done(null, !origin || adminOrigins().includes(origin)),
  allowedHeaders: ['Content-Type', 'Authorization'],
  // The exports' file name and row count, read by the dashboard's download
  exposedHeaders: ['Content-Disposition', 'X-Rows'],
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  maxAge: 600,
});

// The admin's own budget, apart from the public /api limit (rate-limit.ts), so an admin browsing the site from the
// same address never runs the dashboard out of requests. Signed in or not, every request past it costs a lookup.
const adminLimiter = rateLimit({
  windowMs: 60_000,
  limit: Number(process.env.ADMIN_RATE_LIMIT_PER_MINUTE || 600),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `admin-all:${clientIp(req)}`,
  validate: { keyGeneratorIpFallback: false },
  skip: (req) => req.method === 'OPTIONS',
  handler: (_req, res) => res.status(429).json({ success: false, error: 'Too many requests from this address. Wait a minute.' }),
});

router.use(adminGate);
router.use(adminLimiter);
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const signInLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `admin:${clientIp(req)}`,
  validate: { keyGeneratorIpFallback: false },
  handler: (_req, res) => res.status(429).json({ success: false, error: 'Too many tries. Wait a minute.' }),
});

const email = z.string().trim().max(254).email('Enter a valid email');

const wallet = z.string().refine((value) => {
  try {
    new PublicKey(value);
    return true;
  } catch {
    return false;
  }
}, 'Invalid wallet address');

function fail(res: Response, error: unknown) {
  if (error instanceof z.ZodError) return res.status(400).json({ success: false, error: error.errors[0]?.message || 'Invalid request' });
  if (error instanceof AuthError || error instanceof DepositError) return res.status(error.status).json({ success: false, error: error.message });
  if (error instanceof ReportError) return res.status(error.status).json({ success: false, error: error.message });
  logger.error('Admin request failed:', error);
  return res.status(500).json({ success: false, error: error instanceof Error ? error.message : 'Something went wrong' });
}

// Write the audit row first: a change the log can't record is not made
async function change<T>(req: AdminRequest, action: string, target: string | null, before: unknown, after: unknown, apply: () => Promise<T>): Promise<T> {
  const who = { actor: req.admin!.email, role: req.admin!.role, ip: clientIp(req) };
  await audit({ ...who, action, target, before, after });
  try {
    return await apply();
  } catch (error) {
    await audit({ ...who, action: `${action}.failed`, target, after: { error: error instanceof Error ? error.message : String(error) } }).catch(() => undefined);
    throw error;
  }
}

// ---------- Sign-in ----------

router.post('/auth/email', signInLimiter, (req, res) => {
  try {
    const body = z.object({ email }).parse(req.body);
    return res.json({ success: true, data: startEmailSignIn(body.email, clientIp(req)) });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/auth/email/code', signInLimiter, async (req, res) => {
  try {
    const body = z.object({ request: z.string().min(16).max(64), code: z.string().min(6).max(8) }).parse(req.body);
    return res.json({ success: true, data: await finishEmailCode(body.request, body.code.replace(/\s/g, ''), clientIp(req)) });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/auth/code', signInLimiter, async (req, res) => {
  try {
    const body = z.object({ ticket: z.string().min(16).max(64), code: z.string().min(6).max(8) }).parse(req.body);
    return res.json({ success: true, data: await finishCode(body.ticket, body.code, clientIp(req), req.headers['user-agent']) });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/auth/sign-out', requireAdmin('viewer'), async (req: AdminRequest, res) => {
  await endSession(req.admin!.id).catch(() => undefined);
  return res.json({ success: true });
});

router.get('/me', requireAdmin('viewer'), (req: AdminRequest, res) => res.json({ success: true, data: req.admin }));

// ---------- Overview ----------

router.get('/overview', requireAdmin('viewer'), async (_req, res) => {
  try {
    const [routes, totals, days, health, wallets] = await Promise.all([adminRoutes(), usageTotals(), usageDays(30), dataHealth(), walletCounts().catch(() => null)]);
    return res.json({
      success: true,
      data: {
        controls: globalStamp(),
        routes: routes.map((r) => ({
          id: r.id,
          protocol: r.protocol,
          name: r.name,
          token: r.token,
          stage: r.stage,
          status: r.control.value.status,
          reason: r.control.value.reason,
          excludeTopRated: r.control.value.excludeTopRated,
          incident: r.control.value.incident,
          hasRate: !!r.route,
          suspect: r.suspect,
          topRated: r.route?.topRated ?? false,
          score: r.route?.safety?.score ?? null,
          apy: r.route?.apy ?? null,
        })),
        usage: { totals, days },
        // The one wallet count Users and Summary show too (walletCounts in services/wallets.ts)
        wallets: wallets && { on: wallets.on, today: wallets.today, week: wallets.week, month: wallets.month, allTime: wallets.allTime, since: wallets.since },
        health: {
          failing: health.sources.filter((s) => s.lastFailureAt && (!s.lastSuccessAt || s.lastFailureAt > s.lastSuccessAt)).map((s) => s.name),
          rpc: health.rpc,
          jupiter: health.jupiter,
          history: health.history,
        },
        // The watch now (services/watch.ts, services/solana-watch.ts): routes paused by it and every open sign
        watch: {
          holds: activeHolds().map((hold) => ({ routeId: hold.routeId, kind: hold.kind, reason: hold.reason, until: new Date(hold.until).toISOString() })),
          signs: openWatchEvents().map((event) => ({ subject: event.routeId, name: subjectName(event.routeId), kind: event.kind, title: event.title, hold: event.hold })),
        },
      },
    });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Routes ----------

router.get('/routes', requireAdmin('viewer'), async (_req, res) => {
  try {
    const routes = await adminRoutes();
    const registry = new Map(ROUTES.map((r) => [r.id, r]));
    return res.json({
      success: true,
      data: {
        routes: routes.map((r) => ({
          ...r,
          website: registry.get(r.id)?.website ?? null,
          source: registry.get(r.id)?.source.kind ?? null,
          trackedSince: registry.get(r.id)?.trackedSince ?? null,
          incidentNames: registry.get(r.id)?.incidents ?? [],
          direct: registry.get(r.id)?.direct?.kind ?? null,
        })),
        betaCapDefaults: BETA_DEPOSIT_CAPS,
      },
    });
  } catch (error) {
    return fail(res, error);
  }
});

const routePatch = z.object({
  status: z.enum(['live', 'paused', 'delisted']).optional(),
  reason: z.string().trim().max(240).nullable().optional(),
  excludeTopRated: z.boolean().optional(),
  cap: z.number().positive().max(1e9).nullable().optional(),
  trustRate: z.boolean().optional(),
});

const RANK: Record<Role, number> = { viewer: 0, operator: 1, owner: 2 };

router.put('/routes/:id', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    const route = getRoute(req.params.id);
    if (!route) throw new DepositError('Unknown route', 404);
    const patch = routePatch.parse(req.body);
    const before = routeStamp(route.id).value;
    const after: RouteControl = { ...before, ...patch } as RouteControl;
    if (after.status === 'live') after.reason = null;
    else if (!after.reason || after.reason.length < 3) throw new DepositError('Say why: users see the reason', 400);

    const ownerOnly = before.status === 'delisted' || after.status === 'delisted' || before.cap !== after.cap;
    if (ownerOnly && RANK[req.admin!.role] < RANK.owner) throw new DepositError('Delisting and caps need the owner role', 403);

    const action =
      before.status !== after.status ? `route.${after.status === 'live' ? 'resume' : after.status === 'paused' ? 'pause' : 'delist'}` : 'route.update';
    await change(req, action, route.id, before, after, () => saveRouteControl(route.id, after, req.admin!.email));
    return res.json({ success: true, data: routeStamp(route.id) });
  } catch (error) {
    return fail(res, error);
  }
});

const incidentSchema = z.object({
  note: z.string().trim().min(5).max(280),
  link: z.string().trim().url().max(400).nullable().optional(),
});

router.put('/routes/:id/incident', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    const route = getRoute(req.params.id);
    if (!route) throw new DepositError('Unknown route', 404);
    const body = incidentSchema.parse(req.body);
    const before = routeStamp(route.id).value;
    const after: RouteControl = { ...before, incident: { note: body.note, link: body.link ?? null, at: new Date().toISOString() } };
    await change(req, 'safety.incident', route.id, before.incident, after.incident, () => saveRouteControl(route.id, after, req.admin!.email));
    return res.json({ success: true, data: routeStamp(route.id) });
  } catch (error) {
    return fail(res, error);
  }
});

router.delete('/routes/:id/incident', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    const route = getRoute(req.params.id);
    if (!route) throw new DepositError('Unknown route', 404);
    const before = routeStamp(route.id).value;
    const after: RouteControl = { ...before, incident: null };
    await change(req, 'safety.incident-cleared', route.id, before.incident, null, () => saveRouteControl(route.id, after, req.admin!.email));
    return res.json({ success: true, data: routeStamp(route.id) });
  } catch (error) {
    return fail(res, error);
  }
});

// Lift a hold the minute watch put on a route: deposits open again until the watch sees a new sign
router.delete('/routes/:id/hold', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    const route = getRoute(req.params.id);
    if (!route) throw new DepositError('Unknown route', 404);
    const before = watchState(route.id);
    if (!before.held && before.events.length === 0) throw new DepositError('The watch holds nothing on this route', 404);
    const summary = (state: typeof before) => ({ held: state.held, reason: state.hold?.reason ?? null, events: state.events.map((e) => e.kind) });
    await change(req, 'watch.hold-lifted', route.id, summary(before), { held: false, reason: null, events: [] }, () => liftHold(route.id, req.admin!.email));
    return res.json({ success: true, data: summary(watchState(route.id)) });
  } catch (error) {
    return fail(res, error);
  }
});

// Score and APY over time, every 6 hours, and each change of the score
router.get('/routes/:id/history', requireAdmin('viewer'), async (req, res) => {
  try {
    const route = getRoute(req.params.id);
    if (!route) throw new DepositError('Unknown route', 404);
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 30));
    if (!pool || !(await dbReady())) return res.json({ success: true, data: { series: [], changes: [] } });
    const [series, raw] = await Promise.all([
      pool.query(
        `select date_bin('6 hours', taken_at, timestamptz '2020-01-01') as at, avg(safety_score) as score, avg(apy) as apy, avg(tvl_usd) as tvl
         from rate_snapshots where route_id = $1 and taken_at > now() - ($2::int * interval '1 day') group by 1 order by 1`,
        [route.id, days]
      ),
      pool.query(
        `select taken_at, safety_score from rate_snapshots where route_id = $1 and taken_at > now() - ($2::int * interval '1 day') order by taken_at`,
        [route.id, days]
      ),
    ]);
    const changes: { at: string; from: number | null; to: number | null }[] = [];
    let last: number | null | undefined;
    for (const row of raw.rows) {
      const score = row.safety_score === null ? null : Math.round(row.safety_score);
      if (last !== undefined && score !== last) changes.push({ at: new Date(row.taken_at).toISOString(), from: last, to: score });
      last = score;
    }
    return res.json({
      success: true,
      data: {
        series: series.rows.map((row) => ({
          at: new Date(row.at).toISOString(),
          score: row.score === null ? null : Number(row.score),
          apy: Number(row.apy),
          tvl: Number(row.tvl),
        })),
        changes: changes.reverse().slice(0, 200),
        audit: await auditRows({ limit: 50, target: route.id }),
      },
    });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Controls ----------

router.get('/controls', requireAdmin('viewer'), (_req, res) => res.json({ success: true, data: { ...globalStamp(), betaCapDefaults: BETA_DEPOSIT_CAPS } }));

async function saveControls(req: AdminRequest, action: string, update: (current: GlobalControls) => GlobalControls, pick: (c: GlobalControls) => unknown) {
  const current = globalStamp().value;
  const next = update(structuredClone(current));
  await change(req, action, 'global', pick(current), pick(next), () => saveGlobal(next, req.admin!.email));
}

router.put('/controls/emergency', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    const body = z
      .object({
        depositsPaused: z.boolean(),
        pauseReason: z.string().trim().max(240).nullable(),
        maintenance: z.boolean(),
        maintenanceMessage: z.string().trim().max(240).nullable(),
      })
      .parse(req.body);
    const before = globalStamp().value;
    const action =
      body.maintenance !== before.maintenance
        ? body.maintenance ? 'controls.maintenance-on' : 'controls.maintenance-off'
        : body.depositsPaused !== before.depositsPaused
          ? body.depositsPaused ? 'controls.deposits-paused' : 'controls.deposits-resumed'
          : 'controls.emergency';
    await saveControls(
      req,
      action,
      (c) => ({ ...c, ...body, pauseReason: body.pauseReason || null, maintenanceMessage: body.maintenanceMessage || null }),
      (c) => ({ depositsPaused: c.depositsPaused, pauseReason: c.pauseReason, maintenance: c.maintenance, maintenanceMessage: c.maintenanceMessage })
    );
    return res.json({ success: true, data: globalStamp() });
  } catch (error) {
    return fail(res, error);
  }
});

const linkSchema = z
  .string()
  .trim()
  .max(400)
  .refine((value) => value.startsWith('/') || /^https:\/\//.test(value), 'A link starts with https:// or /');

router.put('/controls/banner', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    const body = z
      .object({
        level: z.enum(['info', 'warning', 'critical']),
        message: z.string().trim().min(3).max(280),
        link: linkSchema.nullable().optional(),
        linkLabel: z.string().trim().max(40).nullable().optional(),
      })
      .parse(req.body);
    const banner = { level: body.level, message: body.message, link: body.link || null, linkLabel: body.link ? body.linkLabel || 'Read more' : null };
    await saveControls(req, 'controls.banner', (c) => ({ ...c, banner }), (c) => c.banner);
    return res.json({ success: true, data: globalStamp() });
  } catch (error) {
    return fail(res, error);
  }
});

router.delete('/controls/banner', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    await saveControls(req, 'controls.banner-removed', (c) => ({ ...c, banner: null }), (c) => c.banner);
    return res.json({ success: true, data: globalStamp() });
  } catch (error) {
    return fail(res, error);
  }
});

router.put('/controls/caps', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = z
      .object({
        SOL: z.number().positive().max(1e6).nullable(),
        USDC: z.number().positive().max(1e9).nullable(),
        USDT: z.number().positive().max(1e9).nullable(),
      })
      .nullable()
      .parse(req.body?.caps ?? null);
    await saveControls(req, 'controls.beta-caps', (c) => ({ ...c, betaCaps: body }), (c) => c.betaCaps);
    return res.json({ success: true, data: globalStamp() });
  } catch (error) {
    return fail(res, error);
  }
});

const scoringSchema = z
  .object({
    topRatedMin: z.number().int().min(50).max(100),
    moderateMin: z.number().int().min(0).max(99),
    reserveRule: z.number().min(0).max(0.5),
    weights: z.object({
      size: z.number().int().min(0).max(100),
      trackRecord: z.number().int().min(0).max(100),
      outflows: z.number().int().min(0).max(100),
      exit: z.number().int().min(0).max(100),
    }),
    incident: z.object({
      recentUnreturned: z.number().int().min(0).max(100),
      recentReturned: z.number().int().min(0).max(100),
      olderUnreturned: z.number().int().min(0).max(100),
    }),
    spreadMax: z.number().int().min(0).max(50),
    manualIncident: z.number().int().min(0).max(100),
  })
  .refine((s) => s.weights.size + s.weights.trackRecord + s.weights.outflows + s.weights.exit === 100, 'The four weights add up to 100')
  .refine((s) => s.moderateMin < s.topRatedMin, 'Moderate starts below Top rated');

router.put('/controls/scoring', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const scoring = scoringSchema.parse(req.body);
    await saveControls(req, 'controls.scoring', (c) => ({ ...c, scoring }), (c) => c.scoring);
    return res.json({ success: true, data: globalStamp() });
  } catch (error) {
    return fail(res, error);
  }
});

router.put('/controls/outliers', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const outliers = z
      .object({ enabled: z.boolean(), factor: z.number().min(1.5).max(100), minJump: z.number().min(0).max(10), ceiling: z.number().min(0.1).max(100) })
      .parse(req.body);
    await saveControls(req, 'controls.outliers', (c) => ({ ...c, outliers }), (c) => c.outliers);
    return res.json({ success: true, data: globalStamp() });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Data health ----------

// Why sends fail, for the app or the website alone (/data carries both together)
router.get('/sends', requireAdmin('viewer'), async (req, res) => {
  try {
    const source = req.query.source === 'android' || req.query.source === 'web' ? req.query.source : undefined;
    return res.json({ success: true, data: await sendOutcomeStats(7, source) });
  } catch (error) {
    return fail(res, error);
  }
});

router.get('/data', requireAdmin('viewer'), async (_req, res) => {
  try {
    const [health, routes, failures, days, fills, sends, fees, outcomes, watch] = await Promise.all([
      dataHealth(),
      adminRoutes(),
      usageFailures(7),
      usageDays(7),
      fillStats(),
      sendStats(),
      feeLevels(),
      sendOutcomeStats(7),
      watchReport(),
    ]);
    return res.json({
      success: true,
      data: {
        ...health,
        routes: routes.map((r) => ({
          id: r.id,
          name: r.name,
          token: r.token,
          apy: r.route?.apy ?? null,
          median: r.median,
          source: r.route?.source ?? null,
          window: r.route?.apyWindow ?? null,
          updatedAt: r.route?.updatedAt ?? null,
          ageMs: r.rateAgeMs,
          suspect: r.suspect,
          trusted: r.control.value.trustRate,
        })),
        failures,
        builds: days,
        // Engine IV: what swaps filled at against their quotes (30 days), and which chains fit one transaction (a day)
        fills: { minFills: MIN_FILLS, pairs: fills },
        fits: fitsLearned(),
        // How swaps went out and landed (7 days), and the fee levels Hermes builds at now from them
        sends: { minSends: MIN_SENDS, rows: sends, fees },
        // How every send went in the browser (7 days), why the rest failed, and the send plan learned from them
        outcomes,
        // The minute watch (after Hylo): holds now, events in 30 days, and each route's normal with its lines
        watch,
      },
    });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Intelligence (12 Dec 2026, after Hylo) ----------

// Every check Hermes runs around the clock, where each protocol stands on it, and a report for every sign in 30 days
router.get('/intelligence', requireAdmin('viewer'), async (_req, res) => {
  try {
    return res.json({ success: true, data: await intelReport() });
  } catch (error) {
    return fail(res, error);
  }
});

// Hermes's mark (services/hermes-mark.ts): of what Hermes built and what landed in 30 days, how much carries it, by kind
router.get('/intelligence/marks', requireAdmin('viewer'), async (_req, res) => {
  try {
    if (!pool) return res.json({ success: true, data: { kinds: [] } });
    const { rows } = await pool.query(
      `select kind,
              count(*)::int as built,
              count(*) filter (where onchain_mark is null)::int as built_unmarked,
              count(*) filter (where landed_mark is not null)::int as landed,
              count(*) filter (where landed_mark = 'none')::int as landed_unmarked
       from transactions where created_at > now() - interval '30 days' group by kind order by built desc`
    );
    return res.json({ success: true, data: { kinds: rows } });
  } catch (error) {
    return fail(res, error);
  }
});

// The trouble model (services/intel-model.ts): its weights, its record and the second voices
router.get('/intelligence/model', requireAdmin('viewer'), async (_req, res) => {
  try {
    return res.json({ success: true, data: await intelModelReport() });
  } catch (error) {
    return res.status(500).json({ success: false, error: error instanceof Error ? error.message : 'Model report failed' });
  }
});

// Train now instead of at the day's turn
router.post('/intelligence/model/train', requireAdmin('operator'), async (_req, res) => {
  try {
    await trainModel(true);
    return res.json({ success: true, data: await intelModelReport() });
  } catch (error) {
    return res.status(500).json({ success: false, error: error instanceof Error ? error.message : 'Training failed' });
  }
});

// ---------- Solana activity: the market data behind hermesagg.xyz/intelligence ----------

// What each read did, how fresh the data is, the tracking settings and the plan's budget
router.get('/solana-activity', requireAdmin('viewer'), async (_req, res) => {
  try {
    const [runs, geo] = await Promise.all([recentRuns(60), solanaStakeGeography().catch(() => null)]);
    return res.json({
      success: true,
      data: {
        ...activityHealth(),
        runs,
        stake: geo ? { readAt: geo.readAt, epoch: geo.epoch, validators: geo.validators, located: geo.located, countries: geo.countries.length, month: geo.countryData.month } : null,
      },
    });
  } catch (error) {
    return fail(res, error);
  }
});

// The stake heat map on Intelligence: where all of Solana's stake runs by country and where each staking route's own
// validators run, in one answer (each part null while its read fails)
router.get('/solana-activity/stake-map', requireAdmin('viewer'), async (_req, res) => {
  try {
    const staking = HERMES_ROUTES.filter(routeHasStakeMap);
    const [solana, ...routes] = await Promise.all([
      solanaStakeGeography().catch(() => null),
      ...staking.map((route) => routeStakeGeography(route.id).catch(() => null)),
    ]);
    return res.json({
      success: true,
      data: {
        solana,
        routes: staking.map((route, i) => {
          const stake = routes[i];
          return { id: route.id, name: route.name, receipt: route.receipt?.symbol ?? null, stake: stake === 'not-applicable' ? null : stake };
        }),
      },
    });
  } catch (error) {
    return fail(res, error);
  }
});

// The tracking settings: tokens and pools to add or leave out, the floors and the pool cap (owner)
router.put('/solana-activity/config', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const checked = validateActivityConfig(req.body);
    if ('error' in checked) throw new DepositError(checked.error, 400);
    const before = trackingConfig();
    await change(req, 'solana-activity.config', null, before, checked.config, async () => {
      if (!(await saveActivityConfig(checked.config))) throw new DepositError('The database is unavailable, so the settings were not saved', 503);
    });
    return res.json({ success: true, data: trackingConfig() });
  } catch (error) {
    return fail(res, error);
  }
});

// Run a read now: discovery, pools, tokens or candles (operator)
router.post('/solana-activity/run', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    const job = z.enum(['discovery', 'pools', 'assets', 'candles']).parse(req.body?.job);
    const started = await change(req, 'solana-activity.run', job, null, { job }, async () => runActivityNow(job));
    if (!started) throw new DepositError('Solana activity is off or has no CoinGecko key', 409);
    return res.json({ success: true, data: { started: job } });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Alerts ----------

router.get('/alerts', requireAdmin('viewer'), async (_req, res) => {
  try {
    return res.json({ success: true, data: await alertStats() });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/alerts/check-now', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    await change(req, 'alerts.check-now', null, null, null, () => checkAlertsNow());
    return res.json({ success: true });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/alerts/test', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    const body = z
      .object({ channel: z.enum(['email', 'telegram']), to: z.string().trim().min(3).max(200) })
      .refine((b) => (b.channel === 'email' ? /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.to) : /^-?\d{3,20}$/.test(b.to)), 'Check the address or chat id')
      .parse(req.body);
    // The address or chat stays out of the log: only that a test went out
    const result = await change(req, 'alerts.test', body.channel, null, null, () => testSend(body.channel, body.to));
    return res.json({ success: true, data: { result } });
  } catch (error) {
    return fail(res, error);
  }
});

const broadcastSchema = z.object({
  routeId: z.string().nullable(),
  title: z.string().trim().min(3).max(80),
  body: z.string().trim().min(3).max(400),
  channels: z.array(z.enum(['push', 'email', 'telegram'])).min(1),
});

router.get('/alerts/reach', requireAdmin('viewer'), async (req, res) => {
  try {
    const routeId = req.query.route ? String(req.query.route) : null;
    if (routeId && !getRoute(routeId)) throw new DepositError('Unknown route', 404);
    return res.json({ success: true, data: await broadcastReach(routeId) });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/alerts/broadcast', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = broadcastSchema.parse(req.body);
    if (body.routeId && !getRoute(body.routeId)) throw new DepositError('Unknown route', 404);
    const url = `${process.env.SITE_URL || 'https://www.hermesagg.xyz'}/app`;
    const result = await change(req, 'alerts.broadcast', body.routeId ?? 'everyone', null, body, () =>
      broadcast(body.routeId, { title: body.title, body: body.body, url }, body.channels)
    );
    await audit({ actor: req.admin!.email, role: req.admin!.role, action: 'alerts.broadcast-sent', target: body.routeId ?? 'everyone', after: result, ip: clientIp(req) });
    return res.json({ success: true, data: result });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Usage ----------

router.get('/usage', requireAdmin('viewer'), async (req, res) => {
  try {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    const [rows, totals, failures] = await Promise.all([usageDays(days), usageTotals(), usageFailures(days)]);
    return res.json({
      success: true,
      data: {
        days: rows,
        totals,
        failures,
        routes: ROUTES.map((r) => ({ id: r.id, name: r.name, protocol: r.protocol, token: r.token, category: r.category })),
      },
    });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Users: distinct wallets, from sketches that keep no wallet ----------

router.get('/users', requireAdmin('viewer'), async (req, res) => {
  try {
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    return res.json({ success: true, data: await walletStats(days) });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Android app: installs, phones a day and the APK's downloads ----------

router.get('/android', requireAdmin('viewer'), async (req, res) => {
  try {
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    return res.json({ success: true, data: await androidStats(days) });
  } catch (error) {
    return fail(res, error);
  }
});

// The app's transactions: what it built, what landed, what failed and why, and the money in and out
router.get('/android/transactions', requireAdmin('viewer'), async (req, res) => {
  try {
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    return res.json({ success: true, data: await androidTransactions(days) });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Insights: wallets, activity, transactions and protocols from the intelligence records ----------

// The records need the database; without it each insight page says so
async function recordsOn(res: Response): Promise<boolean> {
  if (pool && (await dbReady())) return true;
  res.status(503).json({ success: false, error: 'The records need DATABASE_URL' });
  return false;
}

function badRange(res: Response, error: unknown): boolean {
  if (error instanceof RangeError) {
    res.status(400).json({ success: false, error: error.message });
    return true;
  }
  return false;
}

router.get('/insights/journeys', requireAdmin('viewer'), async (req, res) => {
  try {
    if (!(await recordsOn(res))) return;
    return res.json({ success: true, data: await journeys(journeysSchema.parse(req.query)) });
  } catch (error) {
    if (badRange(res, error)) return;
    return fail(res, error);
  }
});

router.get('/insights/segments/:id/export', requireAdmin('viewer'), async (req: AdminRequest, res) => {
  try {
    if (!(await recordsOn(res))) return;
    const id = z.enum(SEGMENTS.map((s) => s.id) as [string, ...string[]], { errorMap: () => ({ message: 'Unknown segment' }) }).parse(req.params.id);
    const { format } = insightsFile.parse({ format: Array.isArray(req.query.format) ? req.query.format[0] : req.query.format });
    const table = await segmentTable(id, segmentSchema.parse(req.query));
    await audit({
      actor: req.admin!.email,
      role: req.admin!.role,
      ip: clientIp(req),
      action: 'admin.export',
      target: `segment:${id}`,
      after: { query: req.query, format, rows: table.rows.length },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.set('Content-Disposition', `attachment; filename="hermes-${id}-${stamp}.${format}"`);
    res.set('X-Rows', String(table.rows.length));
    res.set('Cache-Control', 'no-store');
    if (format === 'csv') {
      res.set('Content-Type', 'text/csv; charset=utf-8');
      return res.send(tableCsv(table));
    }
    res.set('Content-Type', XLSX_TYPE);
    return res.send(tableXlsx(table, { title: `Hermes ${table.name}, ${stamp}` }));
  } catch (error) {
    return fail(res, error);
  }
});

router.get('/insights/summary', requireAdmin('viewer'), async (req, res) => {
  try {
    if (!(await recordsOn(res))) return;
    return res.json({ success: true, data: await insightsSummary(filtersSchema.parse(req.query)) });
  } catch (error) {
    if (badRange(res, error)) return;
    return fail(res, error);
  }
});

router.get('/insights/wallets', requireAdmin('viewer'), async (req, res) => {
  try {
    if (!(await recordsOn(res))) return;
    return res.json({ success: true, data: await walletDirectory(walletsSchema.parse(req.query)) });
  } catch (error) {
    return fail(res, error);
  }
});

// A wallet's own records are the most personal thing the admin shows: each admin's look at one is logged, once in
// ten minutes per wallet
const walletViews = new Map<string, number>();
router.get('/insights/wallets/:address', requireAdmin('viewer'), async (req: AdminRequest, res) => {
  try {
    if (!(await recordsOn(res))) return;
    const address = wallet.parse(req.params.address);
    const before = req.query.before ? z.coerce.number().int().positive().parse(req.query.before) : null;
    const profile = await walletProfile(address, before);
    if (!profile) return res.status(404).json({ success: false, error: 'Hermes has no record of this wallet' });
    const key = `${req.admin!.email}:${address}`;
    if ((walletViews.get(key) ?? 0) < Date.now() - 10 * 60_000) {
      walletViews.set(key, Date.now());
      if (walletViews.size > 5_000) walletViews.clear();
      auditQuietly({ actor: req.admin!.email, role: req.admin!.role, ip: clientIp(req), action: 'wallet.view', target: address });
    }
    return res.json({ success: true, data: profile });
  } catch (error) {
    return fail(res, error);
  }
});

// Internal and test wallets leave the counts; their records stay
// What a wallet holds now in each route, read on chain the way Portfolio reads it (kept a minute)
router.get('/insights/wallets/:address/holdings', requireAdmin('viewer'), async (req, res) => {
  try {
    const address = wallet.parse(req.params.address);
    const p = await getPortfolio(address);
    return res.json({
      success: true,
      data: {
        totalUsd: p.totalUsd,
        earnedUsd: p.earnedUsd,
        unavailable: p.unavailable,
        updatedAt: p.updatedAt,
        positions: p.positions.map((x) => ({
          routeId: x.routeId,
          name: x.name,
          holding: x.holding,
          value: x.value,
          token: x.token,
          valueUsd: x.valueUsd,
          earnedUsd: x.earnedUsd,
          since: x.since,
        })),
      },
    });
  } catch (error) {
    return fail(res, error);
  }
});

router.put('/insights/wallets/:address/tags', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    if (!(await recordsOn(res))) return;
    const address = wallet.parse(req.params.address);
    const next = tagsSchema.parse(req.body);
    const before = await walletTags(address);
    if (!before) throw new DepositError('Hermes has no record of this wallet', 404);
    const after = { tags: [...new Set(next.tags)], note: next.note || null };
    await change(req, 'wallet.tags', address, before, after, () => setWalletTags(address, next));
    return res.json({ success: true, data: after });
  } catch (error) {
    return fail(res, error);
  }
});

router.put('/insights/wallets/:address/class', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    if (!(await recordsOn(res))) return;
    const address = wallet.parse(req.params.address);
    const next = classSchema.parse(req.body);
    const before = await walletClass(address);
    if (!before) throw new DepositError('Hermes has no record of this wallet', 404);
    const after = { class: next.class, note: next.note || null };
    await change(req, 'wallet.class', address, before, after, () => setWalletClass(address, next));
    return res.json({ success: true, data: after });
  } catch (error) {
    return fail(res, error);
  }
});

router.get('/insights/activity', requireAdmin('viewer'), async (req, res) => {
  try {
    if (!(await recordsOn(res))) return;
    const query = activitySchema.parse(req.query);
    const [feed, insights] = await Promise.all([activityFeed(query), query.before ? Promise.resolve(null) : activityInsights(query)]);
    return res.json({ success: true, data: { ...feed, insights } });
  } catch (error) {
    if (badRange(res, error)) return;
    return fail(res, error);
  }
});

router.get('/insights/transactions', requireAdmin('viewer'), async (req, res) => {
  try {
    if (!(await recordsOn(res))) return;
    return res.json({ success: true, data: await transactionList(transactionsSchema.parse(req.query)) });
  } catch (error) {
    if (badRange(res, error)) return;
    return fail(res, error);
  }
});

router.get('/insights/transactions/:key', requireAdmin('viewer'), async (req, res) => {
  try {
    if (!(await recordsOn(res))) return;
    const key = z.string().trim().min(1).max(100).parse(req.params.key);
    const detail = await transactionDetail(key);
    if (!detail) return res.status(404).json({ success: false, error: 'No transaction with that id or signature' });
    return res.json({ success: true, data: detail });
  } catch (error) {
    return fail(res, error);
  }
});

// Read one transaction from the chain again now
router.post('/insights/transactions/:id/verify', requireAdmin('operator'), async (req: AdminRequest, res) => {
  try {
    if (!(await recordsOn(res))) return;
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const result = await change(req, 'transaction.verify', String(id), null, null, () => reverifyTransaction(id));
    return res.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof RangeError) return res.status(404).json({ success: false, error: error.message });
    return fail(res, error);
  }
});

router.get('/insights/protocols', requireAdmin('viewer'), async (req, res) => {
  try {
    if (!(await recordsOn(res))) return;
    return res.json({ success: true, data: await protocolInsights(filtersSchema.parse(req.query)) });
  } catch (error) {
    if (badRange(res, error)) return;
    return fail(res, error);
  }
});

// Every Insights list as a file: everything its filters match, up to 100,000 rows, audited like the partner reports
const insightsFile = z.object({ format: z.enum(['csv', 'xlsx']).default('csv') });
router.get('/insights/export/:kind', requireAdmin('viewer'), async (req: AdminRequest, res) => {
  try {
    if (!(await recordsOn(res))) return;
    const kind = z
      .enum(['transactions', 'wallets', 'activity', 'daily', 'protocols'], { errorMap: () => ({ message: 'Unknown export' }) })
      .parse(req.params.kind);
    const { format } = insightsFile.parse({ format: Array.isArray(req.query.format) ? req.query.format[0] : req.query.format });
    const table =
      kind === 'transactions'
        ? await transactionsTable(transactionsSchema.parse(req.query))
        : kind === 'wallets'
          ? await walletsTable(walletsSchema.parse(req.query))
          : kind === 'activity'
            ? await activityTable(activitySchema.parse(req.query))
            : kind === 'daily'
              ? await daysTable(filtersSchema.parse(req.query))
              : await protocolsTable(filtersSchema.parse(req.query));
    await audit({
      actor: req.admin!.email,
      role: req.admin!.role,
      ip: clientIp(req),
      action: 'admin.export',
      target: `insights:${kind}`,
      after: { query: req.query, format, rows: table.rows.length },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.set('Content-Disposition', `attachment; filename="hermes-${kind}-${stamp}.${format}"`);
    res.set('X-Rows', String(table.rows.length));
    res.set('Cache-Control', 'no-store');
    if (format === 'csv') {
      res.set('Content-Type', 'text/csv; charset=utf-8');
      return res.send(tableCsv(table));
    }
    res.set('Content-Type', XLSX_TYPE);
    return res.send(tableXlsx(table, { title: `Hermes ${kind}, ${stamp}` }));
  } catch (error) {
    if (badRange(res, error)) return;
    return fail(res, error);
  }
});

router.get('/insights/pipeline', requireAdmin('viewer'), async (req, res) => {
  try {
    if (!(await recordsOn(res))) return;
    const days = [7, 14, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 14;
    return res.json({ success: true, data: await pipelineHealth(days) });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Public API: keys, usage, webhooks ----------

router.get('/api', requireAdmin('viewer'), async (_req, res) => {
  try {
    const [keys, usage, callers, webhooks, payments] = await Promise.all([
      listApiKeys(),
      apiUsageSummary(),
      apiCallersSummary(),
      adminWebhooks(),
      keyPaymentsSummary(),
    ]);
    return res.json({
      success: true,
      data: {
        keys,
        envKeys: envClients().map((c) => ({ id: c.id, name: c.name, perMinute: c.perMinute })),
        usage,
        callers,
        webhooks,
        webhooksOn: webhooksOn(),
        events: EVENT_NAMES,
        limits: { keyless: KEYLESS_PER_MINUTE, keyedDefault: DEFAULT_KEYED_PER_MINUTE },
        // Paid keys and x402 (services/api-pay.ts, key-orders.ts): what is on, and what came in
        payments: { ...(await paymentTerms()), summary: payments },
      },
    });
  } catch (error) {
    return fail(res, error);
  }
});

// A new key: shown in this answer once, then only its first characters
router.post('/api/keys', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = z
      .object({
        name: z.string().trim().min(2, 'Name the team or app').max(60),
        perMinute: z.number().int().min(60).max(6000).default(DEFAULT_KEYED_PER_MINUTE),
      })
      .parse(req.body);
    const made = await change(req, 'api.key-created', body.name, null, { name: body.name, perMinute: body.perMinute }, () =>
      createApiKey(body.name, body.perMinute, req.admin!.email)
    );
    return res.json({ success: true, data: made });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/api/keys/:id/revoke', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const id = String(req.params.id).slice(0, 40);
    const key = (await listApiKeys()).find((k) => k.id === id && !k.revokedAt);
    if (!key) throw new DepositError('No such key, or it was revoked already', 404);
    await change(req, 'api.key-revoked', id, { name: key.name, perMinute: key.perMinute }, null, () => revokeApiKey(id));
    return res.json({ success: true });
  } catch (error) {
    return fail(res, error);
  }
});

router.delete('/api/webhooks/:id', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const id = String(req.params.id).slice(0, 40);
    const hook = (await adminWebhooks()).find((w) => w.id === id);
    if (!hook) throw new DepositError('No such webhook', 404);
    await change(req, 'api.webhook-deleted', id, { client: hook.client, url: hook.url, events: hook.events }, null, () => deleteWebhook(null, id));
    return res.json({ success: true });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Partners: the partner API's keys and scope (the private notes) ----------

const protocolIds = z
  .array(z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,39}$/, 'A protocol id is lowercase letters, numbers and dashes'))
  .min(1, 'Pick at least one protocol')
  .max(10)
  .transform((ids) => [...new Set(ids)]);

router.get('/partners', requireAdmin('viewer'), async (_req, res) => {
  try {
    return res.json({
      success: true,
      data: { partners: await listPartners(), protocols: OFFERED_PROTOCOLS.map(protocolInfo), defaultPerMinute: DEFAULT_PARTNER_PER_MINUTE },
    });
  } catch (error) {
    return fail(res, error);
  }
});

// One partner, its calls and exports, and what its key reads over the last 30 days, the same answer its /overview gives
router.get('/partners/:id', requireAdmin('viewer'), async (req, res) => {
  try {
    const partner = await getPartner(String(req.params.id).slice(0, 40));
    if (!partner) throw new DepositError('No such partner', 404);
    const window = reportWindow({});
    const scope = { protocols: partner.protocols.map((p) => p.id), include: 'users' as const, walletLevel: partner.walletLevel, audience: 'partner' as const };
    const [activity, preview] = await Promise.all([partnerActivity(partner.id), scope.protocols.length ? partnerOverview(scope, window) : null]);
    return res.json({ success: true, data: { partner, ...activity, preview, window } });
  } catch (error) {
    return fail(res, error);
  }
});

// The Partners page's exports, made to hand to a partner: the daily report (a row per day) and the transactions (every
// deposit, Reroute in and withdrawal, with its wallet and signature), read the way a partner reads them, with exact
// counts. Every protocol Hermes routes to, or one partner's with ?partner=; users only unless ?include=all. An Excel
// workbook by default (dates, dollars, a Total row), or CSV. Each export writes its audit row first and isn't served
// without it.
const ADMIN_CSV_CAP = 100_000;
const exportQuery = z.object({
  partner: z.string().max(40).optional(),
  include: z.enum(['users', 'all']).default('users'),
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
  tz: z.string().max(64).optional(),
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
});

router.get('/partners/export/:kind', requireAdmin('viewer'), async (req: AdminRequest, res) => {
  try {
    if (!(await recordsOn(res))) return;
    const kind = z.enum(['daily', 'transactions'], { errorMap: () => ({ message: 'The export is daily or transactions' }) }).parse(req.params.kind);
    const q = exportQuery.parse(Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])));
    const partners = await listPartners();
    const partner = q.partner ? partners.find((p) => p.id === q.partner) : undefined;
    if (q.partner && !partner) throw new DepositError('No such partner', 404);
    const protocols = partner
      ? partner.protocols.map((p) => p.id)
      : [...new Set([...OFFERED_PROTOCOLS, ...partners.flatMap((p) => p.protocols.map((x) => x.id))])];
    if (!protocols.length) throw new DepositError('This partner has no protocol yet', 400);
    const window = reportWindow({ from: q.from, to: q.to, tz: q.tz });
    const scope: Scope = { protocols, include: q.include, walletLevel: true, audience: 'admin', asPartner: true };
    const who = partner?.name ?? 'Hermes';
    const table =
      kind === 'daily'
        ? await dailyReport(scope, window, `${who} daily`)
        : transactionsReport(
            scope,
            (await allTransactions(scope, window, {}, ADMIN_CSV_CAP)).filter(
              (r) => (r.verification_status === 'confirmed' || r.verification_status === 'finalized') && r.attribution_status === 'verified'
            ),
            `${who} transactions`
          );
    await audit({
      actor: req.admin!.email,
      role: req.admin!.role,
      ip: clientIp(req),
      action: 'admin.export',
      target: kind,
      after: { partner: partner?.id ?? 'every protocol', include: q.include, window, format: q.format, rows: table.rows.length },
    });
    const { first, last } = windowDays(window);
    const filename = `hermes-${slug(partner?.name ?? 'all-protocols')}-${kind}-${first}-to-${last}.${q.format}`;
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    res.set('X-Rows', String(table.rows.length));
    res.set('Cache-Control', 'no-store');
    if (q.format === 'csv') {
      res.set('Content-Type', 'text/csv; charset=utf-8');
      return res.send(tableCsv(table));
    }
    res.set('Content-Type', XLSX_TYPE);
    return res.send(tableXlsx(table, { title: `${who} ${kind === 'daily' ? 'daily report' : 'transactions'}, ${first} to ${last}` }));
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/partners', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = z.object({ name: z.string().trim().min(2, 'Name the partner').max(60), protocols: protocolIds }).parse(req.body);
    const id = await change(req, 'partner.created', body.name, null, body, () => createPartner(body.name, body.protocols, req.admin!.email));
    return res.json({ success: true, data: { id } });
  } catch (error) {
    if (error instanceof RangeError) return res.status(400).json({ success: false, error: error.message });
    return fail(res, error);
  }
});

router.put('/partners/:id', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = z
      .object({ name: z.string().trim().min(2).max(60).optional(), status: z.enum(['active', 'suspended']).optional(), walletLevel: z.boolean().optional() })
      .parse(req.body);
    const partner = await getPartner(String(req.params.id).slice(0, 40));
    if (!partner) throw new DepositError('No such partner', 404);
    const before = { name: partner.name, status: partner.status, walletLevel: partner.walletLevel };
    const action = body.walletLevel !== undefined ? 'partner.wallet-level' : body.status !== undefined ? `partner.${body.status}` : 'partner.updated';
    await change(req, action, partner.id, before, { ...before, ...body }, () => updatePartner(partner.id, body));
    return res.json({ success: true });
  } catch (error) {
    return fail(res, error);
  }
});

router.put('/partners/:id/protocols', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = z.object({ protocols: protocolIds }).parse(req.body);
    const partner = await getPartner(String(req.params.id).slice(0, 40));
    if (!partner) throw new DepositError('No such partner', 404);
    await change(req, 'partner.protocols', partner.id, partner.protocols.map((p) => p.id), body.protocols, () => setPartnerProtocols(partner.id, body.protocols));
    return res.json({ success: true });
  } catch (error) {
    return fail(res, error);
  }
});

// A new key for a partner: shown in this answer once, then only its first characters
router.post('/partners/:id/keys', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = z
      .object({ name: z.string().trim().min(2, 'Name the key').max(60), perMinute: z.number().int().min(10).max(600).default(DEFAULT_PARTNER_PER_MINUTE) })
      .parse(req.body);
    const partner = await getPartner(String(req.params.id).slice(0, 40));
    if (!partner) throw new DepositError('No such partner', 404);
    const made = await change(req, 'partner.key-created', partner.id, null, body, () => createPartnerKey(partner.id, body.name, body.perMinute, req.admin!.email));
    return res.json({ success: true, data: made });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/partners/:id/keys/:keyId/revoke', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const partner = await getPartner(String(req.params.id).slice(0, 40));
    const key = partner?.keys.find((k) => k.id === String(req.params.keyId) && !k.revokedAt);
    if (!partner || !key) throw new DepositError('No such key, or it was revoked already', 404);
    await change(req, 'partner.key-revoked', `${partner.id}/${key.id}`, { name: key.name }, null, () => revokePartnerKey(partner.id, key.id));
    return res.json({ success: true });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Audit ----------

router.get('/audit', requireAdmin('viewer'), async (req, res) => {
  try {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const before = req.query.before ? Number(req.query.before) : undefined;
    const action = req.query.action ? String(req.query.action).slice(0, 40) : undefined;
    const [rows, chain] = await Promise.all([auditRows({ limit, before, action }), verifyChain()]);
    return res.json({ success: true, data: { rows, chain } });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Access ----------

router.get('/access', requireAdmin('viewer'), async (req: AdminRequest, res) => {
  try {
    const [enrolled, sessions] = await Promise.all([enrolledAdmins(), listSessions()]);
    return res.json({
      success: true,
      data: {
        me: req.admin,
        admins: [...adminEmails()].map(([address, role]) => ({ email: address, role, enrolled: enrolled.has(address) })),
        allowlist: { ...allowlistStatus(), yourIp: clientIp(req) },
        origins: adminOrigins(),
        sessions: sessions.map((s) => ({ ...s, current: s.id === req.admin!.id })),
      },
    });
  } catch (error) {
    return fail(res, error);
  }
});

router.delete('/access/sessions/:id', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const id = String(req.params.id).slice(0, 32);
    await change(req, 'access.session-ended', id, null, null, () => endSession(id));
    return res.json({ success: true });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/access/reset-code', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = z.object({ email }).parse(req.body);
    const target = normalEmail(body.email);
    if (target === req.admin!.email) throw new DepositError("You can't reset your own authenticator while signed in with it", 400);
    await change(req, 'access.authenticator-reset', target, null, null, () => resetTotp(target));
    return res.json({ success: true });
  } catch (error) {
    return fail(res, error);
  }
});

// ---------- Burns and creator fees ----------

router.get('/burn/status', requireAdmin('viewer'), async (req, res) => {
  try {
    const owner = req.query.wallet ? wallet.parse(String(req.query.wallet)) : null;
    return res.json({ success: true, data: await burnStatus(owner) });
  } catch (error) {
    return fail(res, error);
  }
});

router.get('/burn/history', requireAdmin('viewer'), async (req, res) => {
  try {
    return res.json({ success: true, data: await burnHistory(req.query.fresh === '1') });
  } catch (error) {
    return fail(res, error);
  }
});

router.get('/burn/creator-fees', requireAdmin('viewer'), async (req, res) => {
  try {
    return res.json({ success: true, data: await creatorFees(req.query.fresh === '1') });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/burn/build', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = z
      .object({ wallet, account: wallet, amountRaw: z.string().regex(/^\d+$/).max(30), close: z.boolean() })
      .parse(req.body);
    const built = await buildBurn(body);
    await audit({
      actor: req.admin!.email,
      role: req.admin!.role,
      action: 'burn.built',
      target: built.mint,
      after: { amountRaw: built.amountRaw, decimals: built.decimals, close: built.close },
      ip: clientIp(req),
    });
    return res.json({ success: true, data: built });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/burn/sent', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = z.object({ signature: z.string().min(64).max(100), mint: wallet, amountRaw: z.string().regex(/^\d+$/).max(30), failed: z.boolean() }).parse(req.body);
    await audit({ actor: req.admin!.email, role: req.admin!.role, action: body.failed ? 'burn.failed' : 'burn.landed', target: body.mint, after: body, ip: clientIp(req) });
    return res.json({ success: true });
  } catch (error) {
    return fail(res, error);
  }
});

// A one-time Solana Pay link for the burn wallet's app to sign in, so the page can stay signed in on another browser
router.post('/burn/request', requireAdmin('owner'), async (req: AdminRequest, res) => {
  try {
    const body = z.object({ account: wallet, amountRaw: z.string().regex(/^\d+$/).max(30), close: z.boolean() }).parse(req.body);
    const made = createBurnRequest(body);
    // Hermes's own API address, never Render's: wallets judge a request by its domain, and an onrender.com host
    // reads as a stranger's site (Jupiter flagged it as a scam)
    const host = req.get('host') || '';
    const local = /^(localhost|127\.)/.test(host);
    const base = local ? `http://${host}` : (process.env.PUBLIC_API_URL || 'https://api.hermesagg.xyz').replace(/\/$/, '');
    const link = `${base}/burn-pay/${made.id}`;
    await audit({ actor: req.admin!.email, role: req.admin!.role, action: 'burn.requested', target: body.account, after: { amountRaw: body.amountRaw, close: body.close }, ip: clientIp(req) });
    return res.json({ success: true, data: { id: made.id, expiresAt: made.expiresAt, url: `solana:${encodeURIComponent(link)}` } });
  } catch (error) {
    return fail(res, error);
  }
});

router.get('/burn/request/:id', requireAdmin('owner'), async (req, res) => {
  return res.json({ success: true, data: burnRequestState(String(req.params.id)) });
});

export default router;
