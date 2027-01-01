import { createHash, randomBytes } from 'crypto';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';

/**
 * PUBLIC API KEYS AND USAGE
 * A key raises a client's limit on the public API (/v1) and lets it register webhooks. Two kinds:
 * - made in the admin (owner), or by a developer on the Docs API page with a code sent to their email
 *   (services/key-requests.ts): only a hash of the key is stored, the key itself is shown once
 * - PUBLIC_API_KEYS on Render, "name:key" pairs, as before
 * A request's key is hashed and looked up, so no key is compared character by character.
 *
 * Usage: every /v1 call is counted per day, client and endpoint (a key's id, or "keyless" for everyone without one).
 * Counts only, never an IP, a query or an answer, written once a minute and kept 90 days.
 */

export interface ApiClient {
  id: string; // key_… for admin keys, env:<name> for PUBLIC_API_KEYS
  name: string;
  perMinute: number;
  source: 'admin' | 'env';
}

export const KEYLESS = 'keyless';
export const DEFAULT_KEYED_PER_MINUTE = Number(process.env.PUBLIC_API_KEYED_PER_MINUTE || 600);
const RELOAD_MS = 60_000;
const KEEP_DAYS = 90;

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

// "partner-a:<key>,partner-b:<key>", each key 16 characters or more
const ENV_CLIENTS = new Map<string, ApiClient>(
  (process.env.PUBLIC_API_KEYS || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const at = entry.indexOf(':');
      return { name: entry.slice(0, at), key: entry.slice(at + 1) };
    })
    .filter((k) => k.name && k.key.length >= 16)
    .map((k) => [hashKey(k.key), { id: `env:${k.name}`, name: k.name, perMinute: DEFAULT_KEYED_PER_MINUTE, source: 'env' as const }])
);

let stored = new Map<string, ApiClient>();
let loadedAt = 0;
let loading: Promise<void> | null = null;

/** Read the admin's keys into memory. Keeps the last good copy when the database can't be reached. */
export function loadApiKeys(): Promise<void> {
  if (loading) return loading;
  const run: Promise<void> = (async () => {
    if (!(await dbReady())) return;
    // A paid key past its date stops working until it is paid again (services/key-orders.ts)
    const rows = (
      await pool!.query(`select id, name, hash, per_minute from api_keys where revoked_at is null and (expires_at is null or expires_at > now())`)
    ).rows;
    stored = new Map(rows.map((row) => [row.hash, { id: row.id, name: row.name, perMinute: row.per_minute, source: 'admin' as const }]));
    loadedAt = Date.now();
  })()
    .catch((error) => {
      logger.warn(`API keys not loaded: ${error instanceof Error ? error.message : error}`);
    })
    .finally(() => {
      loading = null;
    });
  loading = run;
  return run;
}

/** The client a request's key belongs to, or null without a valid key. Never waits: the keys reload in the background. */
export function clientForKey(given: unknown): ApiClient | null {
  if (Date.now() - loadedAt > RELOAD_MS) void loadApiKeys();
  if (typeof given !== 'string' || given.length < 16 || given.length > 200) return null;
  const hash = hashKey(given);
  return ENV_CLIENTS.get(hash) ?? stored.get(hash) ?? null;
}

export function envClients(): ApiClient[] {
  return [...ENV_CLIENTS.values()];
}

/**
 * A new key, shown once. Only its hash and first characters are kept. A key a developer got on the Docs API page
 * (services/key-requests.ts) also keeps the email it was made with and the app's website.
 */
export async function createApiKey(
  name: string,
  perMinute: number,
  by: string,
  self?: { email: string | null; website: string | null; paidDays?: number }
): Promise<{ id: string; key: string; prefix: string }> {
  if (!(await dbReady())) throw new Error('The database is unavailable');
  const id = `key_${randomBytes(6).toString('hex')}`;
  const key = `hk_${randomBytes(24).toString('base64url')}`;
  const prefix = key.slice(0, 10);
  await pool!.query(
    `insert into api_keys (id, name, hash, prefix, per_minute, created_by, email, website, source, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, case when $10::int is null then null else now() + make_interval(days => $10::int) end)`,
    [
      id,
      name,
      hashKey(key),
      prefix,
      perMinute,
      by,
      self?.email ?? null,
      self?.website ?? null,
      self?.paidDays ? 'paid' : self ? 'self' : 'admin',
      self?.paidDays ?? null,
    ]
  );
  await loadApiKeys();
  return { id, key, prefix };
}

/** The stored key a full key belongs to, revoked or expired included, for renewing a paid key */
export async function storedKeyFor(given: string): Promise<{ id: string; name: string; source: string; expiresAt: string | null; revoked: boolean } | null> {
  if (!(await dbReady()) || given.length < 16 || given.length > 200) return null;
  const row = (await pool!.query(`select id, name, source, expires_at, revoked_at from api_keys where hash = $1`, [hashKey(given)])).rows[0];
  if (!row) return null;
  return { id: row.id, name: row.name, source: row.source, expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null, revoked: !!row.revoked_at };
}

/** Move a paid key's date on by a paid period, from today when it had lapsed. Answers the new date. */
export async function extendPaidKey(id: string, days: number): Promise<string> {
  if (!(await dbReady())) throw new Error('The database is unavailable');
  const row = (
    await pool!.query(
      `update api_keys set expires_at = greatest(coalesce(expires_at, now()), now()) + make_interval(days => $2::int)
       where id = $1 returning expires_at`,
      [id, days]
    )
  ).rows[0];
  await loadApiKeys();
  return new Date(row.expires_at).toISOString();
}

/** Keys an email address holds that still work, and keys made on the Docs page in the last day (both for its caps) */
export async function selfKeyCounts(email: string): Promise<{ active: number; lastDay: number }> {
  if (!(await dbReady())) throw new Error('The database is unavailable');
  const row = (
    await pool!.query(
      `select count(*) filter (where email = $1 and revoked_at is null)::int as active,
         count(*) filter (where source = 'self' and created_at > now() - interval '1 day')::int as last_day
       from api_keys`,
      [email]
    )
  ).rows[0];
  return { active: row?.active ?? 0, lastDay: row?.last_day ?? 0 };
}

/** Revoke a key at once, and turn off its webhooks */
export async function revokeApiKey(id: string): Promise<boolean> {
  if (!(await dbReady())) throw new Error('The database is unavailable');
  const result = await pool!.query(`update api_keys set revoked_at = now() where id = $1 and revoked_at is null`, [id]);
  await pool!.query(`update api_webhooks set disabled_at = now(), disabled_reason = 'Key revoked' where client = $1 and disabled_at is null`, [id]);
  await loadApiKeys();
  return (result.rowCount ?? 0) > 0;
}

// ---------- Usage ----------

const counts = new Map<string, number>(); // day|client|endpoint -> calls since the last write

export function countCall(client: string, endpoint: string): void {
  const day = new Date().toISOString().slice(0, 10);
  const key = `${day}|${client}|${endpoint}`;
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

let lastPrune = 0;

/** Write the counts since the last minute. A failed write keeps them for the next. */
export async function flushApiUsage(): Promise<void> {
  if (counts.size === 0 || !(await dbReady())) return;
  const batch = [...counts.entries()];
  counts.clear();
  try {
    const values: unknown[] = [];
    const rows = batch.map(([key, calls], i) => {
      const [day, client, endpoint] = key.split('|');
      values.push(day, client, endpoint, calls);
      return `($${i * 4 + 1}::date, $${i * 4 + 2}, $${i * 4 + 3}, $${i * 4 + 4}::int)`;
    });
    await pool!.query(
      `insert into api_usage (day, client, endpoint, calls) values ${rows.join(', ')}
       on conflict (day, client, endpoint) do update set calls = api_usage.calls + excluded.calls`,
      values
    );
    const keyIds = [...new Set(batch.map(([key]) => key.split('|')[1]).filter((c) => c.startsWith('key_')))];
    if (keyIds.length) await pool!.query(`update api_keys set last_used_at = now() where id = any($1)`, [keyIds]);
    if (Date.now() - lastPrune > 24 * 60 * 60 * 1000) {
      lastPrune = Date.now();
      await pool!.query(`delete from api_usage where day < current_date - $1::int`, [KEEP_DAYS]);
      // A revoked key's email and website go 90 days after it was revoked (the Privacy page says so)
      await pool!.query(
        `update api_keys set email = null, website = null
         where revoked_at < now() - make_interval(days => $1::int) and (email is not null or website is not null)`,
        [KEEP_DAYS]
      );
    }
  } catch (error) {
    for (const [key, calls] of batch) counts.set(key, (counts.get(key) ?? 0) + calls);
    logger.warn(`API usage not written: ${error instanceof Error ? error.message : error}`);
  }
}

export interface ApiUsageSummary {
  days: { day: string; keyless: number; keyed: number }[];
  clients: { client: string; calls: number; today: number }[];
  endpoints: { endpoint: string; calls: number }[];
}

/** The last 30 days, for the admin's API page */
export async function apiUsageSummary(): Promise<ApiUsageSummary | null> {
  if (!(await dbReady())) return null;
  const [days, clients, endpoints] = await Promise.all([
    pool!.query(
      `select to_char(day, 'YYYY-MM-DD') as day, coalesce(sum(calls) filter (where client = $1), 0)::int as keyless,
         coalesce(sum(calls) filter (where client <> $1), 0)::int as keyed
       from api_usage where day > current_date - 30 group by day order by day`,
      [KEYLESS]
    ),
    pool!.query(
      `select client, sum(calls)::int as calls, coalesce(sum(calls) filter (where day = current_date), 0)::int as today
       from api_usage where day > current_date - 30 group by client order by calls desc`
    ),
    pool!.query(`select endpoint, sum(calls)::int as calls from api_usage where day > current_date - 30 group by endpoint order by calls desc limit 12`),
  ]);
  return {
    days: days.rows.map((row) => ({ day: row.day, keyless: row.keyless ?? 0, keyed: row.keyed ?? 0 })),
    clients: clients.rows,
    endpoints: endpoints.rows,
  };
}

export interface StoredKey {
  id: string;
  name: string;
  prefix: string;
  perMinute: number;
  createdAt: string;
  createdBy: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  // 'self' for a key a developer got on the Docs API page, with the email it was made with and the app's website;
  // 'paid' for a key bought in USDC (services/key-orders.ts), which works until expiresAt
  source: 'admin' | 'self' | 'paid';
  expiresAt: string | null;
  email: string | null;
  website: string | null;
}

export async function listApiKeys(): Promise<StoredKey[]> {
  if (!(await dbReady())) return [];
  const rows = (
    await pool!.query(
      `select id, name, prefix, per_minute, created_at, created_by, revoked_at, last_used_at, source, email, website, expires_at
       from api_keys order by revoked_at nulls first, created_at desc`
    )
  ).rows;
  const iso = (value: unknown) => (value ? new Date(value as string).toISOString() : null);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    perMinute: row.per_minute,
    createdAt: iso(row.created_at)!,
    createdBy: row.created_by,
    revokedAt: iso(row.revoked_at),
    lastUsedAt: iso(row.last_used_at),
    source: row.source === 'self' || row.source === 'paid' ? row.source : 'admin',
    expiresAt: iso(row.expires_at),
    email: row.email ?? null,
    website: row.website ?? null,
  }));
}
