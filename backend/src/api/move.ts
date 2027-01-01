import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { buildMove, finishMove, quoteMove } from '../services/move';
import { amountSchema, handleError, publicKeySchema } from './deposit';
import { recordRouteBuild } from '../services/usage';
import { DepositError } from '../services/errors';
import { getRoute, routeDepositBlock } from '../registry/routes';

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

// step: which signature to build next, 2 or 3 (a move across tokens can take three: withdraw, swap, deposit). done: the
// legs already done (`through` from the step before), when a step carried more than one leg
const finishSchema = moveSchema.and(
  z.object({
    signature: z.string().min(64).max(100),
    step: z.number().int().min(2).max(3).optional(),
    done: z.number().int().min(1).max(2).optional(),
  })
);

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
 * The first transaction to sign: the whole move when it is one swap, or its first step (a withdrawal, or a swap
 * before a deposit)
 */
router.post('/build', async (req: Request, res: Response) => {
  try {
    const request = moveSchema.parse(req.body);
    // A Reroute ends in a deposit: when deposits into the new route are off, don't start it
    const to = getRoute(request.to);
    const blocked = to ? routeDepositBlock(to) : null;
    if (blocked) throw new DepositError(blocked, 423);
    const result = await buildMove(request);
    // One swap moves it all at once. More steps: this one leaves the old route, and finish counts the one that lands.
    const usageId =
      result.steps === 1
        ? await recordRouteBuild('move', request.to, Number(result.quote.valueOut), result.transaction, request.from, Number(result.quote.valueIn))
        : await recordRouteBuild('move-out', request.from, Number(result.quote.valueIn), result.transaction);
    return res.json({ success: true, data: { ...result, usageId } });
  } catch (error) {
    return handleError(res, error, 'build reroute', { kind: 'move', routeId: req.body?.to });
  }
});

/**
 * POST /api/move/finish
 * The next step of a move, built from what the step before paid into the wallet, read from its confirmed transaction:
 * the deposit, or across tokens the swap
 */
router.post('/finish', async (req: Request, res: Response) => {
  try {
    const request = finishSchema.parse(req.body);
    const result = await finishMove(request);
    // Counted once, on the step that lands in the new route, in its token
    // A step in the middle (a swap before a deposit) is kept only so its fill is measured (Engine IV)
    const usageId = result.final
      ? await recordRouteBuild('move', request.to, Number(result.value), result.transaction, request.from)
      : await recordRouteBuild('step', request.to, Number(result.value), result.transaction, request.from);
    return res.json({ success: true, data: { ...result, usageId } });
  } catch (error) {
    return handleError(res, error, 'finish reroute', { kind: 'move', routeId: req.body?.to });
  }
});

export default router;
