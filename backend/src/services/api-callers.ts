import { createHash, createHmac, randomBytes } from 'crypto';
import type { Request } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';

/**
 * WHO CALLS THE PUBLIC API
 * The admin's API page counts calls per key, and with no key every caller fell in one bucket. This names where each
 * call to /v1 and /mcp came from, without keeping an IP:
 * - Hermes's own: the site's server reads (it sends x-hermes-client: site) and anything loaded from a hermesagg.xyz page,
 *   such as the Safety badges on Docs' API page. Shown apart, so the rest is outside use.
 * - An AI agent: the name it gives when it connects to the MCP server (initialize's clientInfo), remembered for its
 *   later calls for an hour under a keyed hash of its IP and client, or an agent's own user agent (Claude, ChatGPT).
 * - A website: the domain of the page that called or shows a badge, from Origin or Referer. The domain alone.
 * - A kind of client: curl, Python, Node.js, a browser opened directly, a link preview, an uptime monitor.
 * Calls are counted per day, client (key or keyless), source and endpoint. How many different callers is a HyperLogLog
 * sketch per day of a keyed hash of each caller's IP and user agent (from ADMIN_SECRET): it can't give an IP back.
 * Written once a minute, kept 90 days. Without DATABASE_URL nothing is kept; without ADMIN_SECRET no callers are counted.
 */

export type SourceKind = 'hermes' | 'site' | 'agent' | 'tool';
export interface CallSource {
  kind: SourceKind;
  name: string;
}

const KEEP_DAYS = 90;
// A day's sources beyond this go in one "others" row per kind, so made-up origins or agent names can't grow the table
const SOURCES_PER_DAY = 300;
const AGENT_MEMORY_MS = 60 * 60 * 1000;
const ALL = '*';

const today = () => new Date().toISOString().slice(0, 10);
const header = (req: Request, name: string) => {
  const value = req.headers[name];
  return (Array.isArray(value) ? value[0] : value) ?? '';
};

// ---------- Where a call came from ----------

const HERMES_HOST = /^(?:www\.|admin\.|api\.)?hermesagg\.xyz$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD = /^(?:[a-z]{2,24}|xn--[a-z0-9-]{1,59})$/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function privateIp(host: string): boolean {
  if (host.includes(':')) return /^(?:::1?$|fc|fd|fe80)/i.test(host);
  const [a, b] = host.split('.').map(Number);
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a === 0;
}

/**
 * A page's domain, from a URL or a bare host: lowercase, no port, no "www.". An address that is an IP is never kept as
 * one. Null when it isn't a web page.
 */
export function domainOf(raw: string): string | null {
  const value = raw.trim();
  if (!value || value === 'null' || value.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (/^(?:chrome|moz|safari-web)-extension:$/.test(url.protocol)) return 'browser extension';
  if (url.protocol === 'file:') return 'local file';
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return 'localhost';
  if (IPV4.test(host) || host.includes(':')) return privateIp(host) ? (host.startsWith('127.') || host === '::1' ? 'localhost' : 'local network') : 'an IP address';
  const bare = host.replace(/^www\./, '');
  const labels = bare.split('.');
  if (bare.length > 100 || labels.length < 2 || !labels.every((l) => LABEL.test(l)) || !TLD.test(labels[labels.length - 1])) return null;
  return bare;
}

// [pattern, kind, name]: agents first, then link previews and crawlers, then tools. Mozilla is a browser.
const CLIENTS: [RegExp, 'agent' | 'tool', string][] = [
  [/claude/i, 'agent', 'Claude'],
  [/chatgpt|openai|gptbot|oai-searchbot/i, 'agent', 'ChatGPT'],
  [/perplexity/i, 'agent', 'Perplexity'],
  [/cursor/i, 'agent', 'Cursor'],
  [/\bgrok\b|\bxai\b/i, 'agent', 'Grok'],
  [/gemini/i, 'agent', 'Gemini'],
  [/windsurf|codeium/i, 'agent', 'Windsurf'],
  [/copilot/i, 'agent', 'Copilot'],
  [/github-camo/i, 'tool', 'GitHub image proxy'],
  [/uptimerobot|pingdom|statuscake|betteruptime|better stack|checkly|hetrix|freshping|site24x7/i, 'tool', 'Uptime monitor'],
  [/googlebot|google-inspectiontool|adsbot-google|googleother/i, 'tool', 'Googlebot'],
  [/bingbot|bingpreview/i, 'tool', 'Bingbot'],
  [/telegrambot/i, 'tool', 'Telegram link preview'],
  [/twitterbot/i, 'tool', 'X link preview'],
  [/slackbot|slack-imgproxy/i, 'tool', 'Slack link preview'],
  [/discordbot/i, 'tool', 'Discord link preview'],
  [/whatsapp/i, 'tool', 'WhatsApp link preview'],
  [/facebookexternalhit|meta-externalagent/i, 'tool', 'Facebook link preview'],
  [/bot\b|crawler|spider|crawl\b/i, 'tool', 'Other crawler'],
  [/^curl\//i, 'tool', 'curl'],
  [/wget/i, 'tool', 'Wget'],
  [/httpie/i, 'tool', 'HTTPie'],
  [/postmanruntime/i, 'tool', 'Postman'],
  [/insomnia/i, 'tool', 'Insomnia'],
  [/python|aiohttp|httpx|urllib|^requests\//i, 'tool', 'Python'],
  [/^node\b|node-fetch|undici|axios|^got\b|^ky\//i, 'tool', 'Node.js'],
  [/deno/i, 'tool', 'Deno'],
  [/\bbun\//i, 'tool', 'Bun'],
  [/go-http-client/i, 'tool', 'Go'],
  [/okhttp/i, 'tool', 'OkHttp (Java or Android)'],
  [/^java\/|apache-httpclient/i, 'tool', 'Java'],
  [/reqwest|^hyper\//i, 'tool', 'Rust'],
  [/ruby|faraday/i, 'tool', 'Ruby'],
  [/guzzle|php/i, 'tool', 'PHP'],
  [/^dart\//i, 'tool', 'Dart'],
];

export function clientKind(userAgent: string): { kind: 'agent' | 'tool' | 'browser'; name: string } {
  const ua = userAgent.slice(0, 400);
  if (!ua.trim()) return { kind: 'tool', name: 'No user agent' };
  for (const [pattern, kind, name] of CLIENTS) if (pattern.test(ua)) return { kind, name };
  if (/^mozilla\/5\.0/i.test(ua)) return { kind: 'browser', name: 'Browser' };
  return { kind: 'tool', name: 'Other client' };
}

/** An agent's own name, as it gave it: letters, numbers, spaces and . _ ( ) / - only, at most 40 */
export function agentName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/[^A-Za-z0-9 ._()/-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return name.length >= 2 ? name : null;
}

/** Where one call came from. Hermes's own first, then an agent, a website, a browser opened directly, a kind of client. */
export function sourceOf(req: Request, agent: string | null): CallSource {
  if (header(req, 'x-hermes-client').toLowerCase() === 'site') return { kind: 'hermes', name: 'server' };
  const page = domainOf(header(req, 'origin')) ?? domainOf(header(req, 'referer'));
  if (page && HERMES_HOST.test(page)) return { kind: 'hermes', name: 'pages' };
  if (agent) return { kind: 'agent', name: agent };
  const client = clientKind(header(req, 'user-agent'));
  if (client.kind === 'agent') return { kind: 'agent', name: client.name };
  if (page) return { kind: 'site', name: page };
  if (client.kind === 'browser') return { kind: 'tool', name: 'Browser, opened directly' };
  return { kind: 'tool', name: client.name };
}

export const sourceId = (source: CallSource) => `${source.kind}:${source.name}`;

// ---------- Callers, hashed ----------

let keyCache: { secret: string; key: Buffer } | null = null;
function sketchKey(): Buffer | null {
  const secret = process.env.ADMIN_SECRET || '';
  if (secret.length < 32) return null;
  if (keyCache?.secret !== secret) keyCache = { secret, key: createHmac('sha256', secret).update('hermes api caller sketch v1').digest() };
  return keyCache.key;
}
// The agent memory lives only in this process, so a random salt does when ADMIN_SECRET is missing
const MEMORY_SALT = randomBytes(32);

export function callerOf(req: Request): string {
  const ip = header(req, 'cf-connecting-ip') || req.ip || 'unknown';
  return `${ipKeyGenerator(ip)}\n${header(req, 'user-agent').slice(0, 400)}`;
}

// An agent's name by a hash of its IP and client, an hour, so its tool calls after initialize count under the name
const agents = new Map<string, { name: string; at: number }>();
const memoryId = (req: Request) => createHash('sha256').update(MEMORY_SALT).update(callerOf(req)).digest('hex').slice(0, 32);

export function rememberAgent(req: Request, name: string): void {
  const now = Date.now();
  const id = memoryId(req);
  // Set again at the end, so the map runs oldest first and the sweep below stops at the first fresh one
  agents.delete(id);
  agents.set(id, { name, at: now });
  for (const [oldest, entry] of agents) {
    if (agents.size <= 5000 && now - entry.at < AGENT_MEMORY_MS) break;
    agents.delete(oldest);
  }
}

export function agentFor(req: Request): string | null {
  const id = memoryId(req);
  const entry = agents.get(id);
  if (!entry) return null;
  if (Date.now() - entry.at > AGENT_MEMORY_MS) {
    agents.delete(id);
    return null;
  }
  return entry.name;
}

// ---------- The sketch (HyperLogLog, as services/wallets.ts) ----------

const SOURCE_REGISTERS = 1 << 10; // per source and day: within about 3% above a few hundred callers
const ALL_REGISTERS = 1 << 12; // every caller outside Hermes per day: within about 1.6%

function place(hash: Buffer, m: number): { index: number; rank: number } {
  const index = ((hash[0] << 8) | hash[1]) & (m - 1);
  let rank = 1;
  for (let i = 2; i < 10; i++) {
    const byte = hash[i];
    if (byte === 0) {
      rank += 8;
      continue;
    }
    rank += Math.clz32(byte) - 24;
    break;
  }
  return { index, rank };
}

export function estimate(registers: Uint8Array): number {
  const m = registers.length;
  let sum = 0;
  let zeros = 0;
  for (let i = 0; i < m; i++) {
    sum += 2 ** -registers[i];
    if (registers[i] === 0) zeros += 1;
  }
  const raw = ((0.7213 / (1 + 1.079 / m)) * m * m) / sum;
  if (raw <= 2.5 * m && zeros > 0) return m * Math.log(m / zeros);
  return raw;
}

function merge(into: Uint8Array, from: Uint8Array): Uint8Array {
  if (from.length !== into.length) return into;
  for (let i = 0; i < into.length; i++) if (from[i] > into[i]) into[i] = from[i];
  return into;
}

const sizeFor = (source: string) => (source === ALL ? ALL_REGISTERS : SOURCE_REGISTERS);
const asSketch = (value: Uint8Array | null | undefined, m: number) => (value && value.length === m ? new Uint8Array(value) : new Uint8Array(m));

// ---------- Counting ----------

const S = '\t';
const counts = new Map<string, number>(); // day, client, source, endpoint -> calls since the last write
const sketches = new Map<string, Uint8Array>(); // day, source -> registers since the last write
const lastSeen = new Map<string, number>(); // source -> last call since the last write
let sourcesDay = '';
const sourcesToday = new Set<string>();

function capped(day: string, source: CallSource): string {
  if (day !== sourcesDay) {
    sourcesDay = day;
    sourcesToday.clear();
  }
  const id = sourceId(source);
  if (sourcesToday.has(id) || source.kind === 'hermes') return id;
  if (sourcesToday.size >= SOURCES_PER_DAY) return `${source.kind}:others`;
  sourcesToday.add(id);
  return id;
}

function mark(day: string, source: string, hash: Buffer) {
  const id = `${day}${S}${source}`;
  const m = sizeFor(source);
  let registers = sketches.get(id);
  if (!registers) {
    registers = new Uint8Array(m);
    sketches.set(id, registers);
  }
  const { index, rank } = place(hash, m);
  if (rank > registers[index]) registers[index] = rank;
}

/**
 * One call to /v1 or /mcp: counted under its source, and its caller in the day's sketches. Never throws, never waits.
 * `agent` is the name an MCP client gave on this request; without it a name it gave earlier is used.
 */
export function noteCall(req: Request, client: string, endpoint: string, agent: string | null = null): void {
  try {
    const source = sourceOf(req, agent ?? agentFor(req));
    const day = today();
    const id = capped(day, source);
    const key = `${day}${S}${client}${S}${id}${S}${endpoint}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    lastSeen.set(id, Date.now());
    const sketch = sketchKey();
    if (sketch) {
      const hash = createHmac('sha256', sketch).update(callerOf(req)).digest();
      mark(day, id, hash);
      if (source.kind !== 'hermes') mark(day, ALL, hash);
    }
  } catch (error) {
    logger.info(`API caller not counted: ${error instanceof Error ? error.message : error}`);
  }
}

// ---------- Writing ----------

let writing: Promise<void> | null = null;
let lastPrune = 0;

/** Write the counts, sketches and last-seen times since the last minute. A failed write keeps them for the next. */
export function flushApiCallers(): Promise<void> {
  if (!writing) writing = write().finally(() => (writing = null));
  return writing;
}

async function write(): Promise<void> {
  if ((counts.size === 0 && sketches.size === 0) || !pool || !(await dbReady())) return;
  // Connect first: a failed connection keeps everything in memory for the next minute
  const client = await pool.connect().catch((error) => {
    logger.warn(`API callers not written: ${error instanceof Error ? error.message : error}`);
    return null;
  });
  if (!client) return;
  const batchCounts = [...counts.entries()];
  const batchSketches = [...sketches.entries()];
  const batchSeen = [...lastSeen.entries()];
  counts.clear();
  sketches.clear();
  lastSeen.clear();
  try {
    await client.query('begin');
    if (batchCounts.length) {
      const values: unknown[] = [];
      const rows = batchCounts.map(([key, calls], i) => {
        values.push(...key.split(S), calls);
        return `($${i * 5 + 1}::date, $${i * 5 + 2}, $${i * 5 + 3}, $${i * 5 + 4}, $${i * 5 + 5}::int)`;
      });
      await client.query(
        `insert into api_sources (day, client, source, endpoint, calls) values ${rows.join(', ')}
         on conflict (day, client, source, endpoint) do update set calls = api_sources.calls + excluded.calls`,
        values
      );
    }
    if (batchSketches.length) {
      const days = batchSketches.map(([id]) => id.split(S)[0]);
      const sources = batchSketches.map(([id]) => id.split(S)[1]);
      const stored = (
        await client.query(
          `select to_char(day, 'YYYY-MM-DD') as day, source, registers from api_source_sketches
           where (day, source) in (select * from unnest($1::date[], $2::text[])) for update`,
          [days, sources]
        )
      ).rows;
      const before = new Map(stored.map((row) => [`${row.day}${S}${row.source}`, row.registers as Uint8Array]));
      const values: unknown[] = [];
      const rows = batchSketches.map(([id, registers], i) => {
        const [day, source] = id.split(S);
        const merged = merge(asSketch(before.get(id), registers.length), registers);
        values.push(day, source, Buffer.from(merged));
        return `($${i * 3 + 1}::date, $${i * 3 + 2}, $${i * 3 + 3}::bytea)`;
      });
      await client.query(
        `insert into api_source_sketches (day, source, registers) values ${rows.join(', ')}
         on conflict (day, source) do update set registers = excluded.registers`,
        values
      );
    }
    if (batchSeen.length) {
      const values: unknown[] = [];
      const rows = batchSeen.map(([source, at], i) => {
        values.push(source, new Date(at).toISOString());
        return `($${i * 2 + 1}, $${i * 2 + 2}::timestamptz, $${i * 2 + 2}::timestamptz)`;
      });
      await client.query(
        `insert into api_source_seen (source, first_seen, last_seen) values ${rows.join(', ')}
         on conflict (source) do update set last_seen = greatest(api_source_seen.last_seen, excluded.last_seen)`,
        values
      );
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    for (const [key, calls] of batchCounts) counts.set(key, (counts.get(key) ?? 0) + calls);
    for (const [id, registers] of batchSketches) {
      const now = sketches.get(id);
      sketches.set(id, now ? merge(now, registers) : registers);
    }
    for (const [source, at] of batchSeen) lastSeen.set(source, Math.max(at, lastSeen.get(source) ?? 0));
    logger.warn(`API callers not written: ${error instanceof Error ? error.message : error}`);
    return;
  } finally {
    client.release();
  }
  if (Date.now() - lastPrune > 24 * 60 * 60 * 1000) {
    lastPrune = Date.now();
    try {
      await pool.query(`delete from api_sources where day < current_date - $1::int`, [KEEP_DAYS]);
      await pool.query(`delete from api_source_sketches where day < current_date - $1::int`, [KEEP_DAYS]);
      await pool.query(`delete from api_source_seen where last_seen < now() - make_interval(days => $1::int)`, [KEEP_DAYS]);
    } catch (error) {
      logger.warn(`API callers not pruned: ${error instanceof Error ? error.message : error}`);
    }
  }
}

// ---------- Reading, for the admin ----------

export interface CallerSource {
  id: string;
  kind: SourceKind;
  name: string;
  calls: number;
  today: number;
  callers: number | null;
  clients: { client: string; calls: number }[];
  endpoints: { endpoint: string; calls: number }[];
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface ApiCallersSummary {
  since: string | null;
  counting: boolean;
  outside: { today: number; month: number };
  hermes: { today: number; month: number };
  callers: { today: number | null; week: number | null; month: number | null };
  days: { day: string; outside: number; hermes: number; callers: number | null }[];
  sources: CallerSource[];
}

const splitId = (id: string): { kind: SourceKind; name: string } => {
  const at = id.indexOf(':');
  return { kind: id.slice(0, at) as SourceKind, name: id.slice(at + 1) };
};

/** The last 30 days by source, for the admin's API page */
export async function apiCallersSummary(): Promise<ApiCallersSummary | null> {
  if (!pool || !(await dbReady())) return null;
  const counting = sketchKey() !== null;
  const [calls, sketchRows, seen, first] = await Promise.all([
    pool.query(
      `select to_char(day, 'YYYY-MM-DD') as day, client, source, endpoint, sum(calls)::int as calls
       from api_sources where day > current_date - 30 group by day, client, source, endpoint`
    ),
    pool.query(`select to_char(day, 'YYYY-MM-DD') as day, source, registers from api_source_sketches where day > current_date - 30`),
    pool.query(`select source, first_seen, last_seen from api_source_seen`),
    pool.query(`select to_char(min(day), 'YYYY-MM-DD') as since from api_sources`),
  ]);
  const now = today();
  const weekFrom = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);

  const byDay = new Map<string, { outside: number; hermes: number }>();
  const bySource = new Map<string, CallerSource & { clientMap: Map<string, number>; endpointMap: Map<string, number> }>();
  const outside = { today: 0, month: 0 };
  const hermes = { today: 0, month: 0 };
  for (const row of calls.rows) {
    const n = Number(row.calls);
    const { kind, name } = splitId(row.source);
    const own = kind === 'hermes';
    const total = own ? hermes : outside;
    total.month += n;
    if (row.day === now) total.today += n;
    const day = byDay.get(row.day) ?? { outside: 0, hermes: 0 };
    day[own ? 'hermes' : 'outside'] += n;
    byDay.set(row.day, day);
    let source = bySource.get(row.source);
    if (!source) {
      source = { id: row.source, kind, name, calls: 0, today: 0, callers: null, clients: [], endpoints: [], firstSeen: null, lastSeen: null, clientMap: new Map(), endpointMap: new Map() };
      bySource.set(row.source, source);
    }
    source.calls += n;
    if (row.day === now) source.today += n;
    source.clientMap.set(row.client, (source.clientMap.get(row.client) ?? 0) + n);
    source.endpointMap.set(row.endpoint, (source.endpointMap.get(row.endpoint) ?? 0) + n);
  }

  // Sketches merge across days, so a caller seen on many days counts once
  const merged = new Map<string, Uint8Array>();
  const allByDay = new Map<string, Uint8Array>();
  const week = new Uint8Array(ALL_REGISTERS);
  const month = new Uint8Array(ALL_REGISTERS);
  for (const row of sketchRows.rows) {
    const m = sizeFor(row.source);
    const registers = asSketch(row.registers, m);
    if (row.source === ALL) {
      allByDay.set(row.day, registers);
      merge(month, registers);
      if (row.day >= weekFrom) merge(week, registers);
      continue;
    }
    merged.set(row.source, merge(merged.get(row.source) ?? new Uint8Array(m), registers));
  }
  const count = (registers: Uint8Array | undefined) => (counting && registers ? Math.round(estimate(registers)) : null);
  const seenMap = new Map(seen.rows.map((row) => [row.source, row]));
  const iso = (value: unknown) => (value ? new Date(value as string).toISOString() : null);

  const sources: CallerSource[] = [...bySource.values()]
    .map(({ clientMap, endpointMap, ...source }) => ({
      ...source,
      callers: counting ? (merged.has(source.id) ? Math.round(estimate(merged.get(source.id)!)) : 0) : null,
      clients: [...clientMap.entries()].map(([client, n]) => ({ client, calls: n })).sort((a, b) => b.calls - a.calls),
      endpoints: [...endpointMap.entries()]
        .map(([endpoint, n]) => ({ endpoint, calls: n }))
        .sort((a, b) => b.calls - a.calls)
        .slice(0, 5),
      firstSeen: iso(seenMap.get(source.id)?.first_seen),
      lastSeen: iso(seenMap.get(source.id)?.last_seen),
    }))
    .sort((a, b) => b.calls - a.calls)
    .slice(0, 200);

  const days: ApiCallersSummary['days'] = [];
  for (let i = 29; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    const totals = byDay.get(day) ?? { outside: 0, hermes: 0 };
    days.push({ day, ...totals, callers: counting ? (allByDay.has(day) ? Math.round(estimate(allByDay.get(day)!)) : 0) : null });
  }

  return {
    since: first.rows[0]?.since ?? null,
    counting,
    outside,
    hermes,
    callers: {
      today: counting ? (allByDay.has(now) ? Math.round(estimate(allByDay.get(now)!)) : 0) : null,
      week: count(week),
      month: count(month),
    },
    days,
    sources,
  };
}
