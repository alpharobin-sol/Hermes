import { Router, Request, Response } from 'express';
import { PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { getPortfolio, solMarketPrice } from '../services/portfolio';
import { getYieldRoutes } from '../services/yields';
import { PEG_ATTRIBUTION } from '../services/peg';

const router = Router();

/**
 * GET /api/widget and /api/widget/:address
 * What the Android app's home screen widget shows, in one small answer: SOL's price with its 24-hour move (CoinGecko,
 * Jupiter when CoinGecko has none fresh), the top rated route with the best APY for SOL and for USDC, and with an
 * address, what that wallet holds across Hermes's routes and its move over 24 hours from prices alone. The widget asks
 * about every 30 minutes; the wallet's read is Portfolio's own, kept a minute, and isn't counted as a visit.
 */
const TOKENS = ['SOL', 'USDC'] as const;

async function widget(address: string | null) {
  const [sol, routes, portfolio] = await Promise.all([
    solMarketPrice().catch(() => null),
    getYieldRoutes().catch(() => []),
    address ? getPortfolio(address).catch(() => null) : Promise.resolve(null),
  ]);
  const top = TOKENS.flatMap((token) => {
    const best = routes
      .filter((route) => route.token === token && route.topRated && route.safety)
      .sort((a, b) => b.apy - a.apy)[0];
    return best ? [{ token, id: best.id, name: best.name, apy: best.apy, safety: best.safety!.score }] : [];
  });
  return {
    sol,
    top,
    portfolio:
      address === null
        ? null
        : portfolio
          ? {
              totalUsd: portfolio.totalUsd,
              change24h: portfolio.totalChange24h,
              positions: portfolio.positions.length,
              partial: portfolio.unavailable.length > 0,
            }
          : { totalUsd: null, change24h: null, positions: 0, partial: true },
    attribution: PEG_ATTRIBUTION,
    updatedAt: new Date().toISOString(),
  };
}

async function answer(res: Response, address: string | null) {
  try {
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, widget: await widget(address) });
  } catch (error) {
    logger.warn(`Widget failed: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "The widget's data didn't load." });
  }
}

router.get('/', (_req: Request, res: Response) => answer(res, null));

router.get('/:address', (req: Request, res: Response) => {
  let address: string;
  try {
    address = new PublicKey(req.params.address).toBase58();
  } catch {
    return res.status(400).json({ success: false, error: 'Invalid wallet address' });
  }
  return answer(res, address);
});

export default router;
