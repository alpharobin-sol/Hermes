import { Router, Request, Response, NextFunction } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { logger } from '../utils/logger';
import { getRoute } from '../registry/routes';
import { audit } from '../admin/audit';
import { countPartnerCall, PartnerClient, partnerForKey, recordExport } from '../services/partners';
import {
  activity,
  allTransactions,
  assets,
  CSV_COLUMNS,
  DEFINITIONS_VERSION,
  meta,
  opportunities,
  overview,
  ReportError,
  reportWindow,
  ReportWindow,
  Scope,
  toCsv,
  transactionBySignature,
  transactions,
  volume,
} from '../services/reporting';

/**
 * THE PARTNER API
 * https://api.hermesagg.xyz/partner-api/v1, for protocols Hermes routes to (docs/PARTNERS.md, /docs/partner-api):
 * the activity Hermes sent into and out of the partner's own protocols, read only.
 * - GET only. Any other method answers 405, and nothing here writes but the usage count and the export log.
 * - Authorization: Bearer hpk_... A key a Hermes admin issued; its partner, protocols and limit are read from the
 *   database on every request, so a revoked key or a suspended partner is refused at once.
 * - No CORS headers: it is for a partner's servers, never a browser page.
 * - Scope comes from the key. A protocol or route outside it answers 403 and counts nothing.
 * - CSV from the same endpoints with ?format=csv or Accept: text/csv. Every CSV is logged and audited.
 */

const router = Router();
const CSV_CAP = 100_000;

const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message } });

router.use((req: Request, res: Response, next: NextFunction) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.set('Allow', 'GET');
    return fail(res, 405, 'method_not_allowed', 'The partner API is read only: GET only.');
  }
  return next();
});

// Before a key is known: per address, so guessing keys is slow
router.use(
  rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: Request) => {
      const forwarded = req.headers['cf-connecting-ip'];
      const ip = Array.isArray(forwarded) ? forwarded[0] : forwarded;
      return `partner-ip:${ipKeyGenerator(ip || req.ip || 'unknown')}`;
    },
    handler: (_req, res) => fail(res, 429, 'rate_limited', 'Too many requests from this address.'),
    validate: { keyGeneratorIpFallback: false },
  })
);

const clientOf = (res: Response): PartnerClient => res.locals.partner;

router.use(async (req: Request, res: Response, next: NextFunction) => {
  const auth = req.headers.authorization;
  const token = typeof auth === 'string' ? auth.replace(/^\s*Bearer\s+/i, '').trim() : '';
  if (!token) return fail(res, 401, 'unauthorized', 'Send your partner key as Authorization: Bearer hpk_...');
  try {
    const found = await partnerForKey(token);
    if ('refused' in found) {
      if (found.refused === 'suspended') return fail(res, 403, 'partner_suspended', 'This partner is suspended. Write to team@hermesagg.xyz.');
      if (found.refused === 'no_protocols') return fail(res, 403, 'no_protocols', 'No protocols are set for this partner yet. Write to team@hermesagg.xyz.');
      return fail(res, 401, 'unauthorized', 'This key is not valid, or it was revoked.');
    }
    res.locals.partner = found.client;
    return next();
  } catch (error) {
    logger.warn(`Partner key not read: ${error instanceof Error ? error.message : error}`);
    return fail(res, 503, 'unavailable', 'The partner API is unavailable right now. Try again in a minute.');
  }
});

router.use(
  rateLimit({
    windowMs: 60_000,
    limit: (_req: Request, res: Response) => clientOf(res).perMinute,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (_req: Request, res: Response) => `partner-key:${clientOf(res).keyId}`,
    handler: (_req, res) => fail(res, 429, 'rate_limited', `Too many requests. This key's limit is ${clientOf(res).perMinute} a minute.`),
    validate: { keyGeneratorIpFallback: false },
  })
);

// ---------- Scope and query ----------

const one = (value: unknown) => (Array.isArray(value) ? value[0] : value);

/** The key's scope, narrowed by ?protocol= when the protocol is one of its own. Anything else is refused. */
function scopeOf(req: Request, res: Response): Scope {
  const client = clientOf(res);
  const asked = one(req.query.protocol);
  let protocols = client.protocols;
  if (asked !== undefined) {
    if (typeof asked !== 'string' || !client.protocols.includes(asked)) throw new ReportError(403, 'out_of_scope', 'That protocol is not one this key reads.');
    protocols = [asked];
  }
  const opportunity = one(req.query.opportunity);
  if (opportunity !== undefined) {
    const route = typeof opportunity === 'string' ? getRoute(opportunity) : undefined;
    if (!route || !protocols.includes(route.protocol)) throw new ReportError(403, 'out_of_scope', 'That opportunity is not one this key reads.');
  }
  return { protocols, include: 'users', walletLevel: client.walletLevel, audience: 'partner' };
}

const windowFrom = (req: Request): ReportWindow => reportWindow({ from: one(req.query.from), to: one(req.query.to), tz: one(req.query.tz) });

function wantsCsv(req: Request): boolean {
  const format = one(req.query.format);
  if (format !== undefined && format !== 'csv' && format !== 'json') throw new ReportError(400, 'bad_request', 'format is csv or json');
  if (format === 'csv') return true;
  if (format === 'json') return false;
  return /text\/csv/i.test(String(req.headers.accept ?? ''));
}

const txQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  asset: z.string().max(64).optional(),
  type: z.enum(['deposit', 'withdrawal', 'reroute']).optional(),
  status: z.enum(['submitted', 'confirmed', 'finalized', 'failed', 'expired']).optional(),
  attribution: z.enum(['verified', 'pending', 'rejected']).optional(),
  method: z.enum(['protocol_program', 'market_purchase', 'market_sale']).optional(),
  opportunity: z.string().max(64).optional(),
  leg: z.enum(['in', 'out']).optional(),
});

function handle(endpoint: string, run: (req: Request, res: Response, scope: Scope, window: ReportWindow, csv: boolean) => Promise<void>) {
  return async (req: Request, res: Response) => {
    try {
      const csv = wantsCsv(req);
      countPartnerCall(clientOf(res).keyId, csv ? `${endpoint}.csv` : endpoint);
      const scope = scopeOf(req, res);
      await run(req, res, scope, windowFrom(req), csv);
      return undefined;
    } catch (error) {
      if (error instanceof ReportError) return fail(res, error.status, error.code, error.message);
      if (error instanceof z.ZodError) return fail(res, 400, 'bad_request', error.errors[0]?.message ?? 'Invalid query');
      logger.error(`Partner API ${endpoint} failed:`, error);
      return fail(res, 500, 'internal', 'Something went wrong. Try again, or write to team@hermesagg.xyz.');
    }
  };
}

/** A CSV answer: logged as an export and in the audit log first; an export the log can't record isn't served */
async function sendCsv(req: Request, res: Response, kind: string, scope: Scope, window: ReportWindow, columns: string[], rows: Record<string, unknown>[]) {
  const client = clientOf(res);
  const filters = Object.fromEntries(Object.entries(req.query).filter(([key]) => key !== 'format' && key !== 'cursor'));
  const info = await meta(scope, window);
  await audit({
    actor: `partner:${client.partnerId}`,
    role: 'partner',
    action: 'partner.export',
    target: kind,
    after: { key: client.keyId, rows: rows.length, filters, window },
  });
  await recordExport(client, kind, { ...filters, window }, rows.length);
  const header = {
    'Hermes partner export': kind,
    generated_at: info.generatedAt,
    partner: client.partnerName,
    protocols: scope.protocols.join(' '),
    from: window.from,
    to: window.to,
    timezone: window.tz,
    filters,
    records_through: info.freshness.recordsThrough ?? '',
    pending: info.freshness.pending,
    unresolved: info.freshness.unresolved,
    definitions_version: DEFINITIONS_VERSION,
    definitions: 'https://www.hermesagg.xyz/docs/partner-api#definitions',
    wallet_level: scope.walletLevel ? 'on' : 'off',
  };
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="hermes-${kind}-${window.from.slice(0, 10)}.csv"`);
  res.send(toCsv(header, columns, rows));
}

// ---------- Endpoints ----------

router.get(
  '/me',
  handle('me', async (_req, res, scope, window) => {
    const client = clientOf(res);
    res.json({
      data: { partner: client.partnerName, protocols: client.protocols, walletLevel: client.walletLevel, perMinute: client.perMinute },
      meta: await meta(scope, window),
    });
  })
);

router.get(
  '/overview',
  handle('overview', async (req, res, scope, window, csv) => {
    const data = await overview(scope, window);
    if (!csv) return void res.json({ data, meta: await meta(scope, window) });
    const flat: Record<string, unknown>[] = [];
    const walk = (prefix: string, value: unknown) => {
      if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(prefix ? `${prefix}.${k}` : k, v);
      else flat.push({ metric: prefix, value });
    };
    walk('', data);
    await sendCsv(req, res, 'overview', scope, window, ['metric', 'value'], flat);
  })
);

router.get(
  '/activity',
  handle('activity', async (req, res, scope, window, csv) => {
    const data = await activity(scope, window);
    if (!csv) return void res.json({ data, meta: await meta(scope, window) });
    const columns = ['day', 'transactingWallets', 'interactingWallets', 'interactions', 'routeOpens', 'deposits', 'withdrawals', 'reroutes'];
    await sendCsv(req, res, 'activity', scope, window, columns, data.days);
  })
);

router.get(
  '/volume',
  handle('volume', async (req, res, scope, window, csv) => {
    const data = await volume(scope, window);
    if (!csv) return void res.json({ data, meta: await meta(scope, window) });
    await sendCsv(req, res, 'volume', scope, window, ['day', 'leg', 'method', 'asset', 'assetMint', 'transactions', 'amount', 'usd'], data.rows as unknown as Record<string, unknown>[]);
  })
);

router.get(
  '/assets',
  handle('assets', async (req, res, scope, window, csv) => {
    const data = await assets(scope, window);
    if (!csv) return void res.json({ data, meta: await meta(scope, window) });
    const rows = data.map((a) => ({
      asset: a.asset,
      asset_mint: a.assetMint,
      wallets: a.wallets,
      in_legs: a.inflow.legs,
      in_amount: a.inflow.amount,
      in_usd: a.inflow.usd,
      in_protocol_program_amount: a.inflow.protocolProgramAmount,
      in_market_purchase_amount: a.inflow.marketPurchaseAmount,
      out_legs: a.outflow.legs,
      out_amount: a.outflow.amount,
      out_usd: a.outflow.usd,
      out_protocol_program_amount: a.outflow.protocolProgramAmount,
      out_market_sale_amount: a.outflow.marketSaleAmount,
    }));
    await sendCsv(req, res, 'assets', scope, window, Object.keys(rows[0] ?? { asset: '', asset_mint: '' }), rows);
  })
);

router.get(
  '/opportunities',
  handle('opportunities', async (req, res, scope, window, csv) => {
    const data = await opportunities(scope, window);
    if (!csv) return void res.json({ data, meta: await meta(scope, window) });
    const rows = data.map((o) => ({
      opportunity_id: o.opportunityId,
      name: o.name,
      asset: o.asset,
      route_opens: o.routeOpens,
      detail_views: o.detailViews,
      quotes_opened: o.quotesOpened,
      quotes_left_unsigned: o.quotesLeftUnsigned,
      wallets: o.wallets,
      deposits: o.deposits,
      withdrawals: o.withdrawals,
      reroutes_in: o.reroutesIn,
      reroutes_out: o.reroutesOut,
      in_usd: o.inflow.usd,
      in_protocol_program_usd: o.inflow.protocolProgram.usd,
      in_market_purchase_usd: o.inflow.marketPurchase.usd,
      out_usd: o.outflow.usd,
      out_protocol_program_usd: o.outflow.protocolProgram.usd,
      out_market_sale_usd: o.outflow.marketSale.usd,
      receipt_symbol: o.receipt?.symbol ?? null,
      receipt_in: o.receipt?.in ?? null,
      receipt_out: o.receipt?.out ?? null,
    }));
    await sendCsv(req, res, 'opportunities', scope, window, Object.keys(rows[0] ?? { opportunity_id: '' }), rows);
  })
);

router.get(
  '/transactions',
  handle('transactions', async (req, res, scope, window, csv) => {
    const query = txQuery.parse(Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, one(v)])));
    if (!csv) {
      const page = await transactions(scope, window, query);
      return void res.json({ data: page.records, meta: { ...(await meta(scope, window)), nextCursor: page.nextCursor } });
    }
    const { cursor: _cursor, limit: _limit, ...filters } = query;
    const rows = await allTransactions(scope, window, filters, CSV_CAP);
    await sendCsv(req, res, 'transactions', scope, window, CSV_COLUMNS, rows as unknown as Record<string, unknown>[]);
  })
);

router.get(
  '/transactions/:signature',
  handle('transactions/:signature', async (req, res, scope, window) => {
    if (!scope.walletLevel)
      throw new ReportError(403, 'wallet_level_off', 'Looking up a transaction by its signature needs wallet-level detail, which is off for this partner.');
    const signature = String(req.params.signature);
    if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) throw new ReportError(400, 'bad_request', 'That is not a transaction signature.');
    const legs = await transactionBySignature(scope, signature);
    if (!legs) throw new ReportError(404, 'not_found', 'No transaction with that signature in your scope.');
    res.json({ data: legs, meta: await meta(scope, window) });
  })
);

router.use((_req: Request, res: Response) => fail(res, 404, 'not_found', 'No such endpoint. See https://www.hermesagg.xyz/docs/partner-api'));

export default router;
