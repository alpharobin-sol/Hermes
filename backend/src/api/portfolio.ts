import { Router, Request, Response } from 'express';
import { PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { getPortfolio } from '../services/portfolio';
import { markWallet } from '../services/wallets';
import { pool } from '../services/db';
import { ROUTES, TOKENS, getRoute } from '../registry/routes';
import { claimFromBuild, openPass, passHolds } from '../services/history-pass';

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

// Every token Hermes routes, by mint: the deposit tokens and what lands in the wallet
const SYMBOLS = new Map<string, string>([
  ['So11111111111111111111111111111111111111112', 'SOL'],
  ...Object.values(TOKENS).map((token) => [token.mint, token.symbol] as [string, string]),
  ...ROUTES.flatMap((route) => (route.receipt ? [[route.receipt.mint, route.receipt.symbol] as [string, string]] : [])),
]);

// What the person did, in plain words. A step is the swap in a Pay with, a withdrawal into another token or a Reroute.
const ACTIONS: Record<string, string> = {
  deposit: 'Deposit',
  split: 'Split deposit',
  withdraw: 'Withdrawal',
  move: 'Reroute',
  'move-out': 'Reroute',
  step: 'Swap',
  gift: 'Gift sent',
  claim: 'Gift claimed',
};

/**
 * GET /api/portfolio/:address/history?before=<id>, with the x-history-pass header from POST .../history/pass
 * Everything this wallet did through Hermes that reached the chain, newest first, 30 at a time: deposits, splits,
 * withdrawals, Reroutes, swaps, gifts and claims, each with what left and reached the wallet, its state and its
 * signature. From Hermes's own record of the transactions it built (services/transactions.ts), which began on
 * 14 Dec 2026, so nothing before it shows. Only transactions that reached the chain: every one of them is public on
 * Solana with Hermes's mark, so this shows nothing the chain doesn't. Builds never signed are left out.
 */
// A History pass from a Hermes transaction the device built and the wallet signed, once it landed as built
router.post('/history/claim', async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const { id, signature } = req.body ?? {};
  if (typeof id !== 'string' || id.length > 100 || typeof signature !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) {
    return res.status(400).json({ success: false, error: 'Unknown transaction' });
  }
  try {
    const result = await claimFromBuild(id, signature);
    if (result === 'pending') return res.status(202).json({ success: false, pending: true });
    if (!result) return res.status(404).json({ success: false, error: 'Unknown transaction' });
    return res.json({ success: true, ...result });
  } catch {
    return res.status(503).json({ success: false, error: 'Try again' });
  }
});

router.post('/:address/history/pass', (req: Request, res: Response) => {
  let address: string;
  try {
    address = new PublicKey(req.params.address).toBase58();
  } catch {
    return res.status(400).json({ success: false, error: 'Invalid wallet address' });
  }
  res.set('Cache-Control', 'no-store');
  const { message, signature } = req.body ?? {};
  if (typeof message !== 'string' || typeof signature !== 'string' || message.length > 300 || signature.length > 400) {
    return res.status(400).json({ success: false, error: 'Sign the text from your wallet.' });
  }
  const result = openPass(address, message, signature);
  if ('error' in result) return res.status(401).json({ success: false, error: result.error });
  return res.json({ success: true, ...result });
});

router.get('/:address/history', async (req: Request, res: Response) => {
  let address: string;
  try {
    address = new PublicKey(req.params.address).toBase58();
  } catch {
    return res.status(400).json({ success: false, error: 'Invalid wallet address' });
  }
  res.set('Cache-Control', 'no-store');
  // Only the wallet's owner: a pass from a signed text (services/history-pass.ts)
  if (!passHolds(address, req.get('x-history-pass') ?? undefined)) {
    return res.status(401).json({ success: false, error: 'Sign with your wallet to see your history.', code: 'sign_required' });
  }
  if (!pool) return res.json({ success: true, history: null });
  const before = Number(req.query.before);
  const limit = 30;
  try {
    const { rows } = await pool.query(
      `select t.id, t.kind, t.route_id, t.from_route_id, t.token, t.requested_amount, t.verified_amount,
              coalesce(t.verified_usd, t.usd_value)::float as usd, t.status, t.signature, t.failure_reason, t.source,
              coalesce(t.block_time, t.created_at) as at,
              coalesce((select json_agg(json_build_object('mint', x.token_mint, 'amount', x.amount_decimal::float, 'direction', x.direction))
                          from transaction_transfers x where x.transaction_id = t.id), '[]'::json) as moved
         from transactions t join wallets w on w.id = t.wallet_id
        where w.address = $1 and t.signature is not null and t.status in ('confirmed', 'finalized', 'failed')
          and ($2::bigint is null or t.id < $2)
        order by t.id desc limit $3`,
      [address, Number.isFinite(before) && before > 0 ? before : null, limit + 1]
    );
    const items = rows.slice(0, limit).map((row) => {
      const route = getRoute(row.route_id);
      const from = row.from_route_id ? getRoute(row.from_route_id) : undefined;
      return {
        id: String(row.id),
        action: ACTIONS[row.kind] ?? 'Transaction',
        kind: row.kind,
        route: route ? { id: route.id, name: route.name, protocol: route.protocol } : null,
        from: from ? { id: from.id, name: from.name, protocol: from.protocol } : null,
        token: row.token,
        amount: Number(row.verified_amount ?? row.requested_amount),
        usd: row.usd === null ? null : Number(row.usd),
        moved: (row.moved as { mint: string; amount: number; direction: string }[])
          .filter((entry) => entry.amount !== 0)
          .map((entry) => ({
            symbol: SYMBOLS.get(entry.mint) ?? null,
            mint: entry.mint,
            amount: Math.abs(entry.amount),
            direction: entry.direction,
          })),
        state: row.status === 'failed' ? 'failed' : 'landed',
        signature: row.signature as string,
        at: new Date(row.at).toISOString(),
        app: row.source === 'android' ? 'android' : row.source === 'web' ? 'web' : null,
      };
    });
    return res.json({
      success: true,
      history: { items, next: rows.length > limit ? items[items.length - 1].id : null, since: '2026-12-14' },
    });
  } catch (error) {
    logger.warn(`History read failed: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "Your history didn't load. Try again." });
  }
});

export default router;
