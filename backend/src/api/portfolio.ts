import { Router, Request, Response } from 'express';
import { PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { getPortfolio } from '../services/portfolio';
import { markWallet } from '../services/wallets';
import { pool } from '../services/db';

const router = Router();

/**
 * GET /api/portfolio/:address
 * What the wallet holds in each route Hermes lists, what it is worth and what it has earned. ?fresh=1 reads it again
 * instead of the minute-old answer: the refresh button, and right after a transaction.
 */
router.get('/:address', async (req: Request, res: Response) => {
  let address: string;
  try {
    address = new PublicKey(req.params.address).toBase58();
  } catch {
    return res.status(400).json({ success: false, error: 'Invalid wallet address' });
  }
  // Counted for the admin's Users page as a sketch, never kept
  markWallet(address, 'portfolio');
  try {
    const portfolio = await getPortfolio(address, req.query.fresh === '1');
    // Never kept by the browser: a refresh must reach the API
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, portfolio });
  } catch (error) {
    logger.warn(`Portfolio failed for ${address}: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "Your positions didn't load. Try again." });
  }
});

/**
 * GET /api/portfolio/:address/saved
 * What Hermes's route choice saved this wallet on deposits, withdrawals and Reroutes that landed: on each, what the path it took was expected to
 * land over the best other path Hermes quoted for it, in dollars when it was built. Read from Hermes's own record of
 * the transactions it built (services/transactions.ts), so only deposits since that record began count.
 */
router.get('/:address/saved', async (req: Request, res: Response) => {
  let address: string;
  try {
    address = new PublicKey(req.params.address).toBase58();
  } catch {
    return res.status(400).json({ success: false, error: 'Invalid wallet address' });
  }
  res.set('Cache-Control', 'no-store');
  if (!pool) return res.json({ success: true, saved: null });
  try {
    const { rows } = await pool.query(
      `select coalesce(sum(t.saved_usd), 0)::float as usd,
              count(*) filter (where t.saved_amount > 0)::int as routed,
              count(*)::int as deposits
         from transactions t join wallets w on w.id = t.wallet_id
        where w.address = $1 and t.kind in ('deposit', 'split', 'withdraw', 'move', 'move-out') and t.status in ('confirmed', 'finalized')`,
      [address]
    );
    const r = rows[0];
    return res.json({ success: true, saved: { usd: r.usd, routed: r.routed, deposits: r.deposits, hermesFeeUsd: 0 } });
  } catch (error) {
    logger.warn(`Saved read failed: ${error instanceof Error ? error.message : error}`);
    return res.json({ success: true, saved: null });
  }
});

export default router;
