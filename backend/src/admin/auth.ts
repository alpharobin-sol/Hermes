import { createHash, createPublicKey, randomBytes, verify as verifySignature } from 'crypto';
import { BlockList, isIP } from 'net';
import type { NextFunction, Request, Response } from 'express';
import { PublicKey, Transaction } from '@solana/web3.js';
import bs58 from 'bs58';
import { dbReady, pool } from '../services/db';
import { auditQuietly } from './audit';
import { checkCode, decryptSecret, encryptSecret, newSecret, otpauthUri } from './totp';

/**
 * ADMIN SIGN-IN
 * Three locks, all needed:
 * - A wallet named in ADMIN_WALLETS ("address:owner,address:operator,address:viewer") signs a one-time message. A
 *   hardware wallet that can't sign messages (a Ledger in some wallets) signs a memo transaction instead, which is
 *   checked and never sent.
 * - A six-digit code from an authenticator app. The first sign-in sets it up with a QR code.
 * - ADMIN_IP_ALLOWLIST, when set: only those addresses or ranges reach the admin API at all.
 * Roles come from ADMIN_WALLETS on every request, so taking a wallet out of it ends its sessions at once. Sessions
 * last 8 hours, or an hour without use. Only a hash of each session token is stored.
 * Needs ADMIN_WALLETS, ADMIN_SECRET (32 or more random characters) and DATABASE_URL. Without them the admin API is off.
 */

export type Role = 'owner' | 'operator' | 'viewer';
const RANK: Record<Role, number> = { viewer: 0, operator: 1, owner: 2 };

const SESSION_MS = 8 * 60 * 60 * 1000;
const IDLE_MS = 60 * 60 * 1000;
const NONCE_MS = 5 * 60 * 1000;
const TICKET_MS = 5 * 60 * 1000;
const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const MAX_CODE_TRIES = 5;

export interface AdminSession {
  id: string;
  wallet: string;
  role: Role;
  expiresAt: string;
}

export interface AdminRequest extends Request {
  admin?: AdminSession;
}

export function adminWallets(): Map<string, Role> {
  const map = new Map<string, Role>();
  for (const entry of (process.env.ADMIN_WALLETS || '').split(',')) {
    const [address, role] = entry.split(':').map((part) => part?.trim());
    if (!address) continue;
    try {
      new PublicKey(address);
    } catch {
      continue;
    }
    const r = (role || 'viewer').toLowerCase();
    map.set(address, r === 'owner' || r === 'operator' ? r : 'viewer');
  }
  return map;
}

function adminSecret(): string | null {
  const secret = process.env.ADMIN_SECRET || '';
  return secret.length >= 32 ? secret : null;
}

export function adminEnabled(): boolean {
  return !!pool && adminWallets().size > 0 && !!adminSecret();
}

// Where the dashboard runs. The message it signs names the first one.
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

// ---------- Sign-in: nonce, signature, code ----------

const nonces = new Map<string, { wallet: string; message: string; expires: number }>();
const tickets = new Map<string, { wallet: string; expires: number; enroll: string | null; tries: number }>();

function sweep() {
  const now = Date.now();
  for (const [key, value] of nonces) if (value.expires < now) nonces.delete(key);
  for (const [key, value] of tickets) if (value.expires < now) tickets.delete(key);
}

export class AuthError extends Error {
  constructor(message: string, public readonly status = 401) {
    super(message);
  }
}

export function signInMessage(wallet: string, nonce: string, issued: Date): string {
  const domain = new URL(adminOrigins()[0]).host;
  return [
    `${domain} wants you to sign in to Hermes admin with your Solana account:`,
    wallet,
    '',
    'Signing in costs nothing and sends no transaction.',
    '',
    `URI: ${adminOrigins()[0]}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issued.toISOString()}`,
    `Expiration Time: ${new Date(issued.getTime() + NONCE_MS).toISOString()}`,
  ].join('\n');
}

export function startSignIn(wallet: string): { nonce: string; message: string } {
  sweep();
  if (!adminWallets().has(wallet)) throw new AuthError('This wallet is not an admin', 403);
  const nonce = randomBytes(16).toString('hex');
  const message = signInMessage(wallet, nonce, new Date());
  nonces.set(nonce, { wallet, message, expires: Date.now() + NONCE_MS });
  return { nonce, message };
}

const ED25519_SPKI = Buffer.from('302a300506032b6570032100', 'hex');

function ed25519Valid(wallet: string, message: Buffer, signature: Buffer): boolean {
  if (signature.length !== 64) return false;
  const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI, new PublicKey(wallet).toBuffer()]), format: 'der', type: 'spki' });
  return verifySignature(null, message, key, signature);
}

function decodeBytes(text: string): Buffer {
  return /^[A-Za-z0-9+/]+=*$/.test(text) && text.length % 4 === 0 && !/^[1-9A-HJ-NP-Za-km-z]+$/.test(text)
    ? Buffer.from(text, 'base64')
    : Buffer.from(bs58.decode(text));
}

/**
 * The signed message, or a signed memo transaction carrying it (hardware wallets). Then a ticket for the code step.
 */
export async function finishSignature(
  input: { wallet: string; nonce: string; signature?: string; transaction?: string },
  ip: string
): Promise<{ ticket: string; enroll: { secret: string; uri: string } | null }> {
  sweep();
  const pending = nonces.get(input.nonce);
  nonces.delete(input.nonce);
  const role = adminWallets().get(input.wallet) ?? null;
  const fail = (why: string) => {
    auditQuietly({ actor: input.wallet, role, action: 'auth.failed', target: why, ip });
    return new AuthError('Sign-in failed. Start again.');
  };
  if (!pending || pending.wallet !== input.wallet || !role) throw fail('nonce');

  let valid = false;
  if (input.signature) {
    valid = ed25519Valid(input.wallet, Buffer.from(pending.message, 'utf8'), decodeBytes(input.signature));
  } else if (input.transaction) {
    // A memo transaction from a hardware wallet: the wallet pays, it holds only the memo with this message, and the
    // signature covers it. It is never sent.
    const transaction = Transaction.from(Buffer.from(input.transaction, 'base64'));
    const memo = transaction.instructions;
    const feePayer = transaction.feePayer?.toBase58();
    const signature = transaction.signatures.find((entry) => entry.publicKey.toBase58() === input.wallet)?.signature;
    valid =
      feePayer === input.wallet &&
      memo.length === 1 &&
      memo[0].programId.toBase58() === MEMO_PROGRAM &&
      memo[0].data.toString('utf8') === pending.message &&
      !!signature &&
      ed25519Valid(input.wallet, transaction.serializeMessage(), Buffer.from(signature));
  }
  if (!valid) throw fail('signature');

  const enrolled = await totpRow(input.wallet);
  const ticket = randomBytes(24).toString('base64url');
  const enroll = enrolled ? null : newSecret();
  tickets.set(ticket, { wallet: input.wallet, expires: Date.now() + TICKET_MS, enroll, tries: 0 });
  return { ticket, enroll: enroll ? { secret: enroll, uri: otpauthUri(enroll, `${input.wallet.slice(0, 4)}…${input.wallet.slice(-4)}`) } : null };
}

async function totpRow(wallet: string): Promise<{ secret: string; lastStep: number } | null> {
  if (!pool || !(await dbReady())) throw new AuthError('The database is unavailable', 503);
  const row = (await pool.query('select secret, last_step from admin_totp where wallet = $1', [wallet])).rows[0];
  return row ? { secret: row.secret, lastStep: Number(row.last_step) } : null;
}

/**
 * The code from the authenticator app. A first sign-in saves the secret once its code checks out. A code works once.
 */
export async function finishCode(ticketId: string, code: string, ip: string, userAgent: string | undefined): Promise<{ token: string; session: AdminSession }> {
  sweep();
  const ticket = tickets.get(ticketId);
  if (!ticket) throw new AuthError('Sign-in expired. Start again.');
  const role = adminWallets().get(ticket.wallet);
  if (!role) throw new AuthError('This wallet is not an admin', 403);
  const secretKey = adminSecret()!;

  const stored = ticket.enroll ? null : await totpRow(ticket.wallet);
  const secret = ticket.enroll ?? (stored ? decryptSecret(stored.secret, secretKey) : null);
  if (!secret) throw new AuthError('Sign-in expired. Start again.');
  const step = checkCode(secret, code.trim());
  if (step === null || (stored && step <= stored.lastStep)) {
    ticket.tries += 1;
    auditQuietly({ actor: ticket.wallet, role, action: 'auth.failed', target: 'code', ip });
    if (ticket.tries >= MAX_CODE_TRIES) tickets.delete(ticketId);
    throw new AuthError(ticket.tries >= MAX_CODE_TRIES ? 'Too many wrong codes. Start again.' : 'That code is wrong or already used.');
  }
  tickets.delete(ticketId);

  if (ticket.enroll) {
    await pool!.query(
      `insert into admin_totp (wallet, secret, last_step) values ($1, $2, $3)
       on conflict (wallet) do update set secret = excluded.secret, last_step = excluded.last_step, created_at = now()`,
      [ticket.wallet, encryptSecret(secret, secretKey), step]
    );
  } else {
    await pool!.query('update admin_totp set last_step = $2 where wallet = $1', [ticket.wallet, step]);
  }

  const token = randomBytes(32).toString('base64url');
  const id = randomBytes(6).toString('hex');
  const expires = new Date(Date.now() + SESSION_MS);
  await pool!.query(
    `insert into admin_sessions (id, token_hash, wallet, expires_at, ip, user_agent) values ($1, $2, $3, $4, $5, $6)`,
    [id, hashToken(token), ticket.wallet, expires, ip, (userAgent || '').slice(0, 200)]
  );
  auditQuietly({ actor: ticket.wallet, role, action: ticket.enroll ? 'auth.enrolled' : 'auth.sign-in', target: id, ip });
  return { token, session: { id, wallet: ticket.wallet, role, expiresAt: expires.toISOString() } };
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
    const row = (await pool.query('select id, wallet, expires_at, last_seen from admin_sessions where token_hash = $1', [hash])).rows[0];
    if (!row) {
      sessionCache.delete(hash);
      return null;
    }
    entry = {
      session: { id: row.id, wallet: row.wallet, expiresAt: new Date(row.expires_at).toISOString() },
      checkedAt: now,
      lastSeen: new Date(row.last_seen).getTime(),
    };
    sessionCache.set(hash, entry);
  }
  if (Date.parse(entry.session.expiresAt) < now || now - entry.lastSeen > IDLE_MS) return null;
  const role = adminWallets().get(entry.session.wallet);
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

export async function listSessions(): Promise<{ id: string; wallet: string; createdAt: string; lastSeen: string; expiresAt: string; ip: string | null }[]> {
  if (!pool || !(await dbReady())) return [];
  await pool.query(`delete from admin_sessions where expires_at < now() or last_seen < now() - interval '1 hour'`);
  const rows = (await pool.query('select id, wallet, created_at, last_seen, expires_at, ip from admin_sessions order by last_seen desc')).rows;
  return rows.map((row) => ({
    id: row.id,
    wallet: row.wallet,
    createdAt: new Date(row.created_at).toISOString(),
    lastSeen: new Date(row.last_seen).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    ip: row.ip,
  }));
}

export async function enrolledWallets(): Promise<Set<string>> {
  if (!pool || !(await dbReady())) return new Set();
  return new Set((await pool.query('select wallet from admin_totp')).rows.map((row) => row.wallet));
}

// An owner clears another admin's authenticator: their next sign-in sets up a new one, and their sessions end
export async function resetTotp(wallet: string): Promise<void> {
  if (!pool) return;
  await pool.query('delete from admin_totp where wallet = $1', [wallet]);
  const rows = (await pool.query('delete from admin_sessions where wallet = $1 returning token_hash', [wallet])).rows;
  for (const row of rows) sessionCache.delete(row.token_hash);
}
