import { createHash, randomBytes } from 'crypto';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';
import { protocolInfo } from './reporting';

/**
 * PARTNERS AND THEIR KEYS
 * A partner is a protocol Hermes routes to that reads the activity Hermes sends into it (the private notes). No
 * sign-in: a Hermes admin makes the partner, picks its protocols and issues it a key (owner's review, 15 Dec 2026).
 * Only a hash of each key is kept; the key is shown once. Every request reads the key, its partner and its protocols
 * from the database, so a suspended partner or a revoked key is refused on the next request.
 */

export const PARTNER_KEY_PREFIX = 'hpk_';
export const DEFAULT_PARTNER_PER_MINUTE = 60;
const USAGE_KEEP_DAYS = 400;

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export interface PartnerClient {
  keyId: string;
  partnerId: string;
  partnerName: string;
  perMinute: number;
  walletLevel: boolean;
  protocols: string[];
}

/** The partner behind a key, or why it can't read: unknown, revoked, suspended or no protocols */
export async function partnerForKey(given: string): Promise<{ client: PartnerClient } | { refused: 'unknown' | 'suspended' | 'no_protocols' }> {
  if (!given.startsWith(PARTNER_KEY_PREFIX) || given.length < 20 || given.length > 200) return { refused: 'unknown' };
  if (!(await dbReady())) throw new Error('The database is unavailable');
  const row = (
    await pool!.query(
      `select k.id as key_id, k.per_minute, p.id as partner_id, p.name, p.status, p.wallet_level,
         coalesce(array_agg(pp.protocol_id order by pp.protocol_id) filter (where pp.protocol_id is not null), '{}') as protocols
       from partner_api_keys k join partners p on p.id = k.partner_id left join partner_protocols pp on pp.partner_id = p.id
       where k.hash = $1 and k.revoked_at is null
       group by k.id, k.per_minute, p.id, p.name, p.status, p.wallet_level`,
      [hashKey(given)]
    )
  ).rows[0];
  if (!row) return { refused: 'unknown' };
  if (row.status !== 'active') return { refused: 'suspended' };
  if (!row.protocols.length) return { refused: 'no_protocols' };
  return {
    client: {
      keyId: row.key_id,
      partnerId: row.partner_id,
      partnerName: row.name,
      perMinute: row.per_minute,
      walletLevel: row.wallet_level,
      protocols: row.protocols,
    },
  };
}

// ---------- The admin's side ----------

export interface PartnerSummary {
  id: string;
  name: string;
  status: 'active' | 'suspended';
  walletLevel: boolean;
  protocols: { id: string; name: string; routed: boolean }[];
  keys: { id: string; name: string; prefix: string; perMinute: number; createdAt: string; createdBy: string | null; revokedAt: string | null; lastUsedAt: string | null }[];
  usage30d: number;
  lastExport: string | null;
  createdAt: string;
  createdBy: string | null;
}

const iso = (value: unknown): string | null => (value instanceof Date ? value.toISOString() : value == null ? null : String(value));

export async function listPartners(): Promise<PartnerSummary[]> {
  if (!(await dbReady())) return [];
  const [partners, protocols, keys, usage, exports] = await Promise.all([
    pool!.query(`select * from partners order by created_at`),
    pool!.query(`select * from partner_protocols order by protocol_id`),
    pool!.query(`select * from partner_api_keys order by created_at`),
    pool!.query(
      `select k.partner_id, sum(u.calls) as calls from partner_api_usage u join partner_api_keys k on k.id = u.key_id
       where u.day >= current_date - 29 group by 1`
    ),
    pool!.query(`select partner_id, max(created_at) as at from partner_exports group by 1`),
  ]);
  return partners.rows.map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status,
    walletLevel: row.wallet_level,
    protocols: protocols.rows.filter((p) => p.partner_id === row.id).map((p) => protocolInfo(p.protocol_id)),
    keys: keys.rows
      .filter((k) => k.partner_id === row.id)
      .map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        perMinute: k.per_minute,
        createdAt: iso(k.created_at)!,
        createdBy: k.created_by,
        revokedAt: iso(k.revoked_at),
        lastUsedAt: iso(k.last_used_at),
      })),
    usage30d: Number(usage.rows.find((u) => u.partner_id === row.id)?.calls ?? 0),
    lastExport: iso(exports.rows.find((e) => e.partner_id === row.id)?.at),
    createdAt: iso(row.created_at)!,
    createdBy: row.created_by,
  }));
}

export async function getPartner(id: string): Promise<PartnerSummary | null> {
  return (await listPartners()).find((p) => p.id === id) ?? null;
}

// "Nysa Finance" -> "nysa-finance"
export const slugOf = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

export async function createPartner(name: string, protocols: string[], by: string): Promise<string> {
  if (!(await dbReady())) throw new Error('The database is unavailable');
  const id = slugOf(name);
  if (id.length < 2) throw new RangeError('Name the partner with at least two letters or numbers');
  const client = await pool!.connect();
  try {
    await client.query('begin');
    const made = await client.query(`insert into partners (id, name, created_by) values ($1, $2, $3) on conflict (id) do nothing`, [id, name, by]);
    if (!made.rowCount) throw new RangeError(`A partner named ${id} exists already`);
    for (const protocol of protocols) await client.query(`insert into partner_protocols (partner_id, protocol_id) values ($1, $2)`, [id, protocol]);
    await client.query('commit');
    return id;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function updatePartner(id: string, change: { name?: string; status?: 'active' | 'suspended'; walletLevel?: boolean }): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [id];
  if (change.name !== undefined) sets.push(`name = $${values.push(change.name)}`);
  if (change.status !== undefined) sets.push(`status = $${values.push(change.status)}`);
  if (change.walletLevel !== undefined) sets.push(`wallet_level = $${values.push(change.walletLevel)}`);
  if (!sets.length) return;
  await pool!.query(`update partners set ${sets.join(', ')}, updated_at = now() where id = $1`, values);
}

export async function setPartnerProtocols(id: string, protocols: string[]): Promise<void> {
  const client = await pool!.connect();
  try {
    await client.query('begin');
    await client.query(`delete from partner_protocols where partner_id = $1 and not (protocol_id = any($2))`, [id, protocols]);
    for (const protocol of protocols)
      await client.query(`insert into partner_protocols (partner_id, protocol_id) values ($1, $2) on conflict do nothing`, [id, protocol]);
    await client.query(`update partners set updated_at = now() where id = $1`, [id]);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** A new key for a partner, shown once. Only its hash and first characters are kept. */
export async function createPartnerKey(partnerId: string, name: string, perMinute: number, by: string): Promise<{ id: string; key: string; prefix: string }> {
  if (!(await dbReady())) throw new Error('The database is unavailable');
  const id = `pkey_${randomBytes(6).toString('hex')}`;
  const key = `${PARTNER_KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
  const prefix = key.slice(0, 12);
  await pool!.query(
    `insert into partner_api_keys (id, partner_id, name, hash, prefix, per_minute, created_by) values ($1, $2, $3, $4, $5, $6, $7)`,
    [id, partnerId, name, hashKey(key), prefix, perMinute, by]
  );
  return { id, key, prefix };
}

export async function revokePartnerKey(partnerId: string, keyId: string): Promise<boolean> {
  const result = await pool!.query(`update partner_api_keys set revoked_at = now() where id = $1 and partner_id = $2 and revoked_at is null`, [keyId, partnerId]);
  return (result.rowCount ?? 0) > 0;
}

/** Calls per day and endpoint over 30 days, and the latest exports */
export async function partnerActivity(id: string) {
  const [usage, exports] = await Promise.all([
    pool!.query(
      `select u.day, u.endpoint, sum(u.calls) as calls from partner_api_usage u join partner_api_keys k on k.id = u.key_id
       where k.partner_id = $1 and u.day >= current_date - 29 group by 1, 2 order by 1, 2`,
      [id]
    ),
    pool!.query(`select key_id, kind, filters, rows, created_at from partner_exports where partner_id = $1 order by created_at desc limit 50`, [id]),
  ]);
  return {
    usage: usage.rows.map((row) => ({ day: String(row.day), endpoint: row.endpoint, calls: Number(row.calls) })),
    exports: exports.rows.map((row) => ({ keyId: row.key_id, kind: row.kind, filters: row.filters, rows: row.rows, at: iso(row.created_at) })),
  };
}

// ---------- Usage and exports ----------

const counts = new Map<string, number>(); // day|key|endpoint -> calls since the last write

export function countPartnerCall(keyId: string, endpoint: string): void {
  const day = new Date().toISOString().slice(0, 10);
  const key = `${day}|${keyId}|${endpoint}`;
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

let lastPrune = 0;

/** Write the counts since the last minute. A failed write keeps them for the next. */
export async function flushPartnerUsage(): Promise<void> {
  if (counts.size === 0 || !(await dbReady())) return;
  const batch = [...counts.entries()];
  counts.clear();
  try {
    const values: unknown[] = [];
    const rows = batch.map(([key, calls], i) => {
      const [day, keyId, endpoint] = key.split('|');
      values.push(day, keyId, endpoint, calls);
      return `($${i * 4 + 1}::date, $${i * 4 + 2}, $${i * 4 + 3}, $${i * 4 + 4}::int)`;
    });
    await pool!.query(
      `insert into partner_api_usage (day, key_id, endpoint, calls) values ${rows.join(', ')}
       on conflict (day, key_id, endpoint) do update set calls = partner_api_usage.calls + excluded.calls`,
      values
    );
    const keyIds = [...new Set(batch.map(([key]) => key.split('|')[1]))];
    await pool!.query(`update partner_api_keys set last_used_at = now() where id = any($1)`, [keyIds]);
    if (Date.now() - lastPrune > 24 * 60 * 60 * 1000) {
      lastPrune = Date.now();
      await pool!.query(`delete from partner_api_usage where day < current_date - $1::int`, [USAGE_KEEP_DAYS]);
      await pool!.query(`delete from partner_exports where created_at < now() - interval '2 years'`);
    }
  } catch (error) {
    for (const [key, calls] of batch) counts.set(key, (counts.get(key) ?? 0) + calls);
    logger.info(`Partner usage not written: ${error instanceof Error ? error.message : error}`);
  }
}

export async function recordExport(client: PartnerClient, kind: string, filters: Record<string, unknown>, rows: number): Promise<void> {
  await pool!.query(`insert into partner_exports (partner_id, key_id, kind, filters, rows) values ($1, $2, $3, $4, $5)`, [
    client.partnerId,
    client.keyId,
    kind,
    JSON.stringify(filters),
    rows,
  ]);
}
