import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';

/**
 * WHERE A REQUEST CAME FROM
 * Hermes for Android, or a browser. The transactions, refused builds and send reports a request leads to are recorded
 * with it, so the admin can tell the app's from the website's. Read from the client's user agent: Android's HTTP
 * client names itself okhttp (every version of the app, 1.0.2 included) and every browser says Mozilla. Anything else
 * (a script, a test) is null, never guessed. It holds for everything the request awaits, so no builder passes it on.
 */

export type RequestSource = 'android' | 'web';

const store = new AsyncLocalStorage<RequestSource | null>();

export function sourceOf(userAgent: string | undefined): RequestSource | null {
  if (/^okhttp\//i.test(userAgent ?? '')) return 'android';
  if (/^Mozilla\//.test(userAgent ?? '')) return 'web';
  return null;
}

export function trackSource(req: Request, _res: Response, next: NextFunction): void {
  store.run(sourceOf(req.headers['user-agent']), next);
}

export const requestSource = (): RequestSource | null => store.getStore() ?? null;
