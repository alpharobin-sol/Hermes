import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { buildWithdrawal, finishWithdrawal, quoteWithdrawal } from '../services/withdraw';
import { amountSchema, handleError, publicKeySchema } from './deposit';
import { recordRouteBuild } from '../services/usage';

const router = Router();

const withdrawSchema = z
  .object({
    routeId: z.string().min(1),
    amount: amountSchema.optional(), // left out with all: the whole position
    all: z.boolean().optional(),
    receive: z.enum(['SOL', 'USDC', 'USDT', 'JupUSD']).optional(), // the token to land, when not the route's own
    userPublicKey: publicKeySchema,
  })
  .refine((body) => body.all || body.amount !== undefined, 'Enter an amount to withdraw');

const finishSchema = withdrawSchema.and(z.object({ signature: z.string().min(64).max(100) }));

/**
 * POST /api/withdraw/quote
 * What a withdrawal from the wallet's position returns, and how much the position and the reserve allow
 */
router.post('/quote', async (req: Request, res: Response) => {
  try {
    const quote = await quoteWithdrawal(withdrawSchema.parse(req.body));
    return res.json({ success: true, data: quote });
  } catch (error) {
    return handleError(res, error, 'quote withdrawal');
  }
});

/**
 * POST /api/withdraw/build
 * Build an unsigned withdrawal transaction for the user's wallet to sign and send
 */
router.post('/build', async (req: Request, res: Response) => {
  try {
    const request = withdrawSchema.parse(req.body);
    const result = await buildWithdrawal(request);
    // Counted in the route's token: what lands (SOL for a staking token, the token for lending), or paid out in another
    // token, what leaves the position (the step 1 withdrawal, or what the tokens sold are worth)
    const q = result.quote;
    const counted = q.withdrawn ?? (q.cost !== null ? q.value : q.outAmount);
    const usageId = await recordRouteBuild('withdraw', request.routeId, Number(counted), result.transaction);
    return res.json({ success: true, data: { ...result, usageId } });
  } catch (error) {
    return handleError(res, error, 'build withdrawal', { kind: 'withdraw', routeId: req.body?.routeId });
  }
});

/**
 * POST /api/withdraw/finish
 * Step 2 of a withdrawal paid out in another token: the swap of what step 1 paid into the wallet, read from its
 * confirmed transaction
 */
router.post('/finish', async (req: Request, res: Response) => {
  try {
    const request = finishSchema.parse(req.body);
    const result = await finishWithdrawal(request);
    // The swap after the withdrawal, kept only so its fill is measured (Engine IV)
    const usageId = await recordRouteBuild('step', request.routeId, Number(result.swapped), result.transaction);
    return res.json({ success: true, data: { ...result, usageId } });
  } catch (error) {
    return handleError(res, error, 'finish withdrawal', { kind: 'withdraw', routeId: req.body?.routeId });
  }
});

export default router;
