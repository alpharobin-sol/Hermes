import { createHash } from 'crypto';
import { Router, Request, Response } from 'express';
import { PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { getPortfolio } from '../services/portfolio';
import { markWallet } from '../services/wallets';
import { pool } from '../services/db';
import { ROUTES, TOKENS, getRoute } from '../registry/routes';
import { claimFromBuild, openPass, passHolds } from '../services/history-pass';
import { clientKey } from './rate-limit';
import { chainHistory, hermesBuilt, symbolsFor } from '../services/wallet-history';

// History is open to the connected wallet (owner's call, 31 Dec 2026), like a block explorer: every successful
// transaction of the wallet, read from the chain (services/wallet-history.ts), Hermes's own ones labelled. So nobody can walk Hermes for many wallets' activity, one visitor reads at most 5 different wallets an
// hour (more pages of the same wallet don't count). A wallet with a pass (a sign-in or a transaction made there) is
// never counted. Kept in memory as a hash of the visitor, gone within the hour.
const HISTORY_WALLETS_PER_HOUR = Number(process.env.HISTORY_WALLETS_PER_HOUR || 5);
// Two more caps, so scraping stays slow even from many addresses: 20 page loads per visitor in 10 minutes, and 500
// different wallets an hour across every visitor without a pass (a wallet's own owner, with a pass, is never held)
const HISTORY_PAGES_PER_10_MIN = 20;
const HISTORY_WALLETS_ALL_PER_HOUR = Number(process.env.HISTORY_WALLETS_ALL_PER_HOUR || 500);
const historyPages = new Map<string, number[]>();
let historyAll = { since: Date.now(), wallets: new Set<string>() };
const historyLooks = new Map<string, { since: number; wallets: Set<string> }>();
function historyAllowed(visitor: string, address: string): boolean {
  const now = Date.now();
  const key = createHash('sha256').update(visitor).digest('base64url');
  let entry = historyLooks.get(key);
  if (!entry || now - entry.since > 3_600_000) {
    entry = { since: now, wallets: new Set() };
    historyLooks.set(key, entry);
  }
  if (historyLooks.size > 50_000) for (const [k, v] of historyLooks) if (now - v.since > 3_600_000) historyLooks.delete(k);
  const pages = (historyPages.get(key) ?? []).filter((at) => now - at < 600_000);
  if (pages.length >= HISTORY_PAGES_PER_10_MIN) return false;
  if (now - historyAll.since > 3_600_000) historyAll = { since: now, wallets: new Set() };
  if (!entry.wallets.has(address)) {
    if (entry.wallets.size >= HISTORY_WALLETS_PER_HOUR) return false;
    if (!historyAll.wallets.has(address) && historyAll.wallets.size >= HISTORY_WALLETS_ALL_PER_HOUR) return false;
    entry.wallets.add(address);
    historyAll.wallets.add(address);
  }
  pages.push(now);
  historyPages.set(key, pages);
  if (historyPages.size > 50_000) for (const [k, v] of historyPages) if (!v.some((at) => now - at < 600_000)) historyPages.delete(k);
  return true;
}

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
  if (!passHolds(address, req.get('x-history-pass') ?? undefined) && !historyAllowed(clientKey(req), address)) {
    return res.status(429).json({ success: false, error: 'Too many wallets looked up from here. Try again in an hour.' });
  }
  // ?view=hermes: only what the wallet did through Hermes, from Hermes's own record (no chain reads)
  if (req.query.view === 'hermes') {
    if (!pool) return res.json({ success: true, history: { items: [], next: null } });
    const cursor = Number(req.query.before);
    try {
      const { rows } = await pool.query(
        `select t.id, t.kind, t.route_id, t.from_route_id, coalesce(t.verified_usd, t.usd_value)::float as usd, t.signature,
                coalesce(t.block_time, t.created_at) as at,
                coalesce((select json_agg(json_build_object('mint', x.token_mint, 'amount', x.amount_decimal::float, 'direction', x.direction))
                            from transaction_transfers x where x.transaction_id = t.id), '[]'::json) as moved
           from transactions t join wallets w on w.id = t.wallet_id
          where w.address = $1 and t.signature is not null and t.status in ('confirmed', 'finalized')
            and ($2::bigint is null or t.id < $2)
          order by t.id desc limit 26`,
        [address, Number.isFinite(cursor) && cursor > 0 ? cursor : null]
      );
      const looks = await symbolsFor(rows.flatMap((row) => (row.moved as { mint: string }[]).map((entry) => entry.mint)));
      const items = rows.slice(0, 25).map((row) => {
        const route = row.route_id ? getRoute(row.route_id) : undefined;
        const from = row.from_route_id ? getRoute(row.from_route_id) : undefined;
        return {
          id: String(row.id),
          action: ACTIONS[row.kind] ?? 'Transaction',
          viaHermes: true,
          route: route ? { id: route.id, name: route.name, protocol: route.protocol } : null,
          from: from ? { id: from.id, name: from.name, protocol: from.protocol } : null,
          usd: row.usd === null ? null : Number(row.usd),
          moved: (row.moved as { mint: string; amount: number; direction: 'in' | 'out' }[])
            .filter((entry) => entry.amount !== 0)
            .map((entry) => ({ symbol: SYMBOLS.get(entry.mint) ?? looks.get(entry.mint)?.symbol ?? null, icon: looks.get(entry.mint)?.icon ?? null, mint: entry.mint, amount: Math.abs(entry.amount), direction: entry.direction })),
          signature: row.signature as string,
          at: new Date(row.at).toISOString(),
        };
      });
      return res.json({ success: true, history: { items, next: rows.length > 25 ? items[items.length - 1].id : null } });
    } catch (error) {
      logger.warn(`History read failed: ${error instanceof Error ? error.message : error}`);
      return res.status(502).json({ success: false, error: "Your history didn't load. Try again." });
    }
  }
  const before = typeof req.query.before === 'string' && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(req.query.before) ? req.query.before : undefined;
  try {
    const page = await chainHistory(address, before);
    const built = await hermesBuilt(page.items.map((item) => item.signature));
    const names = await symbolsFor(page.items.flatMap((item) => item.moved.map((entry) => entry.mint)));
    const SOL = 'So11111111111111111111111111111111111111112';
    const known = (mint: string) => SYMBOLS.has(mint) || !!names.get(mint)?.symbol;
    // Spam: something only arrived, and all of it is an unverified token or a speck of SOL (dust sent to be seen)
    const spam = (item: (typeof page.items)[number]) =>
      !built.has(item.signature) &&
      item.read &&
      item.moved.every((entry) => entry.direction === 'in') &&
      item.moved.every((entry) => (entry.mint === SOL ? entry.amount < 0.001 : !known(entry.mint)));
    const items = page.items.filter((item) => !spam(item)).map((item) => {
      const hermes = built.get(item.signature);
      const route = hermes?.route_id ? getRoute(hermes.route_id) : undefined;
      const from = hermes?.from_route_id ? getRoute(hermes.from_route_id) : undefined;
      const outs = item.moved.filter((entry) => entry.direction === 'out').length;
      const ins = item.moved.length - outs;
      return {
        id: item.signature,
        action: hermes ? (ACTIONS[hermes.kind] ?? 'Transaction') : !item.read ? 'Transaction' : outs && ins ? 'Swap' : ins ? 'Received' : 'Sent',
        viaHermes: !!hermes,
        route: route ? { id: route.id, name: route.name, protocol: route.protocol } : null,
        from: from ? { id: from.id, name: from.name, protocol: from.protocol } : null,
        usd: hermes?.usd === null || hermes?.usd === undefined ? null : Number(hermes.usd),
        moved: item.moved.map((entry) => ({
          symbol: SYMBOLS.get(entry.mint) ?? names.get(entry.mint)?.symbol ?? null,
          icon: names.get(entry.mint)?.icon ?? null,
          mint: entry.mint,
          amount: entry.amount,
          direction: entry.direction,
        })),
        signature: item.signature,
        at: item.at,
      };
    });
    return res.json({ success: true, history: { items, next: page.next } });
  } catch (error) {
    logger.warn(`History read failed: ${error instanceof Error ? error.message : error}`);
    return res.status(502).json({ success: false, error: "Your history didn't load. Try again." });
  }
});

export default router;
