import { Router, Request, Response } from 'express';
import { logger } from '../utils/logger';
import { HISTORY_RANGES, HistoryRange } from '../services/history';
import { livePeg, PEG_ATTRIBUTION, pegDetail, pegList } from '../services/peg';
import { marketRecord, stablePegs } from '../services/market-record';

const router = Router();

/**
 * GET /api/peg
 * The peg check: every listed staking token's value in its pool (Hermes, on chain) beside its market price (CoinGecko),
 * and the gap between them. Public data only, no wallet. The phone app reads it; so can anyone.
 */
router.get('/', async (_req: Request, res: Response) => {
  try {
    const list = await pegList();
    res.set('Cache-Control', 'public, max-age=30');
    return res.json({ success: true, peg: list });
  } catch (error) {
    logger.warn(`Peg check failed: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "Market prices didn't load. Try again." });
  }
});

/**
 * GET /api/peg/stable
 * USDC and USDT against $1 (CoinGecko): now, and the furthest an hourly price strayed in 90 days. Hermes's own apps show
 * it beside the USDC routes; CoinGecko's terms keep it out of /v1.
 */
router.get('/stable', async (_req: Request, res: Response) => {
  try {
    const list = await stablePegs();
    res.set('Cache-Control', 'public, max-age=60');
    return res.json({ success: true, stable: list });
  } catch (error) {
    logger.warn(`Stablecoin peg failed: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "Stablecoin prices didn't load. Try again." });
  }
});

/**
 * GET /api/peg/:id/record
 * A staking token's year on the market, from its deepest SOL pool's daily candles (GeckoTerminal through CoinGecko):
 * the furthest it closed under its own earlier high, the days 1% or more under, what it earned in SOL, and who holds it.
 */
router.get('/:id/record', async (req: Request, res: Response) => {
  try {
    const record = await marketRecord(String(req.params.id));
    if (!record) return res.status(404).json({ success: false, error: 'No listed staking token with that id' });
    res.set('Cache-Control', 'public, max-age=600');
    return res.json({ success: true, record });
  } catch (error) {
    logger.warn(`Market record failed for ${req.params.id}: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "The market record didn't load. Try again." });
  }
});

/**
 * GET /api/peg/:id/live
 * A staking token's market price against its value, from CoinGecko's price stream while someone watches (about every
 * 10 seconds), else its minute price. The site asks every few seconds while the price is on screen; asking keeps the
 * token on the stream for 90 seconds. `source` says which price answered.
 */
router.get('/:id/live', async (req: Request, res: Response) => {
  try {
    const peg = await livePeg(String(req.params.id));
    if (!peg) return res.status(404).json({ success: false, error: 'No listed staking token with that id' });
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, peg, attribution: PEG_ATTRIBUTION });
  } catch (error) {
    logger.warn(`Live peg failed for ${req.params.id}: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "The market price didn't load. Try again." });
  }
});

/**
 * GET /api/peg/:id?days=7|30|90
 * One staking token in full: the DEX pools it trades in (CoinGecko onchain data) and its market price against its value
 * over 7, 30 (the default) or 90 days.
 */
router.get('/:id', async (req: Request, res: Response) => {
  const days = Number(req.query.days ?? 30) as HistoryRange;
  if (!HISTORY_RANGES.includes(days)) {
    return res.status(400).json({ success: false, error: 'days must be 7, 30 or 90' });
  }
  try {
    const detail = await pegDetail(String(req.params.id), days);
    if (!detail) return res.status(404).json({ success: false, error: 'No listed staking token with that id' });
    res.set('Cache-Control', 'public, max-age=60');
    return res.json({ success: true, peg: detail, attribution: (await pegList()).attribution });
  } catch (error) {
    logger.warn(`Peg check failed for ${req.params.id}: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "Market prices didn't load. Try again." });
  }
});

export default router;
