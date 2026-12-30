import { Router, Request, Response } from 'express';
import { PublicKey } from '@solana/web3.js';
import axios from 'axios';
import { z } from 'zod';
import { logger } from '../utils/logger';
import depositService, { DepositError } from '../services/deposit';
import { SimulationError } from '../services/errors';
import { recordFailure, recordRouteBuild, UsageKind } from '../services/usage';
import { globalControls } from '../services/controls';
import { quoteRoutes } from '../services/route-quotes';
import { buildSplit, SPLIT_MAX_PARTS } from '../services/split';
import { buildPayWith, finishPayWith, quotePayWith } from '../services/pay-with';
import { getRoute, InputToken, TOKENS } from '../registry/routes';
import { walletSolReserves } from '../services/wallet-reserve';

const router = Router();

export const amountSchema = z.union([z.string(), z.number()])
  .refine((value) => /^\d+(\.\d+)?$/.test(String(value)) && Number(value) > 0, 'Amount must be a positive number');

export const publicKeySchema = z.string().refine((value) => {
  try {
    new PublicKey(value);
    return true;
  } catch {
    return false;
  }
}, 'Invalid wallet address');

const quoteSchema = z.object({
  routeId: z.string().min(1),
  amount: amountSchema,
  slippageBps: z.number().int().min(1).max(300).optional(),
  // Optional: lets lending quotes check the balance and include one-time account rent
  userPublicKey: publicKeySchema.optional(),
  // Pay with another token than the route's own: the amount stays in the route's token
  payWith: z.enum(['SOL', 'USDC', 'USDT', 'JupUSD']).optional(),
});

const quotesSchema = z.object({
  token: z.string().refine((value) => value in TOKENS, 'Unsupported token'),
  amount: amountSchema,
  routeIds: z.array(z.string().min(1)).max(20).optional(),
});

const buildSchema = quoteSchema.extend({
  userPublicKey: publicKeySchema,
});

const finishSchema = buildSchema.extend({
  payWith: z.enum(['SOL', 'USDC', 'USDT', 'JupUSD']),
  signature: z.string().min(64).max(100),
});

// Paid with the route's own token, a deposit is a plain one
const paysWithOther = (request: { routeId: string; payWith?: InputToken }) =>
  !!request.payWith && getRoute(request.routeId)?.token !== request.payWith;

const splitSchema = z.object({
  token: z.string().refine((value) => value in TOKENS, 'Unsupported token'),
  userPublicKey: publicKeySchema,
  parts: z.array(z.object({ routeId: z.string().min(1), amount: amountSchema })).min(1).max(SPLIT_MAX_PARTS),
});

export function handleError(res: Response, error: unknown, action: string, usage?: { kind: UsageKind; routeId?: string }) {
  if (error instanceof z.ZodError) {
    return res.status(400).json({ success: false, error: error.errors[0]?.message || 'Invalid request' });
  }
  // Counted per route for the admin, without the wallet: which builds fail in simulation, which fail on Hermes's or a
  // provider's side, and which Hermes refused on purpose (the amount, the balance, a cap, a pause)
  if (usage?.routeId) {
    const message = error instanceof Error ? error.message : String(error);
    const stage =
      error instanceof SimulationError ? 'simulation' : error instanceof DepositError && error.status < 500 ? 'refused' : 'build';
    void recordFailure(usage.kind, usage.routeId, stage, message);
  }
  if (error instanceof DepositError) {
    return res.status(error.status).json({ success: false, error: error.message });
  }
  if (axios.isAxiosError(error) && error.response) {
    logger.warn(`Jupiter API error while trying to ${action}: ${error.response.status} ${JSON.stringify(error.response.data)}`);
    const status = error.response.status === 429 ? 503 : 502;
    const message = error.response.data?.error || 'Swap provider is unavailable. Try again shortly.';
    return res.status(status).json({ success: false, error: message });
  }
  if (axios.isAxiosError(error)) {
    logger.warn(`Swap provider unreachable while trying to ${action}: ${error.message}`);
    return res.status(503).json({ success: false, error: 'Swap provider is unavailable. Try again shortly.' });
  }

  logger.error(`Failed to ${action}:`, error);
  return res.status(500).json({ success: false, error: `Failed to ${action}` });
}

/**
 * POST /api/deposit/quote
 * Quote a deposit route without building a transaction
 */
router.post('/quote', async (req: Request, res: Response) => {
  try {
    const request = quoteSchema.parse(req.body);
    const quote = paysWithOther(request)
      ? await quotePayWith({ ...request, payWith: request.payWith! })
      : await depositService.getQuote(request);

    return res.json({
      success: true,
      data: quote,
    });
  } catch (error) {
    return handleError(res, error, 'quote deposit');
  }
});

/**
 * POST /api/deposit/quotes
 * Quote one amount across a token's routes at once: what lands, what it is worth, the entry cost.
 * A route that can't quote returns its reason instead, so the others still show.
 */
router.post('/quotes', async (req: Request, res: Response) => {
  try {
    const request = quotesSchema.parse(req.body);
    const controls = globalControls();
    if (controls.maintenance) {
      throw new DepositError(controls.maintenanceMessage || 'Hermes is under maintenance. Quotes are off for now.', 503);
    }
    const data = await quoteRoutes(request.token as InputToken, String(request.amount), request.routeIds);
    return res.json({ success: true, quotedAt: new Date().toISOString(), data });
  } catch (error) {
    return handleError(res, error, 'quote routes');
  }
});

/**
 * GET /api/deposit/hold-backs/:address
 * What a deposit into each route keeps back in SOL for this wallet, part by part: a first deposit's accounts, or none
 * for accounts the wallet already holds. Read from the chain and Kamino's API, kept 15 seconds, never stored.
 */
router.get('/hold-backs/:address', async (req: Request, res: Response) => {
  const parsed = publicKeySchema.safeParse(req.params.address);
  if (!parsed.success) return res.status(400).json({ success: false, error: 'Invalid wallet address' });
  try {
    const data = await walletSolReserves(new PublicKey(parsed.data));
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, 'read the hold-back');
  }
});

/**
 * What Hermes's route choice saved on a deposit, in the route's token: the share the path it took is expected to land
 * over the best other path it quoted, times the amount. Undefined when it compared nothing or the other path was better
 * (a direct deposit kept on a near tie).
 */
export function routingSaved(quote: { outAmount: string; compared?: { outAmount: string }[] }, amount: number): number | undefined {
  const best = Number(quote.outAmount);
  const other = Math.max(...(quote.compared ?? []).map((c) => Number(c.outAmount)).filter(Number.isFinite));
  if (!(best > 0) || !Number.isFinite(other) || other <= 0 || other >= best) return undefined;
  return ((best - other) / best) * amount;
}

/**
 * POST /api/deposit/build
 * Build an unsigned deposit transaction for the user's wallet to sign and send
 */
router.post('/build', async (req: Request, res: Response) => {
  try {
    const { userPublicKey, ...request } = buildSchema.parse(req.body);
    if (paysWithOther(request)) {
      const result = await buildPayWith({ ...request, payWith: request.payWith!, userPublicKey });
      // One swap is the whole deposit. Two steps: this is the swap, and finish counts the deposit.
      // Two steps: the swap is kept only so its fill is measured (Engine IV)
      const usageId = await recordRouteBuild(result.steps === 1 ? 'deposit' : 'step', request.routeId, Number(result.quote.inAmount), result.transaction);
      return res.json({ success: true, data: { ...result, usageId } });
    }
    const result = await depositService.buildTransaction(request, userPublicKey);
    const usageId = await recordRouteBuild('deposit', request.routeId, Number(request.amount), result.transaction, undefined, undefined, routingSaved(result.quote, Number(request.amount)));

    return res.json({
      success: true,
      data: { ...result, usageId },
    });
  } catch (error) {
    return handleError(res, error, 'build deposit transaction', { kind: 'deposit', routeId: req.body?.routeId });
  }
});

/**
 * POST /api/deposit/finish
 * Step 2 of a deposit paid with another token: the deposit of what the swap paid into the wallet, read from its
 * confirmed transaction
 */
router.post('/finish', async (req: Request, res: Response) => {
  try {
    const request = finishSchema.parse(req.body);
    const result = await finishPayWith(request);
    const usageId = await recordRouteBuild('deposit', request.routeId, Number(result.quote.inAmount), result.transaction);
    return res.json({ success: true, data: { ...result, usageId } });
  } catch (error) {
    return handleError(res, error, 'finish deposit', { kind: 'deposit', routeId: req.body?.routeId });
  }
});

/**
 * POST /api/deposit/split
 * Build a Top rated split: one unsigned deposit per part, two or three top rated routes for one token, for the wallet
 * to sign in one approval and send in order. The whole split stays within one deposit's beta cap.
 */
router.post('/split', async (req: Request, res: Response) => {
  try {
    const request = splitSchema.parse(req.body);
    const data = await buildSplit(
      request.token as InputToken,
      request.parts.map((part) => ({ routeId: part.routeId, amount: String(part.amount) })),
      request.userPublicKey
    );
    const parts = await Promise.all(
      data.parts.map(async (part) => ({ ...part, usageId: await recordRouteBuild('split', part.routeId, Number(part.amount), part.transaction) }))
    );
    return res.json({ success: true, data: { ...data, parts } });
  } catch (error) {
    return handleError(res, error, 'build split deposit', { kind: 'split', routeId: req.body?.parts?.[0]?.routeId });
  }
});

export default router;
