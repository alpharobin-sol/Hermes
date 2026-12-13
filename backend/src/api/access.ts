import { Router, Request, Response } from 'express';
import { accessPublicKey, claimCode } from '../services/access';

/**
 * Private beta gate (remove at launch with services/access.ts). The site's server calls these, never a browser.
 *   POST /api/access/claim  { code }  -> 200 { pass } | 400 invalid | 409 used | 503 unavailable
 *   GET  /api/access/key              -> 200 { publicKey } (Ed25519, base64url) | 503
 */
const router = Router();

router.post('/claim', async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const code = typeof req.body?.code === 'string' ? req.body.code.slice(0, 64) : '';
  const result = await claimCode(code);
  if (result.ok) return res.json({ success: true, pass: result.pass });
  const status = result.reason === 'invalid' ? 400 : result.reason === 'used' ? 409 : 503;
  return res.status(status).json({ success: false, error: result.reason });
});

router.get('/key', async (_req: Request, res: Response) => {
  const publicKey = await accessPublicKey();
  if (!publicKey) return res.status(503).json({ success: false, error: 'unavailable' });
  res.set('Cache-Control', 'public, max-age=300');
  return res.json({ success: true, publicKey });
});

export default router;
