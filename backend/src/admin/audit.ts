import { createHash } from 'crypto';
import { logger } from '../utils/logger';
import { dbReady, pool } from '../services/db';

/**
 * AUDIT LOG
 * Every admin action and sign-in: who, what, on what, before and after, from where. Append-only: a trigger in the
 * database refuses updates, deletes and truncates, and each row carries the hash of the row before it, so a row
 * changed or removed with the trigger off breaks the chain, which the Audit page checks.
 */

export interface AuditEntry {
  actor: string; // the admin's wallet, or "system"
  role: string | null;
  action: string; // "route.pause", "controls.banner", "auth.sign-in"...
  target?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}

export interface AuditRow {
  id: number;
  at: string;
  actor: string;
  role: string | null;
  action: string;
  target: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  hash: string;
}

const GENESIS = '0'.repeat(64);
// One writer at a time, so each row's prev_hash is the row before it
const LOCK_KEY = 48014802;

const json = (value: unknown): string | null => (value === undefined ? null : JSON.stringify(value));

function rowHash(prev: string, fields: (string | null)[]): string {
  return createHash('sha256').update(prev).update(JSON.stringify(fields)).digest('hex');
}

export async function audit(entry: AuditEntry): Promise<void> {
  if (!pool || !(await dbReady())) throw new Error('The audit log is unavailable, so the change was not made');
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock($1)', [LOCK_KEY]);
    const last = await client.query('select hash from admin_audit order by id desc limit 1');
    const prev = last.rows[0]?.hash ?? GENESIS;
    const at = new Date().toISOString();
    const fields = [at, entry.actor, entry.role, entry.action, entry.target ?? null, json(entry.before), json(entry.after), entry.ip ?? null];
    await client.query(
      `insert into admin_audit (at, actor, role, action, target, before_json, after_json, ip, prev_hash, hash)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [...fields, prev, rowHash(prev, fields)]
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// For sign-in failures and the like: never stops the request it records
export function auditQuietly(entry: AuditEntry): void {
  audit(entry).catch((error) => logger.warn(`Audit write failed: ${error instanceof Error ? error.message : error}`));
}

export async function auditRows(opts: { limit: number; before?: number; action?: string; target?: string }): Promise<AuditRow[]> {
  if (!pool || !(await dbReady())) return [];
  const params: unknown[] = [opts.limit];
  let where = '';
  if (opts.before) {
    params.push(opts.before);
    where += ` and id < $${params.length}`;
  }
  if (opts.action) {
    params.push(`${opts.action}%`);
    where += ` and action like $${params.length}`;
  }
  if (opts.target) {
    params.push(opts.target);
    where += ` and target = $${params.length}`;
  }
  const rows = (
    await pool.query(
      `select id, at, actor, role, action, target, before_json, after_json, ip, hash from admin_audit
       where true ${where} order by id desc limit $1`,
      params
    )
  ).rows;
  return rows.map((row) => ({
    id: Number(row.id),
    at: new Date(row.at).toISOString(),
    actor: row.actor,
    role: row.role,
    action: row.action,
    target: row.target,
    before: row.before_json ? JSON.parse(row.before_json) : null,
    after: row.after_json ? JSON.parse(row.after_json) : null,
    ip: row.ip,
    hash: row.hash,
  }));
}

/**
 * Walk the whole chain and recompute every hash. Ok, or the first row that doesn't match.
 */
export async function verifyChain(): Promise<{ ok: boolean; rows: number; brokenAt: number | null }> {
  if (!pool || !(await dbReady())) return { ok: false, rows: 0, brokenAt: null };
  const rows = (
    await pool.query(
      `select id, at, actor, role, action, target, before_json, after_json, ip, prev_hash, hash from admin_audit order by id`
    )
  ).rows;
  let prev = GENESIS;
  for (const row of rows) {
    const fields = [
      new Date(row.at).toISOString(),
      row.actor,
      row.role,
      row.action,
      row.target,
      row.before_json,
      row.after_json,
      row.ip,
    ];
    if (row.prev_hash !== prev || rowHash(prev, fields) !== row.hash) return { ok: false, rows: rows.length, brokenAt: Number(row.id) };
    prev = row.hash;
  }
  return { ok: true, rows: rows.length, brokenAt: null };
}
