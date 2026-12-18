import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { logger } from '../utils/logger';
import { createApiKey, DEFAULT_KEYED_PER_MINUTE, selfKeyCounts } from './api-keys';
import { domainOf } from './api-callers';
import { dbReady } from './db';
import { emailAlertsOn, sendKeyCode } from './email';

/**
 * API KEYS FROM THE DOCS PAGE
 * A developer gets a public API key on /docs/api without asking anyone: the app's name, its website if it has one, and
 * an email address. Hermes emails a six-digit code, the page sends it back, and the key shows on that page once. So
 * every key has a name and a way to reach its team, and the admin's API page shows who uses the API.
 * The code works once, for 10 minutes, with 5 tries, and only a hash of it is held, in memory, tied to the request.
 * Caps, so nobody can use Hermes to flood an inbox or make keys without end: a code per address a minute and 5 a day,
 * 5 requests per IP an hour, 3 working keys per address, and 50 keys a day from this page in all.
 * Needs RESEND_API_KEY and DATABASE_URL. The key's limit is the default for a key (600 a minute).
 */

const CODE_MS = 10 * 60 * 1000;
const MAX_TRIES = 5;
const CODE_GAP_MS = 60 * 1000;
const CODES_PER_DAY = 5;
const REQUESTS_PER_IP_HOUR = 5;
export const KEYS_PER_EMAIL = 3;
const KEYS_PER_DAY = 50;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export class KeyRequestError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

const EMAIL_SHAPE = /^[^\s@:,<>"]+@[^\s@:,<>"]+\.[^\s@:,<>"]{2,}$/;
// The code's hash is keyed per process: the requests live in memory, so a restart ends them anyway
const SECRET = randomBytes(32);
const codeHash = (request: string, code: string) => createHmac('sha256', SECRET).update(`${request}:${code}`).digest();

const requests = new Map<string, { email: string; app: string; website: string | null; hash: Buffer; expires: number; tries: number }>();
const codesTo = new Map<string, number[]>();
const fromIp = new Map<string, number[]>();

// The times in the window for one key. The map keeps at most 10,000 keys, the oldest dropped first.
function recent(map: Map<string, number[]>, key: string, windowMs: number): number[] {
  const kept = (map.get(key) ?? []).filter((at) => Date.now() - at < windowMs);
  map.delete(key);
  if (map.size >= 10_000) map.delete(map.keys().next().value!);
  map.set(key, kept);
  return kept;
}

function sweep() {
  const now = Date.now();
  for (const [id, entry] of requests) if (entry.expires < now) requests.delete(id);
  while (requests.size > 5000) requests.delete(requests.keys().next().value!);
}

/** A website as its domain alone, or null. Throws when one was given but isn't a web address. */
export function websiteOf(raw: string | undefined): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  const domain = domainOf(value);
  if (!domain || !domain.includes('.') || domain.includes(' ')) throw new KeyRequestError('That website doesn\'t look right. Try example.com, or leave it empty.');
  return domain;
}

/**
 * The free key form on Docs is closed (owner's call, 18 Dec 2026: keys are to be a paid plan). Keys already made keep
 * working. API_KEY_FORM=open on Render opens the form again.
 */
export function keyRequestsOpen(): boolean {
  return process.env.API_KEY_FORM === 'open' && emailAlertsOn();
}

/**
 * Step one: the app's name, its website and an email. The code goes to the address and the page gets a request id.
 */
export async function startKeyRequest(input: { app: string; website?: string; email: string }, ip: string): Promise<{ request: string }> {
  sweep();
  if (!keyRequestsOpen() || !(await dbReady()))
    throw new KeyRequestError("Free keys are closed. Paid keys are coming; write to team@hermesagg.xyz meanwhile.", 503);
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_SHAPE.test(email) || email.length > 254) throw new KeyRequestError('That email address doesn\'t look right.');
  const app = input.app.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (app.length < 2 || app.length > 60) throw new KeyRequestError('Name your app or team in 2 to 60 characters.');
  const website = websiteOf(input.website);

  const asked = recent(fromIp, ip, HOUR_MS);
  if (asked.length >= REQUESTS_PER_IP_HOUR) throw new KeyRequestError('Too many requests from this address. Try again in an hour.', 429);
  const sent = recent(codesTo, email, DAY_MS);
  if (sent.length >= CODES_PER_DAY) throw new KeyRequestError('Too many codes to this address today. Try again tomorrow.', 429);
  if (sent.length > 0 && Date.now() - sent[sent.length - 1] < CODE_GAP_MS)
    throw new KeyRequestError('A code went to this address less than a minute ago. Check your inbox, or wait a minute.', 429);

  const request = randomBytes(18).toString('base64url');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  fromIp.set(ip, [...asked, Date.now()]);
  const ok = await sendKeyCode(email, code, app);
  if (!ok) throw new KeyRequestError("The email didn't go out. Try again in a few minutes.", 503);
  codesTo.set(email, [...sent, Date.now()]);
  requests.set(request, { email, app, website, hash: codeHash(request, code), expires: Date.now() + CODE_MS, tries: 0 });
  return { request };
}

/**
 * Step two: the code from the email. Then the key, shown once in this answer.
 */
export async function finishKeyRequest(
  requestId: string,
  code: string
): Promise<{ key: string; prefix: string; name: string; perMinute: number }> {
  sweep();
  const pending = requests.get(requestId);
  if (!pending) throw new KeyRequestError('That code expired. Ask for a new one.', 410);
  const given = codeHash(requestId, code.trim());
  if (!timingSafeEqual(given, pending.hash)) {
    pending.tries += 1;
    if (pending.tries >= MAX_TRIES) {
      requests.delete(requestId);
      throw new KeyRequestError('Too many wrong codes. Ask for a new one.', 410);
    }
    throw new KeyRequestError('That code is wrong. Check the latest email.', 401);
  }
  requests.delete(requestId);

  const counts = await selfKeyCounts(pending.email);
  if (counts.active >= KEYS_PER_EMAIL)
    throw new KeyRequestError(`This email already has ${KEYS_PER_EMAIL} keys. Write to team@hermesagg.xyz to have one revoked.`, 409);
  if (counts.lastDay >= KEYS_PER_DAY) throw new KeyRequestError('Too many keys were made today. Try again tomorrow.', 429);

  const made = await createApiKey(pending.app, DEFAULT_KEYED_PER_MINUTE, 'self-serve', { email: pending.email, website: pending.website });
  logger.info(`API key made on the Docs page: ${made.id}`);
  return { key: made.key, prefix: made.prefix, name: pending.app, perMinute: DEFAULT_KEYED_PER_MINUTE };
}
