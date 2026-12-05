import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { buildMove, finishMove, quoteMove } from '../services/move';
import { amountSchema, handleError, publicKeySchema } from './deposit';
import { recordRouteBuild } from '../services/usage';
import { depositBlock } from '../services/controls';
import { DepositError } from '../services/errors';
import { getRoute } from '../registry/routes';

const router = Router();

const moveSchema = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
    amount: amountSchema.optional(), // left out with all: the whole position
    all: z.boolean().optional(),
    userPublicKey: publicKeySchema,
  })
  .refine((body) => body.all || body.amount !== undefined, 'Enter an amount to reroute');

const finishSchema = moveSchema.and(z.object({ signature: z.string().min(64).max(100) }));

/**
 * POST /api/move/quote
 * What moving a position into another route costs and earns: both ends in the routes' token, the APYs and when the
 * new APY makes the cost back
 */
router.post('/quote', async (req: Request, res: Response) => {
  try {
    const quote = await quoteMove(moveSchema.parse(req.body));
    return res.json({ success: true, data: quote });
  } catch (error) {
    return handleError(res, error, 'quote reroute');
  }
});

/**
 * POST /api/move/build
 * The first transaction to sign: the whole move when it is one swap, or the withdrawal (step 1 of 2)
 */
router.post('/build', async (req: Request, res: Response) => {
  try {
    const request = moveSchema.parse(req.body);
    // A Reroute ends in a deposit: when deposits into the new route are off, don't start it
    const to = getRoute(request.to);
    const blocked = to ? depositBlock(to.id, to.name) : null;
    if (blocked) throw new DepositError(blocked, 423);
    const result = await buildMove(request);
    // One swap moves it all at once. Two steps: this is the withdrawal, and finish counts the deposit.
    const usageId =
      result.steps === 1
        ? await recordRouteBuild('move', request.to, Number(result.quote.valueOut), result.transaction, request.from)
        : await recordRouteBuild('move-out', request.from, Number(result.quote.valueIn), result.transaction);
    return res.json({ success: true, data: { ...result, usageId } });
  } catch (error) {
    return handleError(res, error, 'build reroute', { kind: 'move', routeId: req.body?.to });
  }
});

/**
 * POST /api/move/finish
 * Step 2 of a two-step move: the deposit of what step 1 paid into the wallet, read from its confirmed transaction
 */
router.post('/finish', async (req: Request, res: Response) => {
  try {
    const request = finishSchema.parse(req.body);
    const result = await finishMove(request);
    const usageId = await recordRouteBuild('move', request.to, Number(result.quote.inAmount), result.transaction, request.from);
    return res.json({ success: true, data: { ...result, usageId } });
  } catch (error) {
    return handleError(res, error, 'finish reroute', { kind: 'move', routeId: req.body?.to });
  }
});

export default router;
