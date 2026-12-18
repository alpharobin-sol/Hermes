import { Request, Response, NextFunction } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { ApiClient, clientForKey } from '../services/api-keys';
import { paymentRequired } from './x402';

/**
 * Who is calling the public API, and how fast they may. Shared by the REST endpoints (/v1) and the MCP server (/mcp),
 * so a client has one budget across both: 30 requests a minute without a key, a key's own limit with one.
 */

export const KEYLESS_PER_MINUTE = Number(process.env.PUBLIC_API_PER_MINUTE || 30);

export function clientKey(req: Request): string {
  const forwarded = req.headers['cf-connecting-ip'];
  const cfip = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return ipKeyGenerator(cfip || req.ip || 'unknown');
}

export const fail = (res: Response, status: number, code: string, message: string): void => {
  res.status(status).json({ error: { code, message } });
};

// The key's client, read once per request: an admin key (services/api-keys.ts) or a PUBLIC_API_KEYS pair
export const clientOf = (res: Response): ApiClient | null => res.locals.apiClient ?? null;

/** Who a call is counted under: its key, "x402" for a call paid with x402 (api/x402.ts), else "keyless" */
export const callerOf = (res: Response, keyless: string): string => (res.locals.x402Paid ? 'x402' : clientOf(res)?.id ?? keyless);

export function identify(req: Request, res: Response, next: NextFunction) {
  res.locals.apiClient = clientForKey(req.headers['x-api-key']);
  return next();
}

/**
 * The MCP server also takes the key as `Authorization: Bearer <key>` (or the bare key there), since some agents offer
 * only that field for a remote server: xAI's Grok API (`authorization` on an mcp tool), and connectors that ask for a
 * token. x-api-key wins when both are sent.
 */
export function identifyAgent(req: Request, res: Response, next: NextFunction) {
  const given = req.headers['x-api-key'];
  if (given !== undefined) return identify(req, res, next);
  const auth = req.headers.authorization;
  const token = typeof auth === 'string' ? auth.replace(/^\s*Bearer\s+/i, '').trim() : undefined;
  res.locals.apiClient = clientForKey(token);
  return next();
}

const limitMessage = (res: Response) =>
  clientOf(res)
    ? `Too many requests. This key's limit is ${clientOf(res)!.perMinute} a minute.`
    : `Too many requests. Without a key the limit is ${KEYLESS_PER_MINUTE} a minute.`;

export const limiter = rateLimit({
  windowMs: 60_000,
  standardHeaders: true,
  legacyHeaders: false,
  limit: (_req: Request, res: Response) => clientOf(res)?.perMinute ?? KEYLESS_PER_MINUTE,
  keyGenerator: (req: Request, res: Response) => {
    const client = clientOf(res);
    return client ? `key:${client.id}` : clientKey(req);
  },
  // A call paid with x402 (api/x402.ts) is paid for, so it doesn't count against the free limit
  skip: (req: Request, res: Response) => req.method === 'OPTIONS' || res.locals.x402Paid === true,
  handler: async (req: Request, res: Response) => {
    // Without a key, past the free limit: pay for the call with x402 (402 with what to pay), when payments are on
    if (!clientOf(res) && (await paymentRequired(req, res, `${limitMessage(res)} Pay per call with x402, or use a key.`))) return;
    // An MCP client reads a JSON-RPC error, with the request's id when there was one
    if (req.baseUrl === '/mcp') {
      const id = req.body && typeof req.body === 'object' && !Array.isArray(req.body) && 'id' in req.body ? req.body.id : null;
      res.status(429).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32000, message: limitMessage(res) } });
      return;
    }
    fail(res, 429, 'rate_limited', limitMessage(res));
  },
  validate: { keyGeneratorIpFallback: false },
});
