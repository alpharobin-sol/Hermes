import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { amountSchema, handleError, publicKeySchema } from './deposit';
import { buildClaim, buildGift, CLAIM_LINK_CAP_USD, giftableRoutes, linkContents } from '../services/claim-links';
import { getYieldRoutes } from '../services/yields';
import { recordBuild } from '../services/usage';
import { getRoute } from '../registry/routes';

/**
 * Claim links (services/claim-links.ts). Hermes only ever gets the link wallet's public address: its key stays in the
 * link, after the `#`, in the sender's and the claimer's browsers.
 */
const router = Router();

const giftSchema = z
  .object({
    sender: publicKeySchema,
    link: publicKeySchema, // the link wallet's public address
    routeId: z.string().min(1),
    amount: amountSchema.optional(),
    all: z.boolean().optional(),
    sponsor: z.boolean().optional(), // the gift carries the claim's SOL
  })
  .refine((body) => body.all || body.amount !== undefined, 'Enter an amount to gift');

const claimSchema = z.object({ link: publicKeySchema, recipient: publicKeySchema, reclaim: z.boolean().optional() });

/** GET /api/claim/terms: what can be gifted and the most a link may carry */
router.get('/terms', (_req: Request, res: Response) => {
  res.json({
    success: true,
    data: { capUsd: CLAIM_LINK_CAP_USD, routes: giftableRoutes().map((g) => ({ routeId: g.route.id, symbol: g.symbol, mint: g.mint.toBase58() })) },
  });
});

/** POST /api/claim/gift: the sender's transaction, moving a position into a new link wallet */
router.post('/gift', async (req: Request, res: Response) => {
  try {
    const request = giftSchema.parse(req.body);
    const result = await buildGift(request);
    const route = getRoute(result.routeId)!;
    const usageId = await recordBuild({ kind: 'gift', routeId: route.id, token: route.token, amount: Number(result.value), cap: null, transaction: result.transaction });
    return res.json({ success: true, data: { ...result, usageId } });
  } catch (error) {
    return handleError(res, error, 'build gift', { kind: 'gift', routeId: req.body?.routeId });
  }
});

/** GET /api/claim/:link: what a link holds, read from the chain by its public address */
router.get('/:link', async (req: Request, res: Response) => {
  try {
    const link = publicKeySchema.parse(req.params.link);
    const routes = await getYieldRoutes().catch(() => []);
    const apyOf = (id: string) => routes.find((r) => r.id === id)?.apy ?? null;
    const contents = await linkContents(link, apyOf);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ success: true, data: contents });
  } catch (error) {
    return handleError(res, error, 'read claim link');
  }
});

/** POST /api/claim/build: the claim, for the link wallet to sign in the claimer's browser */
router.post('/build', async (req: Request, res: Response) => {
  try {
    const request = claimSchema.parse(req.body);
    const result = await buildClaim(request);
    const route = getRoute(result.routeId)!;
    // The record belongs to the claimer's wallet; the link wallet only pays the fee
    const usageId = await recordBuild({
      kind: 'claim',
      routeId: route.id,
      token: route.token,
      amount: Number(result.value),
      cap: null,
      transaction: result.transaction,
      wallet: request.recipient,
    });
    return res.json({ success: true, data: { ...result, reclaim: !!request.reclaim, usageId } });
  } catch (error) {
    return handleError(res, error, 'build claim', { kind: 'claim' });
  }
});

export default router;
