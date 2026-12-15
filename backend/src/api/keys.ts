import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { logger } from '../utils/logger';
import { finishKeyRequest, KeyRequestError, keyRequestsOpen, KEYS_PER_EMAIL, startKeyRequest } from '../services/key-requests';
import { DEFAULT_KEYED_PER_MINUTE } from '../services/api-keys';

/**
 * A public API key from the Docs API page (services/key-requests.ts): the app's name, its website and an email, a code
 * by email, then the key once. Called from hermesagg.xyz in a browser, so it sits under /api with the site's CORS.
 */

const router = Router();

// Cloudflare sits in front of Render: the visitor's address is in CF-Connecting-IP
const clientIp = (req: Request) => req.header('cf-connecting-ip') || req.ip || 'unknown';

const failWith = (res: Response, error: unknown, what: string) => {
  if (error instanceof KeyRequestError) return res.status(error.status).json({ success: false, error: error.message });
  logger.error(`${what} failed: ${error instanceof Error ? error.message : error}`);
  return res.status(500).json({ success: false, error: 'Something failed on Hermes. Try again shortly.' });
};

/** GET /api/keys: whether keys can be made here, and what a key gets */
router.get('/', (_req: Request, res: Response) => {
  res.set('Cache-Control', 'public, max-age=60');
  return res.json({ success: true, data: { open: keyRequestsOpen(), perMinute: DEFAULT_KEYED_PER_MINUTE, perEmail: KEYS_PER_EMAIL } });
});

/** POST /api/keys/request { app, website?, email }: emails a code, answers with the request's id */
router.post('/request', async (req: Request, res: Response) => {
  const parsed = z
    .object({ app: z.string().max(200), website: z.string().max(300).optional(), email: z.string().max(320) })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: 'Fill in your app and your email.' });
  try {
    return res.json({ success: true, data: await startKeyRequest(parsed.data, clientIp(req)) });
  } catch (error) {
    return failWith(res, error, 'API key request');
  }
});

/** POST /api/keys/confirm { request, code }: the key, shown in this answer once */
router.post('/confirm', async (req: Request, res: Response) => {
  const parsed = z
    .object({ request: z.string().regex(/^[A-Za-z0-9_-]{24}$/), code: z.string().trim().regex(/^\d{6}$/, 'The code is 6 digits') })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: 'The code is the 6 digits in the email.' });
  res.set('Cache-Control', 'no-store');
  try {
    return res.json({ success: true, data: await finishKeyRequest(parsed.data.request, parsed.data.code) });
  } catch (error) {
    return failWith(res, error, 'API key confirm');
  }
});

export default router;
