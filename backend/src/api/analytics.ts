import express, { Router, Request, Response, NextFunction } from 'express';
import { ingest } from '../services/events';

/**
 * POST /api/analytics/events: the app's in-app events, from the website only after Accept All (frontend/lib/analytics.ts)
 * and from the Android app until Analytics is off in its Settings (mobile/src/features/hermes/analytics.ts, source
 * 'android'). The website sends text/plain so the browser needs no preflight and can send them as a tab closes; JSON is
 * read too. Up to 20 events
 * a batch, 32 KB a request, under the API's per-client limit. Each event is checked against services/events.ts; the
 * answer says how many were taken and why any were refused. Never touches a transaction.
 */
const router = Router();
const readText = express.text({ type: ['text/plain', 'application/json'], limit: '32kb' });

/** A body over the limit or one that can't be read is the client's error, never a 500. */
function readBody(req: Request, res: Response, next: NextFunction): void {
  readText(req, res, (err?: unknown) => {
    if (!err) return next();
    const status = (err as { status?: number }).status;
    res.status(status === 413 ? 413 : 400).json({ success: false, error: status === 413 ? 'too_large' : 'bad_body' });
  });
}

router.post('/events', readBody, (req: Request, res: Response) => {
  let body: unknown = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      res.status(400).json({ success: false, error: 'bad_json' });
      return;
    }
  }
  const result = ingest(body, 'web');
  if (!result) {
    res.status(400).json({ success: false, error: 'bad_batch' });
    return;
  }
  res.status(202).json({ success: true, accepted: result.accepted, rejected: result.rejected });
});

export default router;
