import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { globalControls, globalStamp } from '../services/controls';
import { reportRefusal, reportSignature } from '../services/usage';
import { SENT_VIA, SentVia } from '../services/fills';
import { DEVICES, publicSendPlan, recordSendOutcome, SEND_KINDS, SEND_STEPS, VIAS } from '../services/send-outcomes';

const router = Router();

/**
 * GET /api/status
 * What the admin has switched on for everyone: deposits paused, maintenance, the banner. The app reads it on load
 * and every minute. sendPlan: how browsers send, learned from how sends went (services/send-outcomes.ts).
 */
router.get('/status', async (_req: Request, res: Response) => {
  const controls = globalControls();
  const sendPlan = await publicSendPlan().catch(() => null);
  res.set('Cache-Control', 'public, max-age=15');
  return res.json({
    success: true,
    data: {
      deposits: { open: !controls.depositsPaused && !controls.maintenance, reason: controls.depositsPaused ? controls.pauseReason : null },
      maintenance: { on: controls.maintenance, message: controls.maintenance ? controls.maintenanceMessage : null },
      banner: controls.banner,
      topRatedMin: controls.scoring.topRatedMin,
      updatedAt: globalStamp().updatedAt,
      sendPlan,
    },
  });
});

// A signature the browser saw (and how it sent it), or a test run that refused the build before anything was sent
const reportSchema = z.union([
  z.object({
    id: z.string().min(8).max(64),
    signature: z.string().min(64).max(100),
    via: z.enum(SENT_VIA as [string, ...string[]]).optional(),
    // How long it took from the send to the browser seeing it land, in milliseconds (Engine IV: fees from what landed)
    landedMs: z.number().int().min(0).max(600_000).optional(),
  }),
  z.object({
    id: z.string().min(8).max(64),
    refused: z.enum(['slippage', 'other']),
  }),
  // A step of a send and how it went (services/send-outcomes.ts): no wallet address, no signature
  z.object({
    id: z.string().min(8).max(64).nullish(),
    outcome: z.object({
      kind: z.enum(SEND_KINDS),
      routeId: z.string().min(1).max(64),
      step: z.enum(SEND_STEPS),
      result: z.string().min(1).max(20),
      reason: z.string().max(600).nullish(),
      via: z.enum(VIAS).nullish(),
      wallet: z.string().max(80).nullish(),
      device: z.enum(DEVICES),
    }),
  }),
]);

/**
 * POST /api/usage/report
 * The browser saw the signature of a transaction Hermes built (the build's usageId), how it sent it and, once it
 * landed, how long that took, or the network's test run refused the build. Hermes checks the chain and counts it: no wallet is sent or kept.
 */
router.post('/usage/report', async (req: Request, res: Response) => {
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: 'Invalid report' });
  const report = parsed.data;
  if ('outcome' in report) {
    const result = await recordSendOutcome({ id: report.id, ...report.outcome }).catch(() => 'unknown' as const);
    return res.json({ success: true, data: { result } });
  }
  const result =
    'signature' in report
      ? await reportSignature(report.id, report.signature, (report.via as SentVia | undefined) ?? null, report.landedMs ?? null).catch(
          () => 'unknown' as const
        )
      : await reportRefusal(report.id, report.refused).catch(() => 'unknown' as const);
  return res.json({ success: true, data: { result } });
});

export default router;
