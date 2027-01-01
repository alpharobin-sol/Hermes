import { Router, Request, Response } from 'express';
import { logger } from '../utils/logger';
import { hermesToken } from '../services/hermes-token';

const router = Router();

/**
 * GET /api/token
 * $HERMES for the site's /token page: the mint on chain, the market from Jupiter, where it trades from DEX Screener, who
 * holds it on chain, and burns from the burn wallet. Each part is null when its source fails. Public data only.
 */
router.get('/', async (_req: Request, res: Response) => {
  try {
    const token = await hermesToken();
    res.set('Cache-Control', 'public, max-age=30');
    return res.json({ success: true, token });
  } catch (error) {
    logger.warn(`$HERMES read failed: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "The token's data didn't load. Try again." });
  }
});

export default router;
