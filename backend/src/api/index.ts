import { burnPayRouter } from '../admin/burn-pay';
import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { logger } from '../utils/logger';
import yieldsRouter from './yields';
import depositRouter from './deposit';
import alertsRouter from './alerts';
import namesRouter from './names';
import portfolioRouter from './portfolio';
import widgetRouter from './widget';
import withdrawRouter from './withdraw';
import claimRouter from './claim';
import moveRouter from './move';
import pegRouter from './peg';
import marketCheckRouter from './market-check';
import tokenRouter from './token';
import { reportsRouter } from './reports';
import analyticsRouter from './analytics';
import { noteInstall, notePhone } from '../services/android-installs';
import { trackSource } from '../services/request-source';
import { apiLimiter, expensiveGlobalLimiter, expensivePerClientLimiter, EXPENSIVE_PATHS } from './rate-limit';
import { historyEnabled, lastSnapshot } from '../services/history';
import { talaWebhook } from '../tala';
import statusRouter from './status';
import intelligenceRouter from './intelligence';
import v1Router from './v1';
import mcpRouter, { mcpParseError } from './mcp';
import adminRouter, { adminCors } from '../admin/router';
import partnerRouter from './partner';
import keysRouter from './keys';
import { COMMIT } from '../config/runtime';

export function createApp(): Express {
  const app = express();

  // Cloudflare then Render sit in front, so the client IP comes from the forwarded headers, not the socket
  app.set('trust proxy', 1);

  // Security middleware
  app.use(helmet());
  
  // CORS. The admin API has its own, for the dashboard's origin only (admin/router.ts).
  const publicCors = cors({
    // Comma-separated list, e.g. "https://www.hermesagg.xyz,https://hermes-three-beta.vercel.app"
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim()) : '*',
    // Credentials can't go with a wildcard origin. Only allow them once CORS_ORIGIN names the sites.
    credentials: !!process.env.CORS_ORIGIN,
  });
  // The public API (/v1) is read only and keyless by default, so any site may call it, never with credentials
  // x402's headers too, so an agent in a browser can pay per call (api/x402.ts)
  const X402_IN = ['PAYMENT-SIGNATURE', 'X-PAYMENT'];
  const X402_OUT = ['PAYMENT-REQUIRED', 'PAYMENT-RESPONSE', 'X-PAYMENT-RESPONSE'];
  const openCors = cors({
    origin: '*',
    methods: ['GET', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'x-api-key', ...X402_IN],
    exposedHeaders: X402_OUT,
    maxAge: 86_400,
  });
  // The MCP server (/mcp) is as open, with the headers MCP clients send and POST for its JSON-RPC
  const mcpCors = cors({
    origin: '*',
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept', 'Authorization', 'x-api-key', 'Mcp-Session-Id', 'MCP-Protocol-Version', 'Last-Event-ID', ...X402_IN],
    exposedHeaders: ['Mcp-Session-Id', ...X402_OUT],
    maxAge: 86_400,
  });
  const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);
  // The partner API sends no CORS headers at all: it is for partners' servers, never a browser page (api/partner.ts).
  // The admin's own CORS goes first on its paths, so a refusal from any layer below still reaches the dashboard.
  app.use((req: Request, res: Response, next: NextFunction) =>
    under(req.path, '/api/admin')
      ? adminCors(req, res, next)
      : under(req.path, '/partner-api')
        ? next()
        : under(req.path, '/v1')
          ? openCors(req, res, next)
          : under(req.path, '/mcp')
            ? mcpCors(req, res, next)
            : publicCors(req, res, next)
  );
  
  // Compression
  app.use(compression());
  
  // Body parsing
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  
  // Request logging: the method and the path, with any segment long enough to be a wallet address or an alert code
  // masked, and no IP or query (the Privacy page, /docs/privacy, says so)
  app.use((req: Request, _res: Response, next: NextFunction) => {
    logger.info(`${req.method} ${req.path.replace(/[^/]{21,}/g, ':id')}`);
    next();
  });
  
  // Health check
  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      // The deployed commit (Render sets RENDER_GIT_COMMIT), so a deploy can be checked from outside
      commit: COMMIT,
      // Hermes's own rate history (DATABASE_URL): whether it is on and when it last recorded
      history: { enabled: historyEnabled(), lastSnapshot: lastSnapshot() },
    });
  });
  
  // Tala, the Telegram group's bot: Telegram posts updates here, checked by a secret header. It sits outside /api,
  // so the API's rate limits never hold Telegram back.
  const tala = talaWebhook();
  if (tala) app.post(tala.path, tala.handler);

  // Rate limits: every /api endpoint per client, and a tighter per-client plus a global cap on the ones that
  // read the chain or call Jupiter. /health is above this line, so UptimeRobot's pings are never limited.
  app.use('/api', apiLimiter);
  app.use(EXPENSIVE_PATHS, expensiveGlobalLimiter, expensivePerClientLimiter);

  // Hermes for Android: its calls go into the day's count of phones, and the site passes on each app open, read from the
  // app's update check (frontend/app/android/updates/route.ts)
  app.use('/api', (req: Request, _res: Response, next: NextFunction) => {
    notePhone(req);
    next();
  });
  // The app or the website, kept with the transactions, refused builds and send reports the request leads to
  app.use('/api', trackSource);
  app.post('/api/android/opens', (req: Request, res: Response) => {
    const ok = noteInstall(req.body?.id, req.body?.version);
    res.status(ok ? 202 : 400).json({ success: ok });
  });

  // The public API, with its own limits (api/v1.ts), and the same answers as MCP tools for AI agents (api/mcp.ts)
  app.use('/burn-pay', burnPayRouter);
  app.use('/v1', v1Router);
  app.use('/mcp', mcpRouter);
  app.use('/mcp', mcpParseError);
  // The partner API: protocols Hermes routes to read the activity Hermes sent them, with a key from a Hermes admin
  app.use('/partner-api/v1', partnerRouter);

  // API routes
  app.use('/api/yields', yieldsRouter);
  app.use('/api/deposit', depositRouter);
  app.use('/api/alerts', alertsRouter);
  app.use('/api/names', namesRouter);
  app.use('/api/portfolio', portfolioRouter);
  app.use('/api/widget', widgetRouter);
  app.use('/api/withdraw', withdrawRouter);
  // Claim links: a position gifted through a link (services/claim-links.ts)
  app.use('/api/claim', claimRouter);
  app.use('/api/move', moveRouter);
  app.use('/api/peg', pegRouter);
  app.use('/api/market-check', marketCheckRouter);
  app.use('/api/token', tokenRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/intelligence', intelligenceRouter);
  // The app's in-app events for the admin, sent only after Accept All (services/events.ts)
  app.use('/api/analytics', analyticsRouter);
  // Public API keys a developer gets on the Docs API page, with a code by email
  app.use('/api/keys', keysRouter);
  app.use('/api', statusRouter);
  // The admin dashboard (admin.hermesagg.xyz): off unless ADMIN_EMAILS, ADMIN_SECRET, RESEND_API_KEY and DATABASE_URL are set
  app.use('/api/admin', adminRouter);
  
  // 404 handler
  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: 'Route not found',
    });
  });
  
  // Error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logger.error('Unhandled error:', err);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  });
  
  return app;
}

export default createApp;
