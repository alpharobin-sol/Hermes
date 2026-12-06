import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { BlockList, isIP } from 'net';
import type { NextFunction, Request, Response } from 'express';
import { dbReady, pool } from '../services/db';
import { emailAlertsOn, sendAdminCode } from '../services/email';
import { auditQuietly } from './audit';
import { checkCode, decryptSecret, encryptSecret, newSecret, otpauthUri } from './totp';

/**
 * ADMIN SIGN-IN
 * Three locks, all needed (owner's call, 6 Dec 2026: email, since a wallet's keys can be taken):
 * - An address named in ADMIN_EMAILS ("name@example.com:owner,name@example.com:operator,name@example.com:viewer")
 *   gets a six-digit code by email, typed into the tab that asked for it. It works once, for 10 minutes.
 * - A six-digit code from an authenticator app. The first sign-in sets it up with a QR code. So a taken inbox alone
 *   can't sign in, and neither can a taken phone.
 * - ADMIN_IP_ALLOWLIST, when set: only those addresses or ranges reach the admin API at all.
 * The answer to an email is the same whether or not it is an admin's, and the code goes out in the background, so
 * the page can't be used to learn who the admins are. Roles come from ADMIN_EMAILS on every request, so taking an
 * address out ends its sessions at once. Sessions last 8 hours, or an hour without use. Only a hash of each session
 * token and each email code is kept.
 * Needs ADMIN_EMAILS, ADMIN_SECRET (32 or more random characters), RESEND_API_KEY (to send the codes) and
 * DATABASE_URL. Without them the admin API is off.
 */

export type Role = 'owner' | 'operator' | 'viewer';
const RANK: Record<Role, number> = { viewer: 0, operator: 1, owner: 2 };

const SESSION_MS = 8 * 60 * 60 * 1000;
const IDLE_MS = 60 * 60 * 1000;
const EMAIL_CODE_MS = 10 * 60 * 1000;
const TICKET_MS = 5 * 60 * 1000;
const MAX_CODE_TRIES = 5;
// Codes sent to one address: one a minute, five an hour
const EMAIL_GAP_MS = 60 * 1000;
const EMAILS_PER_HOUR = 5;

export interface AdminSession {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
}

export interface AdminRequest extends Request {
  admin?: AdminSession;
}

const EMAIL_SHAPE = /^[^\s@:,]+@[^\s@:,]+\.[^\s@:,]+$/;
export const normalEmail = (value: string) => value.trim().toLowerCase();

export function adminEmails(): Map<string, Role> {
  const map = new Map<string, Role>();
  for (const entry of (process.env.ADMIN_EMAILS || '').split(',')) {
    const at = entry.lastIndexOf(':');
    // Quotes pasted with a value are dropped
    const address = normalEmail((at > 0 ? entry.slice(0, at) : entry).replace(/["']/g, ''));
    const role = (at > 0 ? entry.slice(at + 1) : 'viewer').replace(/["']/g, '').trim().toLowerCase();
    if (!EMAIL_SHAPE.test(address)) continue;
    map.set(address, role === 'owner' || role === 'operator' ? role : 'viewer');
  }
  return map;
}

function adminSecret(): string | null {
  const secret = process.env.ADMIN_SECRET || '';
  return secret.length >= 32 ? secret : null;
}

export function adminEnabled(): boolean {
  return !!pool && adminEmails().size > 0 && !!adminSecret() && emailAlertsOn();
}

const ADMIN_SETTINGS = ['ADMIN_EMAILS', 'ADMIN_SECRET', 'ADMIN_ORIGINS', 'ADMIN_IP_ALLOWLIST'];

/**
 * What keeps the admin off, for the log at startup: setting names and counts, never a value. Settings with names close
 * to the admin's own are named too, so a typo (ADMIN_EMAIL) shows.
 */
export function adminSetupProblems(): string[] {
  const problems: string[] = [];
  const emails = process.env.ADMIN_EMAILS;
  if (!emails) problems.push('ADMIN_EMAILS is not set');
  else if (adminEmails().size === 0) problems.push('ADMIN_EMAILS has no address that reads as an email (email:owner)');
  const secret = process.env.ADMIN_SECRET;
  if (!secret) problems.push('ADMIN_SECRET is not set');
  else if (!adminSecret()) problems.push(`ADMIN_SECRET has ${secret.length} characters, it needs 32 or more`);
  if (!emailAlertsOn()) problems.push('RESEND_API_KEY is not set');
  if (!pool) problems.push('DATABASE_URL is not set');
  const near = Object.keys(process.env).filter((name) => /admin/i.test(name) && !ADMIN_SETTINGS.includes(name));
  if (problems.length && near.length) problems.push(`settings with similar names: ${near.join(', ')}`);
  return problems;
}

// Where the dashboard runs
export function adminOrigins(): string[] {
  const list = (process.env.ADMIN_ORIGINS || 'https://admin.hermesagg.xyz').split(',').map((o) => o.trim()).filter(Boolean);
  if (process.env.NODE_ENV !== 'production') list.push('http://admin.localhost:3001', 'http://localhost:3001');
  return list;
}

export function clientIp(req: Request): string {
  const forwarded = req.headers['cf-connecting-ip'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded) || req.ip || '';
  return ip.replace(/^::ffff:/, '');
}

// ---------- IP allowlist ----------

function allowlist(): { list: BlockList; entries: string[] } | null {
  const entries = (process.env.ADMIN_IP_ALLOWLIST || '').split(',').map((e) => e.trim()).filter(Boolean);
  if (entries.length === 0) return null;
  const list = new BlockList();
  for (const entry of entries) {
    const [address, bits] = entry.split('/');
    const type = isIP(address) === 6 ? 'ipv6' : 'ipv4';
    if (!isIP(address)) continue;
    if (bits) list.addSubnet(address, Number(bits), type);
    else list.addAddress(address, type);
  }
  return { list, entries };
}

export function allowlistStatus(): { on: boolean; entries: number } {
  const current = allowlist();
  return { on: !!current, entries: current?.entries.length ?? 0 };
}

export function ipAllowed(ip: string): boolean {
  const current = allowlist();
  if (!current) return true;
  const type = isIP(ip);
  if (!type) return false;
  return current.list.check(ip, type === 6 ? 'ipv6' : 'ipv4');
}

/**
 * Before anything else on the admin API: the admin is configured, the request comes from an allowed address, and a
 * browser request comes from the dashboard's own origin
 */
export function adminGate(req: Request, res: Response, next: NextFunction) {
  if (!adminEnabled()) return res.status(404).json({ success: false, error: 'Route not found' });
  if (!ipAllowed(clientIp(req))) {
    auditQuietly({ actor: 'unknown', role: null, action: 'auth.ip-refused', target: req.path, ip: clientIp(req) });
    return res.status(403).json({ success: false, error: 'This address is not on the admin allowlist' });
  }
  const origin = req.headers.origin;
  if (origin && !adminOrigins().includes(origin)) return res.status(403).json({ success: false, error: 'Unknown origin' });
  return next();
}

// ---------- Sign-in: email code, then authenticator code ----------

// A request asked again too soon points at the address's last one (alias), so the code already sent still works in the
// tab that asked again. To anyone else it is one more random id.
const requests = new Map<string, { email: string | null; hash: string; expires: number; tries: number; alias: string | null }>();
const latest = new Map<string, string>();
const tickets = new Map<string, { email: string; expires: number; enroll: string | null; tries: number }>();
const sentTo = new Map<string, number[]>();

function sweep() {
  const now = Date.now();
  for (const [key, value] of requests) if (value.expires < now) requests.delete(key);
  for (const [key, value] of latest) if (!requests.has(value)) latest.delete(key);
  for (const [key, value] of tickets) if (value.expires < now) tickets.delete(key);
  for (const [key, value] of sentTo) if (value.every((at) => now - at > 60 * 60 * 1000)) sentTo.delete(key);
  // A flood of made-up addresses can't grow these without end
  while (requests.size > 5000) requests.delete(requests.keys().next().value!);
}

export class AuthError extends Error {
  constructor(message: string, public readonly status = 401) {
    super(message);
  }
}

// Only a hash of each email code is kept, tied to its request
const codeHash = (request: string, code: string) => createHmac('sha256', adminSecret()!).update(`${request}:${code}`).digest();

/**
 * Step one: an email. If it is an admin's (and not asked too often), a code goes to it in the background. Any address
 * gets the same answer, a request id, so the answer says nothing about who the admins are.
 */
export function startEmailSignIn(rawEmail: string, ip: string): { request: string } {
  sweep();
  const email = normalEmail(rawEmail);
  const role = adminEmails().get(email) ?? null;
  const request = randomBytes(18).toString('base64url');
  const expires = Date.now() + EMAIL_CODE_MS;
  const sent = (sentTo.get(email) ?? []).filter((at) => Date.now() - at < 60 * 60 * 1000);
  const tooSoon = sent.length >= EMAILS_PER_HOUR || (sent.length > 0 && Date.now() - sent[sent.length - 1] < EMAIL_GAP_MS);

  if (!role || tooSoon) {
    // Nothing is sent. Asked again too soon, the code already on its way still works with this request.
    const last = role ? latest.get(email) : undefined;
    const target = last ? requests.get(last) : undefined;
    requests.set(request, target ? { ...target, hash: '', tries: 0, alias: last! } : { email: null, hash: '', expires, tries: 0, alias: null });
    auditQuietly({ actor: role ? email : 'unknown', role, action: 'auth.failed', target: role ? 'email-too-soon' : 'email-not-admin', ip });
    return { request };
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  requests.set(request, { email, hash: codeHash(request, code).toString('hex'), expires, tries: 0, alias: null });
  latest.set(email, request);
  sentTo.set(email, [...sent, Date.now()]);
  void sendAdminCode(email, code, ip)
    .then((ok) => auditQuietly({ actor: email, role, action: ok ? 'auth.code-sent' : 'auth.code-not-sent', target: null, ip }))
    .catch(() => undefined);
  return { request };
}

/**
 * Step two: the code from the email. Then a ticket for the authenticator code, with a QR to set one up the first time.
 */
export async function finishEmailCode(
  requestId: string,
  code: string,
  ip: string
): Promise<{ ticket: string; enroll: { secret: string; uri: string } | null }> {
  sweep();
  const asked = requests.get(requestId);
  const id = asked?.alias ?? requestId;
  const pending = asked?.alias ? requests.get(asked.alias) : asked;
  if (!asked || !pending) {
    requests.delete(requestId);
    throw new AuthError('That code expired. Ask for a new one.');
  }
  const given = codeHash(id, code.trim());
  const ok = !!pending.email && pending.hash.length === 64 && timingSafeEqual(given, Buffer.from(pending.hash, 'hex'));
  const role = pending.email ? adminEmails().get(pending.email) ?? null : null;
  if (!ok || !role) {
    // Wrong tries count against the code, whichever request carried them
    pending.tries += 1;
    auditQuietly({ actor: pending.email ?? 'unknown', role, action: 'auth.failed', target: 'email-code', ip });
    if (pending.tries >= MAX_CODE_TRIES) {
      requests.delete(id);
      requests.delete(requestId);
    }
    throw new AuthError(pending.tries >= MAX_CODE_TRIES ? 'Too many wrong codes. Ask for a new one.' : 'That code is wrong. Check the latest email.');
  }
  requests.delete(id);
  requests.delete(requestId);

  const email = pending.email!;
  const enrolled = await totpRow(email);
  const ticket = randomBytes(24).toString('base64url');
  const enroll = enrolled ? null : newSecret();
  tickets.set(ticket, { email, expires: Date.now() + TICKET_MS, enroll, tries: 0 });
  return { ticket, enroll: enroll ? { secret: enroll, uri: otpauthUri(enroll, email) } : null };
}

async function totpRow(email: string): Promise<{ secret: string; lastStep: number } | null> {
  if (!pool || !(await dbReady())) throw new AuthError('The database is unavailable', 503);
  const row = (await pool.query('select secret, last_step from admin_totp where admin = $1', [email])).rows[0];
  return row ? { secret: row.secret, lastStep: Number(row.last_step) } : null;
}

/**
 * The code from the authenticator app. A first sign-in saves the secret once its code checks out. A code works once.
 */
export async function finishCode(ticketId: string, code: string, ip: string, userAgent: string | undefined): Promise<{ token: string; session: AdminSession }> {
  sweep();
  const ticket = tickets.get(ticketId);
  if (!ticket) throw new AuthError('Sign-in expired. Start again.');
  const role = adminEmails().get(ticket.email);
  if (!role) throw new AuthError('This address is not an admin', 403);
  const secretKey = adminSecret()!;

  const stored = ticket.enroll ? null : await totpRow(ticket.email);
  const secret = ticket.enroll ?? (stored ? decryptSecret(stored.secret, secretKey) : null);
  if (!secret) throw new AuthError('Sign-in expired. Start again.');
  const step = checkCode(secret, code.trim());
  if (step === null || (stored && step <= stored.lastStep)) {
    ticket.tries += 1;
    auditQuietly({ actor: ticket.email, role, action: 'auth.failed', target: 'authenticator-code', ip });
    if (ticket.tries >= MAX_CODE_TRIES) tickets.delete(ticketId);
    throw new AuthError(ticket.tries >= MAX_CODE_TRIES ? 'Too many wrong codes. Start again.' : 'That code is wrong or already used.');
  }
  tickets.delete(ticketId);

  if (ticket.enroll) {
    await pool!.query(
      `insert into admin_totp (admin, secret, last_step) values ($1, $2, $3)
       on conflict (admin) do update set secret = excluded.secret, last_step = excluded.last_step, created_at = now()`,
      [ticket.email, encryptSecret(secret, secretKey), step]
    );
  } else {
    await pool!.query('update admin_totp set last_step = $2 where admin = $1', [ticket.email, step]);
  }

  const token = randomBytes(32).toString('base64url');
  const id = randomBytes(6).toString('hex');
  const expires = new Date(Date.now() + SESSION_MS);
  await pool!.query(
    `insert into admin_sessions (id, token_hash, admin, expires_at, ip, user_agent) values ($1, $2, $3, $4, $5, $6)`,
    [id, hashToken(token), ticket.email, expires, ip, (userAgent || '').slice(0, 200)]
  );
  auditQuietly({ actor: ticket.email, role, action: ticket.enroll ? 'auth.enrolled' : 'auth.sign-in', target: id, ip });
  return { token, session: { id, email: ticket.email, role, expiresAt: expires.toISOString() } };
}

// ---------- Sessions ----------

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const sessionCache = new Map<string, { session: Omit<AdminSession, 'role'>; checkedAt: number; lastSeen: number }>();

async function lookup(token: string): Promise<AdminSession | null> {
  const hash = hashToken(token);
  const now = Date.now();
  let entry = sessionCache.get(hash);
  if (!entry || now - entry.checkedAt > 30_000) {
    if (!pool || !(await dbReady())) return null;
    const row = (await pool.query('select id, admin, expires_at, last_seen from admin_sessions where token_hash = $1', [hash])).rows[0];
    if (!row) {
      sessionCache.delete(hash);
      return null;
    }
    entry = {
      session: { id: row.id, email: row.admin, expiresAt: new Date(row.expires_at).toISOString() },
      checkedAt: now,
      lastSeen: new Date(row.last_seen).getTime(),
    };
    sessionCache.set(hash, entry);
  }
  if (Date.parse(entry.session.expiresAt) < now || now - entry.lastSeen > IDLE_MS) return null;
  const role = adminEmails().get(entry.session.email);
  if (!role) return null;
  // Mark it used, at most once a minute
  if (now - entry.lastSeen > 60_000) {
    entry.lastSeen = now;
    void pool?.query('update admin_sessions set last_seen = now() where token_hash = $1', [hash]).catch(() => undefined);
  }
  return { ...entry.session, role };
}

export function requireAdmin(min: Role) {
  return async (req: AdminRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const session = token ? await lookup(token).catch(() => null) : null;
    if (!session) return res.status(401).json({ success: false, error: 'Sign in again' });
    if (RANK[session.role] < RANK[min]) {
      return res.status(403).json({ success: false, error: `This needs the ${min} role. You are ${session.role === 'viewer' ? 'read-only' : session.role}.` });
    }
    req.admin = session;
    return next();
  };
}

export async function endSession(id: string): Promise<void> {
  if (!pool) return;
  const rows = (await pool.query('delete from admin_sessions where id = $1 returning token_hash', [id])).rows;
  for (const row of rows) sessionCache.delete(row.token_hash);
}

export async function listSessions(): Promise<{ id: string; email: string; createdAt: string; lastSeen: string; expiresAt: string; ip: string | null }[]> {
  if (!pool || !(await dbReady())) return [];
  await pool.query(`delete from admin_sessions where expires_at < now() or last_seen < now() - interval '1 hour'`);
  const rows = (await pool.query('select id, admin, created_at, last_seen, expires_at, ip from admin_sessions order by last_seen desc')).rows;
  return rows.map((row) => ({
    id: row.id,
    email: row.admin,
    createdAt: new Date(row.created_at).toISOString(),
    lastSeen: new Date(row.last_seen).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    ip: row.ip,
  }));
}

export async function enrolledAdmins(): Promise<Set<string>> {
  if (!pool || !(await dbReady())) return new Set();
  return new Set((await pool.query('select admin from admin_totp')).rows.map((row) => row.admin));
}

// An owner clears another admin's authenticator: their next sign-in sets up a new one, and their sessions end
export async function resetTotp(email: string): Promise<void> {
  if (!pool) return;
  await pool.query('delete from admin_totp where admin = $1', [email]);
  const rows = (await pool.query('delete from admin_sessions where admin = $1 returning token_hash', [email])).rows;
  for (const row of rows) sessionCache.delete(row.token_hash);
}
