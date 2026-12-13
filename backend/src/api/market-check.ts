import { Router, Request, Response } from 'express';
import { logger } from '../utils/logger';
import { liquidityDrains, MARKET_CHECK_ATTRIBUTION, marketCheck, marketPrices } from '../services/market-check';
import { ONCHAIN_ATTRIBUTION } from '../services/market-record';

const router = Router();

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * GET /api/market-check/prices?mints=a,b
 * CoinGecko's USD prices for up to 6 of the tokens Hermes's swaps touch: the apps value what a swap takes and what it
 * pays at these prices, the price check in every dialog. Hermes's own apps only; CoinGecko's terms keep it out of /v1.
 */
router.get('/prices', async (req: Request, res: Response) => {
  const mints = String(req.query.mints ?? '')
    .split(',')
    .map((mint) => mint.trim())
    .filter(Boolean);
  if (!mints.length || mints.length > 6 || !mints.every((mint) => MINT.test(mint))) {
    return res.status(400).json({ success: false, error: 'mints must be 1 to 6 token addresses, comma-separated' });
  }
  try {
    const prices = await marketPrices(mints);
    res.set('Cache-Control', 'public, max-age=30');
    return res.json({ success: true, prices, attribution: MARKET_CHECK_ATTRIBUTION });
  } catch (error) {
    logger.warn(`Market check prices failed: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "Prices didn't load from CoinGecko. Try again." });
  }
});

/**
 * GET /api/market-check/drains
 * Staking tokens whose DEX liquidity fell 35% or more from their high in the last day (GeckoTerminal's pools through
 * CoinGecko, Hermes's record in memory). The Android app's background check reads it for the drain alert.
 */
router.get('/drains', (_req: Request, res: Response) => {
  res.set('Cache-Control', 'public, max-age=60');
  return res.json({ success: true, drains: liquidityDrains(), attribution: ONCHAIN_ATTRIBUTION });
});

/**
 * GET /api/market-check/:id
 * Who controls a route's tokens (GeckoTerminal's flags and Hermes's read of each mint account) and, for a staking
 * token, where it trades with the selling that moves each market 2% (CoinGecko's tickers).
 */
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const check = await marketCheck(String(req.params.id));
    if (!check) return res.status(404).json({ success: false, error: 'No route with that id' });
    res.set('Cache-Control', 'public, max-age=300');
    return res.json({ success: true, check });
  } catch (error) {
    logger.warn(`Market check failed for ${req.params.id}: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "The market check didn't load. Try again." });
  }
});

export default router;
