import { PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';
import { getRoute } from '../registry/routes';
import { solanaNetwork } from '../config/runtime';

/**
 * ADMIN INTELLIGENCE: EVENTS
 * What people do in the app, for the admin (14 Dec 2026, owner's call: keep addresses, with consent). The browser
 * sends events only after Accept All (frontend/lib/analytics.ts), the Android app until Analytics is off in its
 * Settings (mobile/src/features/hermes/analytics.ts, as disclosed on the Privacy page); the API checks each one against this list and
 * refuses anything it doesn't know. The API records each transaction's stages itself (services/transactions.ts), for
 * every wallet, as a service record. Never a balance, a key, a signature from the browser or free text: only the
 * fields below. Protocols come from the route registry, never from the browser. Ingestion never holds up a request:
 * events wait in memory and are written every few seconds, and a failure is counted in analytics_health, not lost
 * silently.
 */

export type EventSource = 'web' | 'android' | 'api';
export type Category = 'wallet' | 'discovery' | 'decision' | 'transaction' | 'other';

type Field =
  | { kind: 'enum'; values: readonly string[]; optional?: boolean }
  | { kind: 'route'; optional?: boolean }
  | { kind: 'token'; optional?: boolean }
  | { kind: 'number'; min: number; max: number; optional?: boolean }
  | { kind: 'text'; max: number; pattern: RegExp; optional?: boolean };

const TOKEN_FIELD: Field = { kind: 'token' };
const ROUTE_FIELD: Field = { kind: 'route' };
const TX_KINDS = ['deposit', 'split', 'pay', 'withdraw', 'reroute'] as const;
const SORTS = ['safety', 'apy', 'match'] as const;

// The events a browser may send, and their fields. Keep in step with EventProps in frontend/lib/analytics.ts.
export const CLIENT_EVENTS: Record<string, { category: Category; fields: Record<string, Field> }> = {
  wallet_connected: { category: 'wallet', fields: { walletApp: { kind: 'text', max: 40, pattern: /^[\w .+-]+$/, optional: true } } },
  wallet_disconnected: { category: 'wallet', fields: {} },
  // A visit's first page (29 Dec 2026): the site that sent it (its domain alone), its ref and UTM tags, and the page it
  // landed on (the path alone, no query or #). Sent once per visit, after Accept All.
  visit_started: {
    category: 'discovery',
    fields: {
      referrer: { kind: 'text', max: 80, pattern: /^[a-z0-9.-]+$/, optional: true },
      ref: { kind: 'text', max: 60, pattern: /^[\w.+-]+$/, optional: true },
      utmSource: { kind: 'text', max: 60, pattern: /^[\w .+-]+$/, optional: true },
      utmMedium: { kind: 'text', max: 60, pattern: /^[\w .+-]+$/, optional: true },
      utmCampaign: { kind: 'text', max: 60, pattern: /^[\w .+-]+$/, optional: true },
      landing: { kind: 'text', max: 120, pattern: /^\/[\w./-]*$/ },
    },
  },
  page_viewed: { category: 'discovery', fields: { page: { kind: 'enum', values: ['app', 'portfolio', 'settings'] } } },
  opportunity_list_viewed: {
    category: 'discovery',
    fields: { token: TOKEN_FIELD, view: { kind: 'enum', values: ['top_rated', 'all', 'match'] }, sort: { kind: 'enum', values: SORTS } },
  },
  opportunity_viewed: { category: 'discovery', fields: { route: ROUTE_FIELD } },
  protocol_detail_viewed: { category: 'discovery', fields: { route: ROUTE_FIELD, part: { kind: 'enum', values: ['details', 'why'] } } },
  asset_selected: { category: 'discovery', fields: { token: TOKEN_FIELD } },
  sort_changed: { category: 'decision', fields: { sort: { kind: 'enum', values: SORTS } } },
  filter_applied: {
    category: 'decision',
    fields: {
      filter: { kind: 'enum', values: ['view', 'horizon'] },
      value: { kind: 'enum', values: ['top_rated', 'all', 'match', '1m', '6m', '1y'] },
    },
  },
  risk_preference_selected: {
    category: 'decision',
    fields: {
      risk: { kind: 'enum', values: ['low', 'moderate', 'any'] },
      horizon: { kind: 'enum', values: ['1m', '6m', '1y'] },
      liquidity: { kind: 'enum', values: ['any-day', 'can-wait'] },
    },
  },
  strategy_selected: {
    category: 'decision',
    fields: {
      strategy: { kind: 'enum', values: ['single', 'split', 'pay_with'] },
      parts: { kind: 'number', min: 2, max: 3, optional: true },
      pay: { kind: 'token', optional: true },
    },
  },
  amount_entered: { category: 'decision', fields: { token: TOKEN_FIELD, amount: { kind: 'number', min: 0, max: 1e9 } } },
  quote_received: {
    category: 'decision',
    fields: {
      token: TOKEN_FIELD,
      amount: { kind: 'number', min: 0, max: 1e9 },
      best: { kind: 'route', optional: true },
      quoted: { kind: 'number', min: 0, max: 100 },
    },
  },
  quote_requested: { category: 'transaction', fields: { kind: { kind: 'enum', values: TX_KINDS }, route: { kind: 'route', optional: true } } },
  quote_rejected: { category: 'transaction', fields: { kind: { kind: 'enum', values: TX_KINDS }, route: { kind: 'route', optional: true } } },
  portfolio_viewed: { category: 'other', fields: { positions: { kind: 'number', min: 0, max: 1000 } } },
  alerts_enabled: {
    category: 'other',
    fields: {
      channel: { kind: 'enum', values: ['push', 'email', 'telegram'] },
      scope: { kind: 'enum', values: ['route', 'positions'] },
      route: { kind: 'route', optional: true },
    },
  },
};

// The stages the API records for each transaction, per family: deposits (a split's parts and Pay with included),
// withdrawals and Reroutes
export const TX_FAMILIES = ['deposit', 'withdrawal', 'reroute'] as const;
export type TxFamily = (typeof TX_FAMILIES)[number];
export const TX_STAGES = ['initiated', 'signature_received', 'confirmed', 'finalized', 'failed', 'expired', 'abandoned'] as const;
export type TxStage = (typeof TX_STAGES)[number];

export function categoryOf(name: string): Category {
  if (CLIENT_EVENTS[name]) return CLIENT_EVENTS[name].category;
  return TX_FAMILIES.some((family) => name.startsWith(`${family}_`)) ? 'transaction' : 'other';
}

// ---------- Health counters ----------

const health = new Map<string, number>();
const healthKey = (day: string, metric: string, detail: string) => `${day}|${metric}|${detail}`;
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Count something about the pipeline itself (services/events.ts, services/transactions.ts): written every minute
 */
export function noteHealth(metric: string, detail = '', count = 1): void {
  const key = healthKey(today(), metric, detail.slice(0, 60));
  health.set(key, (health.get(key) ?? 0) + count);
}

async function flushHealth(): Promise<void> {
  if (health.size === 0) return;
  const entries = [...health.entries()];
  health.clear();
  try {
    for (const [key, count] of entries) {
      const [day, metric, detail] = key.split('|');
      await pool!.query(
        `insert into analytics_health (day, metric, detail, count) values ($1, $2, $3, $4)
         on conflict (day, metric, detail) do update set count = analytics_health.count + excluded.count`,
        [day, metric, detail, count]
      );
    }
  } catch (error) {
    // Put them back for the next try
    for (const [key, count] of entries) health.set(key, (health.get(key) ?? 0) + count);
    logger.info(`Analytics health not written: ${error instanceof Error ? error.message : error}`);
  }
}

// ---------- Wallets ----------

const walletIds = new Map<string, { id: number; touched: number }>();

export function validWallet(address: unknown): address is string {
  if (typeof address !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return false;
  try {
    return new PublicKey(address).toBase58() === address;
  } catch {
    return false;
  }
}

/**
 * The wallet's row id, made on first sight, and its last activity moved to now (at most once a minute per wallet)
 */
export async function walletId(address: string): Promise<number | null> {
  if (!validWallet(address) || !pool) return null;
  const known = walletIds.get(address);
  const now = Date.now();
  if (known && now - known.touched < 60_000) return known.id;
  const row = (
    await pool.query(
      `insert into wallets (address, network) values ($1, $2)
       on conflict (address, network) do update set last_active_at = greatest(wallets.last_active_at, now())
       returning id`,
      [address, solanaNetwork()]
    )
  ).rows[0];
  const id = Number(row.id);
  walletIds.set(address, { id, touched: now });
  if (walletIds.size > 20_000) walletIds.delete(walletIds.keys().next().value as string);
  return id;
}

// ---------- Ingestion ----------

interface Pending {
  clientId: string | null;
  name: string;
  version: number;
  wallet: string | null;
  session: string | null;
  clientAt: Date | null;
  surface: string | null;
  routeId: string | null;
  token: string | null;
  amount: number | null;
  transactionId: number | null;
  properties: Record<string, unknown>;
  source: EventSource;
  appVersion: string | null;
  tries: number;
}

const MAX_BUFFER = 5000;
const MAX_BATCH = 20;
const MAX_TRIES = 3;
let buffer: Pending[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function enqueue(event: Pending): void {
  buffer.push(event);
  if (buffer.length > MAX_BUFFER) {
    const over = buffer.length - MAX_BUFFER;
    buffer = buffer.slice(over);
    noteHealth('events_dropped', 'buffer_full', over);
  }
  if (!flushTimer) flushTimer = setTimeout(() => void flushEvents(), 5000);
}

function checkField(field: Field, value: unknown): unknown | undefined {
  switch (field.kind) {
    case 'enum':
      return typeof value === 'string' && field.values.includes(value) ? value : undefined;
    case 'route':
      return typeof value === 'string' && getRoute(value) ? value : undefined;
    case 'token':
      return value === 'SOL' || value === 'USDC' || value === 'USDT' || value === 'JupUSD' ? value : undefined;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) && value >= field.min && value <= field.max ? value : undefined;
    case 'text':
      return typeof value === 'string' && value.length <= field.max && field.pattern.test(value) ? value : undefined;
  }
}

type Refusal = 'unknown_event' | 'bad_field' | 'bad_wallet' | 'bad_id' | 'bad_time' | 'bad_session';

function check(raw: unknown, source: EventSource, appVersion: string | null): Pending | Refusal {
  if (!raw || typeof raw !== 'object') return 'unknown_event';
  const event = raw as Record<string, unknown>;
  const spec = typeof event.name === 'string' ? CLIENT_EVENTS[event.name] : undefined;
  if (!spec || typeof event.name !== 'string') return 'unknown_event';
  if (typeof event.id !== 'string' || !/^[\w-]{8,64}$/.test(event.id)) return 'bad_id';
  if (event.wallet != null && !validWallet(event.wallet)) return 'bad_wallet';
  if (event.session != null && (typeof event.session !== 'string' || !/^[\w-]{8,64}$/.test(event.session))) return 'bad_session';
  let clientAt: Date | null = null;
  if (event.at != null) {
    if (typeof event.at !== 'number' || !Number.isFinite(event.at)) return 'bad_time';
    // A day late or an hour early is a clock or a replay, not an event
    if (event.at < Date.now() - 24 * 60 * 60 * 1000 || event.at > Date.now() + 60 * 60 * 1000) return 'bad_time';
    clientAt = new Date(event.at);
  }
  const props = event.props && typeof event.props === 'object' ? (event.props as Record<string, unknown>) : {};
  const properties: Record<string, unknown> = {};
  for (const key of Object.keys(props)) if (!spec.fields[key]) return 'bad_field';
  for (const [key, field] of Object.entries(spec.fields)) {
    const value = props[key];
    if (value === undefined || value === null) {
      if (!field.optional) return 'bad_field';
      continue;
    }
    const checked = checkField(field, value);
    if (checked === undefined) return 'bad_field';
    properties[key] = checked;
  }
  const routeId = (properties.route as string | undefined) ?? (properties.best as string | undefined) ?? null;
  const surface = typeof event.surface === 'string' && /^\/[\w/-]{0,79}$/.test(event.surface) ? event.surface : null;
  return {
    clientId: event.id,
    name: event.name,
    version: event.v === 1 ? 1 : 1,
    wallet: (event.wallet as string | null | undefined) ?? null,
    session: (event.session as string | null | undefined) ?? null,
    clientAt,
    surface,
    routeId,
    token: (properties.token as string | undefined) ?? null,
    amount: typeof properties.amount === 'number' ? properties.amount : null,
    transactionId: null,
    properties,
    source,
    appVersion,
    tries: 0,
  };
}

export interface IngestResult {
  accepted: number;
  rejected: { index: number; reason: Refusal | 'too_many' }[];
}

/**
 * A batch the browser sent: each event checked, the good ones queued. Never throws.
 */
export function ingest(body: unknown, defaultSource: EventSource = 'web'): IngestResult | null {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { events?: unknown }).events)) return null;
  const { events, source, version } = body as { events: unknown[]; source?: unknown; version?: unknown };
  const from: EventSource = source === 'android' ? 'android' : defaultSource;
  const appVersion = typeof version === 'string' && /^[\w.-]{1,20}$/.test(version) ? version : null;
  const result: IngestResult = { accepted: 0, rejected: [] };
  noteHealth('events_received', from, events.length);
  events.forEach((raw, index) => {
    if (index >= MAX_BATCH) {
      result.rejected.push({ index, reason: 'too_many' });
      noteHealth('events_rejected', 'too_many');
      return;
    }
    const checked = check(raw, from, appVersion);
    if (typeof checked === 'string') {
      result.rejected.push({ index, reason: checked });
      noteHealth('events_rejected', checked);
      return;
    }
    result.accepted += 1;
    enqueue(checked);
  });
  return result;
}

/**
 * An event the API records itself: a transaction's stage, tied to its transaction row
 */
export function recordServerEvent(input: {
  name: string;
  wallet: string | null;
  routeId: string | null;
  token: string | null;
  amount: number | null;
  transactionId: number | null;
  properties?: Record<string, unknown>;
}): void {
  enqueue({
    clientId: null,
    name: input.name,
    version: 1,
    wallet: input.wallet,
    session: null,
    clientAt: null,
    surface: null,
    routeId: input.routeId,
    token: input.token,
    amount: input.amount,
    transactionId: input.transactionId,
    properties: input.properties ?? {},
    source: 'api',
    appVersion: null,
    tries: 0,
  });
}

let writing: Promise<void> | null = null;

/**
 * Write the queued events. Wallets are made or touched first; a browser event already written (the same id sent
 * twice) is skipped and counted as a duplicate. A failed write keeps the events for up to three tries.
 */
// Events waiting to be written, for the admin's pipeline health
export function eventBufferSize(): number {
  return buffer.length;
}

export function flushEvents(): Promise<void> {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  if (!writing) writing = write().finally(() => (writing = null));
  return writing;
}

async function write(): Promise<void> {
  if (buffer.length === 0) return;
  if (!pool || !(await dbReady())) {
    // No database: keep them a while, counted once they spill
    if (buffer.length > 0 && !flushTimer) flushTimer = setTimeout(() => void flushEvents(), 30_000);
    return;
  }
  const batch = buffer.splice(0, 500);
  const retry: Pending[] = [];
  for (const event of batch) {
    try {
      const wallet = event.wallet ? await walletId(event.wallet) : null;
      const route = event.routeId ? getRoute(event.routeId) : undefined;
      const inserted = await pool.query(
        `insert into activity_events (client_event_id, event_name, event_version, wallet_id, session_id, client_occurred_at,
           surface, route_id, protocol_id, token, amount, transaction_id, properties, source, app_version)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         on conflict (client_event_id) do nothing`,
        [
          event.clientId,
          event.name,
          event.version,
          wallet,
          event.session,
          event.clientAt,
          event.surface,
          route?.id ?? null,
          route?.protocol ?? null,
          event.token,
          event.amount,
          event.transactionId,
          JSON.stringify(event.properties),
          event.source,
          event.appVersion,
        ]
      );
      if (!inserted.rowCount) {
        noteHealth('events_duplicate', event.source);
        continue;
      }
      noteHealth('events_written', event.source);
      // A wallet that connects in a session owns what that session did before it connected, the same tab within a day
      if (event.name === 'wallet_connected' && wallet && event.session) {
        await pool.query(
          `update activity_events set wallet_id = $1
           where session_id = $2 and wallet_id is null and received_at > now() - interval '1 day'`,
          [wallet, event.session]
        );
      }
    } catch (error) {
      event.tries += 1;
      if (event.tries < MAX_TRIES) retry.push(event);
      else noteHealth('events_write_failed', error instanceof Error ? error.message.slice(0, 60) : 'error');
    }
  }
  if (retry.length > 0) buffer.unshift(...retry);
  await flushHealth();
  if (buffer.length > 0 && !flushTimer) flushTimer = setTimeout(() => void flushEvents(), retry.length > 0 ? 30_000 : 1000);
}

/**
 * Every minute: write what waits, then the counters. Once a day: what is past its time goes (events 400 days,
 * transactions two years, wallets with nothing left, the counters 90 days).
 */
let lastPrune = 0;
export async function runEventsMaintenance(): Promise<void> {
  await flushEvents();
  try {
    if (!pool || !(await dbReady())) return;
    await flushHealth();
    if (Date.now() - lastPrune < 24 * 60 * 60 * 1000) return;
    lastPrune = Date.now();
    await pool.query(`delete from activity_events where received_at < now() - interval '400 days'`);
    await pool.query(`delete from transactions where created_at < now() - interval '730 days'`);
    await pool.query(
      `delete from wallets w where w.last_active_at < now() - interval '400 days'
       and not exists (select 1 from transactions t where t.wallet_id = w.id)
       and not exists (select 1 from activity_events e where e.wallet_id = w.id)`
    );
    await pool.query(`delete from analytics_health where day < current_date - 90`);
  } catch (error) {
    logger.warn(`Analytics maintenance failed: ${error instanceof Error ? error.message : error}`);
  }
}
