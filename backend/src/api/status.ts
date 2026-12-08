import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { globalControls, globalStamp } from '../services/controls';
import { reportRefusal, reportSignature } from '../services/usage';
import { SENT_VIA, SentVia } from '../services/fills';

const router = Router();

/**
 * GET /api/status
 * What the admin has switched on for everyone: deposits paused, maintenance, the banner. The app reads it on load
 * and every minute.
 */
router.get('/status', (_req: Request, res: Response) => {
  const controls = globalControls();
  res.set('Cache-Control', 'public, max-age=15');
  return res.json({
    success: true,
    data: {
      deposits: { open: !controls.depositsPaused && !controls.maintenance, reason: controls.depositsPaused ? controls.pauseReason : null },
      maintenance: { on: controls.maintenance, message: controls.maintenance ? controls.maintenanceMessage : null },
      banner: controls.banner,
      topRatedMin: controls.scoring.topRatedMin,
      updatedAt: globalStamp().updatedAt,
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
  const result =
    'signature' in report
      ? await reportSignature(report.id, report.signature, (report.via as SentVia | undefined) ?? null, report.landedMs ?? null).catch(
          () => 'unknown' as const
        )
      : await reportRefusal(report.id, report.refused).catch(() => 'unknown' as const);
  return res.json({ success: true, data: { result } });
});

export default router;
