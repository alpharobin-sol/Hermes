import { Router, Request, Response } from 'express';
import { logger } from '../utils/logger';
import { solanaNetwork } from '../config/runtime';
import { InputToken, TOKENS, getRoute } from '../registry/routes';
import { getYieldRoutes } from '../services/yields';
import { HISTORY_RANGES, HistoryRange, routeHistory, routeWatchHistory, WATCH_SINCE } from '../services/history';
import { marketChanges, marketTrackedSince } from '../services/market';

const router = Router();

/**
 * GET /api/yields?token=SOL
 * Live yield routes Hermes can deposit into, highest APY first. `token` filters by what the user deposits.
 * `all=true` adds the view-only routes the site hides for now.
 */
router.get('/', async (req: Request, res: Response) => {
  const token = req.query.token ? String(req.query.token).toUpperCase() : undefined;
  if (token && !(token in TOKENS)) {
    return res.status(400).json({ success: false, error: `Unsupported token: ${token}` });
  }

  try {
    const data = await getYieldRoutes(token as InputToken | undefined, req.query.all === 'true' || undefined);
    return res.json({
      success: true,
      network: solanaNetwork(),
      count: data.length,
      data,
    });
  } catch (error) {
    logger.error('Error fetching yields:', error);
    return res.status(500).json({ success: false, error: 'Failed to fetch yields' });
  }
});

/**
 * GET /api/yields/:id/history?days=7|30|90
 * One route's APY, TVL, deposits and Safety Score over time, from Hermes's own readings every 10 minutes (the median
 * of each hour, 6 hours or day; the score as its lowest), and the minute watch's signs on it in the same days. Feeds
 * the route's chart in the app, where each sign is a pin under the line. 503 when history is off.
 */
router.get('/:id/history', async (req: Request, res: Response) => {
  const route = getRoute(String(req.params.id));
  if (!route) return res.status(404).json({ success: false, error: 'Unknown route' });
  const days = Number(req.query.days ?? 30) as HistoryRange;
  if (!HISTORY_RANGES.includes(days)) {
    return res.status(400).json({ success: false, error: `days must be ${HISTORY_RANGES.join(', ')}` });
  }
  const [history, watch] = await Promise.all([routeHistory(route.id, days), routeWatchHistory(route.id, days)]);
  if (!history) return res.status(503).json({ success: false, error: 'Rate history is unavailable right now' });
  res.set('Cache-Control', 'public, max-age=300');
  // The watch's signs ride with the app's history for its chart; /v1 keeps its own shape
  return res.json({ success: true, data: { routeId: route.id, ...history, watch: watch ?? [], watchSince: WATCH_SINCE } });
});

/**
 * GET /api/yields/:id/changes
 * Changes to one route's market parameters (LTV, limits, fees, the rate curve, the price feed) over the last 90 days,
 * newest first, and when Hermes began keeping them. 503 when the record is off.
 */
router.get('/:id/changes', async (req: Request, res: Response) => {
  const route = getRoute(String(req.params.id));
  if (!route) return res.status(404).json({ success: false, error: 'Unknown route' });
  try {
    const [changes, since] = await Promise.all([marketChanges(route), marketTrackedSince(route.id)]);
    if (!changes) return res.status(503).json({ success: false, error: 'The change record is unavailable right now' });
    res.set('Cache-Control', 'public, max-age=300');
    return res.json({ success: true, data: { routeId: route.id, since, changes } });
  } catch (error) {
    logger.error('Error reading market changes:', error);
    return res.status(500).json({ success: false, error: 'Failed to read changes' });
  }
});

export default router;
