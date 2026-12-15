import { Router, Request, Response } from 'express';
import { logger } from '../utils/logger';
import { HERMES_ROUTES, TOKENS } from '../registry/routes';
import { ONCHAIN_ATTRIBUTION } from '../services/market-record';
import { PEG_ATTRIBUTION } from '../services/peg';
import { dashboard, dexExists, poolDetail, PoolSort, sortedPools, tokenActivity, activityMeta } from '../services/solana-activity';
import { WINDOWS, Window } from '../services/solana-activity-metrics';
import { routeHasStakeMap, routeStakeGeography, solanaStakeGeography } from '../services/stake-geo';

/**
 * The Solana activity page (hermesagg.xyz/intelligence) and the globe in a route's Details: Hermes's tracked dataset of
 * Solana DEX pools (services/solana-activity.ts) and where Solana's stake runs (services/stake-geo.ts). Every figure is
 * worked out here; the page only draws it. CoinGecko's data stays on Hermes's own pages, so none of this is in /v1, MCP
 * or webhooks. Read only, every parameter checked and bounded, never a pass-through to a provider.
 */

const router = Router();

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const DEX = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SORTS: PoolSort[] = ['liquidity', 'volume', 'growth', 'new', 'turnover'];

const ATTRIBUTION = { price: PEG_ATTRIBUTION, onchain: ONCHAIN_ATTRIBUTION };

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function windowOf(req: Request, fallback: Window = '24h'): Parsed<Window> {
  const value = req.query.window;
  if (value === undefined || value === '') return { ok: true, value: fallback };
  return typeof value === 'string' && (WINDOWS as string[]).includes(value)
    ? { ok: true, value: value as Window }
    : { ok: false, error: 'window must be 24h, 7d or 30d' };
}

function filterOf(req: Request): Parsed<{ dex?: string; asset?: string }> {
  const dex = req.query.dex;
  const asset = req.query.asset;
  const out: { dex?: string; asset?: string } = {};
  if (dex !== undefined && dex !== '') {
    if (typeof dex !== 'string' || !DEX.test(dex)) return { ok: false, error: 'dex must be a DEX id, such as orca or raydium-clmm' };
    if (!dexExists(dex)) return { ok: false, error: 'No tracked pool on that DEX' };
    out.dex = dex;
  }
  if (asset !== undefined && asset !== '') {
    if (typeof asset !== 'string' || !ADDRESS.test(asset)) return { ok: false, error: 'asset must be a Solana token address' };
    out.asset = asset;
  }
  return { ok: true, value: out };
}

function intOf(value: unknown, fallback: number, min: number, max: number): Parsed<number> {
  if (value === undefined || value === '') return { ok: true, value: fallback };
  const parsed = typeof value === 'string' && /^\d{1,6}$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? { ok: true, value: parsed } : { ok: false, error: `must be a whole number from ${min} to ${max}` };
}

const bad = (res: Response, error: string) => res.status(400).json({ success: false, error });

// The data changes every 20 minutes at most: a minute's cache is plenty, a CDN may hold it a minute more
const cache = (res: Response) => res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=60');

/**
 * GET /api/intelligence?window=24h|7d|30d&dex=<id>&asset=<mint>
 * The page in one answer: the overview, volume and liquidity over time, by DEX, by token, the top pools by liquidity,
 * volume, growth and age, the pools and links for the globe, and the filter options.
 */
router.get('/', (req: Request, res: Response) => {
  const window = windowOf(req);
  if (!window.ok) return bad(res, window.error);
  const filter = filterOf(req);
  if (!filter.ok) return bad(res, filter.error);
  cache(res);
  return res.json({ success: true, ...dashboard(window.value, filter.value), attribution: ATTRIBUTION });
});

/**
 * GET /api/intelligence/pools?window&dex&asset&sort=liquidity|volume|growth|new|turnover&limit=1..50&offset=0..500
 */
router.get('/pools', (req: Request, res: Response) => {
  const window = windowOf(req);
  if (!window.ok) return bad(res, window.error);
  const filter = filterOf(req);
  if (!filter.ok) return bad(res, filter.error);
  const sort = req.query.sort ?? 'liquidity';
  if (typeof sort !== 'string' || !(SORTS as string[]).includes(sort)) return bad(res, `sort must be one of ${SORTS.join(', ')}`);
  const limit = intOf(req.query.limit, 25, 1, 50);
  if (!limit.ok) return bad(res, `limit ${limit.error}`);
  const offset = intOf(req.query.offset, 0, 0, 500);
  if (!offset.ok) return bad(res, `offset ${offset.error}`);
  const rows = sortedPools(window.value, filter.value, sort as PoolSort);
  cache(res);
  return res.json({
    success: true,
    meta: { ...activityMeta(), window: window.value, filter: filter.value, sort },
    total: rows.length,
    rows: rows.slice(offset.value, offset.value + limit.value),
    attribution: ATTRIBUTION,
  });
});

/** GET /api/intelligence/pools/:address?window — one tracked pool, its last 30 days and Hermes's readings today */
router.get('/pools/:address', (req: Request, res: Response) => {
  const address = String(req.params.address);
  if (!ADDRESS.test(address)) return bad(res, 'Not a Solana address');
  const window = windowOf(req);
  if (!window.ok) return bad(res, window.error);
  const detail = poolDetail(address, window.value);
  if (!detail) return res.status(404).json({ success: false, error: 'That pool isn’t in Hermes’s tracked dataset' });
  cache(res);
  return res.json({ success: true, ...detail, attribution: ATTRIBUTION });
});

/**
 * GET /api/intelligence/stake?route=<id>
 * Where Solana's stake runs by country, and where a staking route's own stake runs when one is asked for.
 */
router.get('/stake', async (req: Request, res: Response) => {
  const routeId = req.query.route;
  if (routeId !== undefined && (typeof routeId !== 'string' || !HERMES_ROUTES.some((r) => r.id === routeId))) {
    return bad(res, 'route must be a Hermes route id');
  }
  try {
    const [solana, route] = await Promise.all([solanaStakeGeography(), routeId ? routeStakeGeography(routeId as string) : Promise.resolve(undefined)]);
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=300');
    return res.json({
      success: true,
      solana,
      route: route === 'not-applicable' ? null : route ?? null,
      routeApplicable: route !== 'not-applicable',
      // The staking routes Hermes can place: each stakes with validators of its own
      routes: HERMES_ROUTES.filter(routeHasStakeMap).map((r) => ({ id: r.id, name: r.name, receipt: r.receipt?.symbol ?? null })),
    });
  } catch (error) {
    logger.warn(`Stake geography failed: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: 'Stake geography didn’t load. Try again.' });
  }
});

/**
 * GET /api/intelligence/route/:id?window
 * A route's Details in the app: where its stake runs (a staking route with its own validators), Solana's for the rest,
 * and the markets of the token it gives (a staking token) or takes (lending).
 */
router.get('/route/:id', async (req: Request, res: Response) => {
  const route = HERMES_ROUTES.find((r) => r.id === String(req.params.id));
  if (!route) return res.status(404).json({ success: false, error: 'No route with that id' });
  const window = windowOf(req, '7d');
  if (!window.ok) return bad(res, window.error);
  const mint = route.category === 'liquid-staking' && route.receipt ? route.receipt.mint : TOKENS[route.token].mint;
  try {
    const [stake, solana] = await Promise.all([routeStakeGeography(route.id), solanaStakeGeography()]);
    cache(res);
    return res.json({
      success: true,
      route: { id: route.id, name: route.name, category: route.category, token: route.token },
      stake: stake === 'not-applicable' ? null : stake,
      stakeScope: stake === 'not-applicable' ? 'solana' : 'route',
      solanaStake: solana,
      markets: tokenActivity(mint, window.value),
      attribution: ATTRIBUTION,
    });
  } catch (error) {
    logger.warn(`Route activity failed for ${route.id}: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: 'This route’s activity didn’t load. Try again.' });
  }
});

export default router;
