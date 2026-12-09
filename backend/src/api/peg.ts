import { Router, Request, Response } from 'express';
import { logger } from '../utils/logger';
import { HISTORY_RANGES, HistoryRange } from '../services/history';
import { pegDetail, pegList } from '../services/peg';

const router = Router();

/**
 * GET /api/peg
 * Peg watch: every listed staking token's value in its pool (Hermes, on chain) beside its market price (CoinGecko),
 * and the gap between them. Public data only, no wallet. The phone app reads it; so can anyone.
 */
router.get('/', async (_req: Request, res: Response) => {
  try {
    const list = await pegList();
    res.set('Cache-Control', 'public, max-age=30');
    return res.json({ success: true, peg: list });
  } catch (error) {
    logger.warn(`Peg watch failed: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "Peg watch didn't load. Try again." });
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
    logger.warn(`Peg watch failed for ${req.params.id}: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "Peg watch didn't load. Try again." });
  }
});

export default router;
