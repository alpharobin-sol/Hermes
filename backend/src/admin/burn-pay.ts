import { Router, Request, Response } from 'express';
import { randomBytes } from 'crypto';
import { buildBurn } from './burn';

/**
 * BURN BY SOLANA PAY
 * A phone wallet's own connector can hang inside Chrome, and signing in to the admin again inside the wallet's browser
 * is a chore. So the Burns page, signed in anywhere, can make a one-time Solana Pay transaction request: a link (and its
 * QR code) the burn wallet's app opens. The wallet asks this route for the transaction, names the account that signs,
 * and Hermes builds the same checked and simulated burn as the page would, only for BURN_WALLET. The request holds no
 * key and no session: it is 24 random bytes that name one prepared burn, good for 10 minutes and one build.
 */

interface Pending {
  account: string;
  amountRaw: string;
  close: boolean;
  expires: number;
  signature?: string;
}

const TTL_MS = 10 * 60 * 1000;
const pending = new Map<string, Pending>();

function sweep() {
  const now = Date.now();
  for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
}

export function createBurnRequest(input: { account: string; amountRaw: string; close: boolean }): { id: string; expiresAt: string } {
  sweep();
  if (pending.size > 50) throw Object.assign(new Error('Too many open burn requests'), { status: 429 });
  const id = randomBytes(24).toString('base64url');
  pending.set(id, { ...input, expires: Date.now() + TTL_MS });
  return { id, expiresAt: new Date(Date.now() + TTL_MS).toISOString() };
}

export function burnRequestState(id: string): { open: boolean; built: boolean } {
  const p = pending.get(id);
  return { open: !!p && p.expires > Date.now(), built: !!p?.signature };
}

export const burnPayRouter = Router();

// Wallets fetch this from their own app or server: Solana Pay asks for open CORS
burnPayRouter.use((req: Request, res: Response, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Accept, Accept-Encoding');
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
});

burnPayRouter.get('/:id', (_req: Request, res: Response) => {
  const site = process.env.SITE_URL || 'https://www.hermesagg.xyz';
  return res.json({ label: 'Hermes burn', icon: `${site}/brand/icon-192.png` });
});

burnPayRouter.post('/:id', async (req: Request, res: Response) => {
  const p = pending.get(String(req.params.id));
  if (!p || p.expires < Date.now()) return res.status(410).json({ message: 'This burn link has expired. Make a new one on the Burns page.' });
  if (p.signature) return res.status(410).json({ message: 'This burn link was already used. Make a new one on the Burns page.' });
  const account = typeof req.body?.account === 'string' ? req.body.account : '';
  try {
    const built = await buildBurn({ wallet: account, account: p.account, amountRaw: p.amountRaw, close: p.close });
    p.signature = 'built';
    return res.json({ transaction: built.transaction, message: `Burn ${(Number(built.amountRaw) / 10 ** built.decimals).toLocaleString('en-US', { maximumFractionDigits: built.decimals })} $HERMES. This cannot be undone.` });
  } catch (error: any) {
    return res.status(Number(error?.status) || 400).json({ message: error?.message || 'The burn could not be built' });
  }
});
