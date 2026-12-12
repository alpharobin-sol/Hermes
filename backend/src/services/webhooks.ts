import { createHmac, randomBytes } from 'crypto';
import dns from 'dns';
import https from 'https';
import net from 'net';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';
import { getRoute } from '../registry/routes';
import { getYieldRoutes, topRatedMin, YieldRoute } from './yields';
import { signalsFor, Signals } from './alerts';
import { decryptSecret, encryptSecret } from '../admin/totp';
import { mintsOf, networkName, routeSlug, SITE } from '../api/v1-shape';
import { scoreMethodMeta } from '../api/v1-method';
import { envClients } from './api-keys';

/**
 * WEBHOOKS
 * A team with a key registers an HTTPS address and Hermes posts to it when something changes on a route it follows,
 * so it never has to poll. The signals are the alerts' own (services/alerts.ts), checked every 10 minutes, and each
 * goes at most once a day per webhook, route and event, like an alert:
 *   score.dropped    the Safety Score fell below the Top rated line since a day ago
 *   apy.dropped      the APY fell 20% or more, and at least half a point, in a day
 *   liquidity.low    5% or less of a lending reserve can be withdrawn right now
 *   depeg            a staking token sells 1% or more under its value in its pool
 *   deposits.outflow 15% or more of the route's deposits, in its token, left in a day
 *   terms.changed    a market parameter changed in the last day (limits, LTVs, fees, the rate curve, the price feed)
 *   backing.failed   Hermes's check of the chain found less than holders are owed, or the value fell
 *   watch.flagged    the minute watch saw the token's or share's value jump or fall, or deposits leave within 30
 *                    minutes (12 Dec 2026, after Hylo), or the Solana-wide watch saw a staking token the route holds
 *                    or lends against jump or fall (kind "exposure"), and whether it paused new deposits. Sent within
 *                    the minute.
 *   collateral.flagged collateral behind a lending route's loans trades 5% or more off its peg or under the
 *                    protocol's price, worth 0.5% or more of the route. Sent within the minute.
 * A webhook made to follow every event before 12 Dec follows the two new ones too.
 * Each POST is signed: Hermes-Signature "t=<unix seconds>,v1=<hex HMAC-SHA256 of `${t}.${body}` with the secret>".
 * The secret is shown once and kept encrypted (WEBHOOKS_SECRET, or ADMIN_SECRET). A failed send is tried again at
 * the next check while the signal holds, and 50 failures in a row turn the webhook off.
 * Safety: HTTPS only, no redirects, 10 seconds, and never to a private, loopback or link-local address, checked when
 * the connection resolves, so a name can't point Hermes at its own network.
 */

export const WEBHOOK_EVENTS = {
  'score.dropped': 'The Safety Score fell below the Top rated line since a day ago',
  'apy.dropped': 'The APY fell 20% or more, and at least half a point, in a day',
  'liquidity.low': '5% or less of a lending reserve can be withdrawn right now',
  depeg: 'A staking token sells 1% or more under its value in its pool',
  'deposits.outflow': "15% or more of the route's deposits, counted in its token, left in a day",
  'terms.changed': 'A market parameter changed in the last day: limits, LTVs, fees, the rate curve, the price feed',
  'backing.failed': "Hermes's check of the chain found less behind the token than holders are owed, or its value fell",
  'watch.flagged':
    "Hermes's minute watch saw the token's or share's value jump or fall more than it ever does between readings, or 10% or more of the deposits leave within 30 minutes, or its Solana-wide watch saw a staking token the route holds or lends against jump or fall (kind exposure). Says whether Hermes paused new deposits. Sent within the minute",
  'collateral.flagged':
    "Collateral behind a lending route's loans trades 5% or more off its peg or 5% or more under the protocol's price, worth 0.5% or more of the route. Sent within the minute",
} as const;

export type WebhookEvent = keyof typeof WEBHOOK_EVENTS;
export const EVENT_NAMES = Object.keys(WEBHOOK_EVENTS) as WebhookEvent[];

// Every event before 12 Dec: a webhook that asked for all of them (events left out) gets the ones added since
const FIRST_EVENTS: WebhookEvent[] = ['score.dropped', 'apy.dropped', 'liquidity.low', 'depeg', 'deposits.outflow', 'terms.changed', 'backing.failed'];
const follows = (events: WebhookEvent[], type: WebhookEvent) =>
  events.includes(type) || (!FIRST_EVENTS.includes(type) && FIRST_EVENTS.every((name) => events.includes(name)));

const MAX_PER_CLIENT = 5;
const CHECK_EVERY_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 10_000;
const DISABLE_AFTER = 50;
const MAX_SENDS_PER_CHECK = 50; // per webhook

export class WebhookError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
  }
}

function secretKey(): string | null {
  const key = process.env.WEBHOOKS_SECRET || process.env.ADMIN_SECRET || '';
  return key.length >= 32 ? key : null;
}

export function webhooksOn(): boolean {
  return !!pool && !!secretKey();
}

// ---------- Addresses Hermes never posts to ----------

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
  ['64:ff9b::', 96],
] as const)
  blocked.addSubnet(address, prefix, 'ipv6');

export function isPrivateAddress(address: string): boolean {
  const mapped = address.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return blocked.check(mapped[1], 'ipv4');
  const family = net.isIP(address);
  if (family === 0) return true;
  return blocked.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

// Resolve as usual, then refuse a private address, at the moment of connecting (no rebinding between check and use)
function safeLookup(hostname: string, options: dns.LookupOptions, callback: LookupCallback): void {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '');
    const list = (addresses as dns.LookupAddress[]).filter((a) => !isPrivateAddress(a.address));
    if (list.length === 0) return callback(Object.assign(new Error('That address points to a private network'), { code: 'EPRIVATE' }), '');
    if (options.all) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}

/** Check an address before it is stored: HTTPS, a public host, no password in it */
export async function checkWebhookUrl(raw: unknown): Promise<string> {
  if (typeof raw !== 'string' || raw.length > 500) throw new WebhookError('url must be an HTTPS address of 500 characters or fewer', 400, 'bad_url');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new WebhookError('url must be an HTTPS address', 400, 'bad_url');
  }
  if (url.protocol !== 'https:') throw new WebhookError('url must use HTTPS', 400, 'bad_url');
  if (url.username || url.password) throw new WebhookError('url must not carry a username or password', 400, 'bad_url');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) ? isPrivateAddress(host) : /(^|\.)(localhost|local|internal)$/i.test(host))
    throw new WebhookError('url must be a public address', 400, 'bad_url');
  if (!net.isIP(host)) {
    const addresses = await dns.promises.lookup(host, { all: true }).catch(() => []);
    if (addresses.length === 0) throw new WebhookError("url's host doesn't resolve", 400, 'bad_url');
    if (addresses.every((a) => isPrivateAddress(a.address))) throw new WebhookError('url must be a public address', 400, 'bad_url');
  }
  url.hash = '';
  return url.toString();
}

// ---------- Sending ----------

export function signature(secret: string, timestamp: number, body: string): string {
  return `t=${timestamp},v1=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

function post(url: string, body: string, headers: Record<string, string>): Promise<{ status: number | null; error: string | null }> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (status: number | null, error: string | null) => {
      if (!done) {
        done = true;
        resolve({ status, error });
      }
    };
    try {
      const request = https.request(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body).toString(), 'User-Agent': 'Hermes-Webhooks/1', ...headers },
          lookup: safeLookup as never,
          timeout: TIMEOUT_MS,
        },
        (response) => {
          response.resume(); // the answer's body is never read
          finish(response.statusCode ?? null, null);
        }
      );
      request.on('timeout', () => request.destroy(new Error(`No answer within ${TIMEOUT_MS / 1000} seconds`)));
      request.on('error', (error) => finish(null, error.message.slice(0, 200)));
      request.end(body);
    } catch (error) {
      finish(null, error instanceof Error ? error.message.slice(0, 200) : 'Send failed');
    }
  });
}

interface StoredWebhook {
  id: string;
  client: string;
  url: string;
  events: WebhookEvent[];
  routes: string[] | null;
  secret: string; // encrypted
  failures: number;
}

export interface WebhookPayload {
  id: string;
  type: WebhookEvent | 'ping';
  createdAt: string;
  network: string;
  route: Record<string, unknown> | null;
  data: Record<string, unknown>;
  scoreMethod: { version: string; settings: string };
}

function routeSummary(route: YieldRoute) {
  const { mint, receiptMint } = mintsOf(route);
  return {
    id: route.id,
    slug: routeSlug(route),
    name: route.name,
    protocol: route.protocol,
    token: route.token,
    mint,
    receiptMint,
    apy: route.apy,
    safety: route.safety ? { score: route.safety.score } : null,
    topRated: route.topRated,
    links: { page: `${SITE}/routes/${routeSlug(route)}`, api: `/v1/routes/${route.id}` },
  };
}

function eventsFrom(route: YieldRoute, signals: Signals): { type: WebhookEvent; data: Record<string, unknown> }[] {
  const events: { type: WebhookEvent; data: Record<string, unknown> }[] = [];
  if (signals.leftTopRated) events.push({ type: 'score.dropped', data: { before: signals.leftTopRated.before, now: route.safety?.score ?? null, topRatedMin: topRatedMin() } });
  if (signals.apyDrop) events.push({ type: 'apy.dropped', data: { before: signals.apyDrop.before, now: route.apy } });
  if (signals.exitTight) events.push({ type: 'liquidity.low', data: { withdrawable: route.withdrawable } });
  if (signals.depeg !== undefined) events.push({ type: 'depeg', data: { exitCost: signals.depeg } });
  if (signals.outflow) events.push({ type: 'deposits.outflow', data: { before: signals.outflow.before, now: signals.outflow.now, token: route.token } });
  if (signals.termsChanges?.length)
    events.push({ type: 'terms.changed', data: { changes: signals.termsChanges.map((c) => ({ at: c.at, label: c.label, before: c.before, after: c.after })) } });
  if (signals.backing) events.push({ type: 'backing.failed', data: { status: route.market?.backing?.status ?? null, detail: signals.backing } });
  // signals.liquidityDrain is CoinGecko's data, which its terms keep on Hermes's own pages and apps: never a webhook
  for (const event of signals.watch ?? []) {
    const data = {
      kind: event.kind,
      title: event.title,
      detail: event.detail,
      measured: event.measured,
      normal: event.normal,
      threshold: event.threshold,
      depositsPaused: event.hold,
      since: new Date(event.firstAt).toISOString(),
    };
    events.push({ type: event.kind === 'collateral' ? 'collateral.flagged' : 'watch.flagged', data });
  }
  return events;
}

async function deliver(hook: StoredWebhook, payload: WebhookPayload): Promise<{ ok: boolean; status: number | null; error: string | null }> {
  const key = secretKey();
  if (!key) return { ok: false, status: null, error: 'Webhooks are off' };
  const body = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000);
  let secret: string | null = null;
  try {
    secret = decryptSecret(hook.secret, key);
  } catch {
    // The encryption key changed since this webhook was made: it can't be signed, so it counts as a failure
  }
  const { status, error } = secret
    ? await post(hook.url, body, {
        'Hermes-Signature': signature(secret, timestamp, body),
        'Hermes-Event-Id': payload.id,
        'Hermes-Event-Type': payload.type,
      })
    : { status: null, error: "Hermes can't read this webhook's secret any more. Delete it and make a new one" };
  const ok = status !== null && status >= 200 && status < 300;
  const failures = ok ? 0 : hook.failures + 1;
  hook.failures = failures;
  const off = failures >= DISABLE_AFTER;
  await pool!
    .query(
      `update api_webhooks set failures = $2::int, last_attempt_at = now(), last_status = $3::int, last_error = $4::text,
         disabled_at = case when $5::boolean then now() else disabled_at end,
         disabled_reason = case when $5::boolean then 'Turned off after 50 failed sends in a row' else disabled_reason end
       where id = $1`,
      [hook.id, failures, status, ok ? null : (error ?? `Answered ${status}`), off]
    )
    .catch((e) => logger.warn(`Webhook ${hook.id} state not saved: ${e instanceof Error ? e.message : e}`));
  await pool!
    .query(
      `insert into api_webhook_daily (day, webhook_id, sent, failed) values (current_date, $1, $2::int, $3::int)
       on conflict (day, webhook_id) do update set sent = api_webhook_daily.sent + excluded.sent, failed = api_webhook_daily.failed + excluded.failed`,
      [hook.id, ok ? 1 : 0, ok ? 0 : 1]
    )
    .catch((e) => logger.warn(`Webhook ${hook.id} count not saved: ${e instanceof Error ? e.message : e}`));
  return { ok, status, error: ok ? null : (error ?? `Answered ${status}`) };
}

const newEventId = () => `evt_${randomBytes(9).toString('base64url')}`;

let lastCheckAt = 0;
let checking = false;
let again = false;

/** The minute watch found something: check now, or again as soon as the running check ends */
export async function checkWebhooksNow(): Promise<void> {
  if (checking) {
    again = true;
    return;
  }
  lastCheckAt = 0;
  await checkWebhooks();
}

/** Every 10 minutes: send each webhook what changed on the routes it follows */
export async function checkWebhooks(): Promise<void> {
  if (!webhooksOn() || checking || Date.now() - lastCheckAt < CHECK_EVERY_MS || !(await dbReady())) return;
  checking = true;
  lastCheckAt = Date.now();
  try {
    // Only webhooks whose key still works: an admin key not revoked, or a PUBLIC_API_KEYS name still set
    const env = new Set(envClients().map((c) => c.id));
    const hooks: StoredWebhook[] = (
      await pool!.query(
        `select id, client, url, events, routes, secret, failures from api_webhooks
         where disabled_at is null and (client like 'env:%' or client in (select id from api_keys where revoked_at is null))`
      )
    ).rows.filter((hook: StoredWebhook) => !hook.client.startsWith('env:') || env.has(hook.client));
    if (hooks.length === 0) return;
    // A route whose rate looks broken stays in: a value jump like Hylo's sends the APY far past the outlier line
    const routes = await getYieldRoutes(undefined, undefined, { includeSuspect: true });
    const followed = new Set(hooks.some((h) => !h.routes) ? routes.map((r) => r.id) : hooks.flatMap((h) => h.routes ?? []));
    const found = new Map<string, { route: YieldRoute; events: ReturnType<typeof eventsFrom> }>();
    for (const route of routes) {
      if (!followed.has(route.id)) continue;
      const events = eventsFrom(route, await signalsFor(route, routes));
      if (events.length) found.set(route.id, { route, events });
    }
    let sent = 0;
    for (const hook of hooks) {
      let sends = 0;
      for (const [routeId, { route, events }] of found) {
        if (hook.routes && !hook.routes.includes(routeId)) continue;
        for (const event of events) {
          if (!follows(hook.events, event.type) || sends >= MAX_SENDS_PER_CHECK) continue;
          const recent = await pool!.query(
            `select 1 from api_webhook_log where webhook_id = $1 and route_id = $2 and kind = $3 and sent_at > now() - interval '1 day' limit 1`,
            [hook.id, routeId, event.type]
          );
          if (recent.rowCount) continue;
          sends += 1;
          const result = await deliver(hook, {
            id: newEventId(),
            type: event.type,
            createdAt: new Date().toISOString(),
            network: networkName(),
            route: routeSummary(route),
            data: event.data,
            scoreMethod: scoreMethodMeta(),
          });
          if (result.ok) {
            sent += 1;
            await pool!.query(`insert into api_webhook_log (webhook_id, route_id, kind) values ($1, $2, $3)`, [hook.id, routeId, event.type]);
          }
          if (hook.failures >= DISABLE_AFTER) break;
        }
        if (hook.failures >= DISABLE_AFTER) break;
      }
    }
    await pool!.query(`delete from api_webhook_log where sent_at < now() - interval '30 days'`);
    if (sent > 0) logger.info(`Sent ${sent} webhook event${sent === 1 ? '' : 's'}`);
  } catch (error) {
    logger.warn(`Webhook check failed: ${error instanceof Error ? error.message : error}`);
  } finally {
    checking = false;
    if (again) {
      again = false;
      void checkWebhooksNow();
    }
  }
}

// ---------- A key's own webhooks ----------

export interface PublicWebhook {
  id: string;
  url: string;
  events: WebhookEvent[];
  routes: string[] | null;
  createdAt: string;
  active: boolean;
  disabledReason: string | null;
  lastAttemptAt: string | null;
  lastStatus: number | null;
  failures: number;
}

const iso = (value: unknown) => (value ? new Date(value as string).toISOString() : null);

function publicWebhook(row: Record<string, any>): PublicWebhook {
  return {
    id: row.id,
    url: row.url,
    events: row.events,
    routes: row.routes,
    createdAt: iso(row.created_at)!,
    active: !row.disabled_at,
    disabledReason: row.disabled_reason ?? null,
    lastAttemptAt: iso(row.last_attempt_at),
    lastStatus: row.last_status ?? null,
    failures: row.failures,
  };
}

async function ready(): Promise<void> {
  if (!webhooksOn() || !(await dbReady())) throw new WebhookError('Webhooks are off on this server right now.', 503, 'unavailable');
}

/** Route ids from ids, slugs or the mint of a route's token. Unknown ones are refused. */
export async function routeIds(raw: unknown): Promise<string[] | null> {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50 || raw.some((r) => typeof r !== 'string'))
    throw new WebhookError('routes must be a list of route ids, slugs or mints, or left out for every route', 400, 'bad_routes');
  const live = await getYieldRoutes();
  const ids = (raw as string[]).map((given) => {
    const match = live.find((r) => r.id === given || routeSlug(r) === given || mintsOf(r).receiptMint === given);
    const id = match?.id ?? (getRoute(given) ? given : null);
    if (!id) throw new WebhookError(`Unknown route: ${given.slice(0, 60)}`, 400, 'bad_routes');
    return id;
  });
  return [...new Set(ids)];
}

export function eventList(raw: unknown): WebhookEvent[] {
  if (raw === undefined || raw === null) return EVENT_NAMES;
  if (!Array.isArray(raw) || raw.length === 0 || raw.some((e) => !EVENT_NAMES.includes(e as WebhookEvent)))
    throw new WebhookError(`events must be a list of: ${EVENT_NAMES.join(', ')}`, 400, 'bad_events');
  return [...new Set(raw as WebhookEvent[])];
}

export async function createWebhook(client: string, input: { url: unknown; events: unknown; routes: unknown }): Promise<PublicWebhook & { secret: string }> {
  await ready();
  const url = await checkWebhookUrl(input.url);
  const events = eventList(input.events);
  const routes = await routeIds(input.routes);
  const count = (await pool!.query(`select count(*)::int as n from api_webhooks where client = $1 and disabled_at is null`, [client])).rows[0].n;
  if (count >= MAX_PER_CLIENT) throw new WebhookError(`A key can have ${MAX_PER_CLIENT} webhooks. Delete one first.`, 409, 'too_many');
  const id = `wh_${randomBytes(8).toString('hex')}`;
  const secret = `whsec_${randomBytes(24).toString('base64url')}`;
  const row = (
    await pool!.query(
      `insert into api_webhooks (id, client, url, events, routes, secret) values ($1, $2, $3, $4, $5, $6) returning *`,
      [id, client, url, events, routes, encryptSecret(secret, secretKey()!)]
    )
  ).rows[0];
  return { ...publicWebhook(row), secret };
}

export async function listWebhooks(client: string): Promise<PublicWebhook[]> {
  await ready();
  const rows = (await pool!.query(`select * from api_webhooks where client = $1 order by created_at desc`, [client])).rows;
  return rows.map(publicWebhook);
}

export async function deleteWebhook(client: string | null, id: string): Promise<boolean> {
  await ready();
  const result = client
    ? await pool!.query(`delete from api_webhooks where id = $1 and client = $2`, [id, client])
    : await pool!.query(`delete from api_webhooks where id = $1`, [id]);
  await pool!.query(`delete from api_webhook_log where webhook_id = $1`, [id]);
  return (result.rowCount ?? 0) > 0;
}

/** Send a ping now. A webhook turned off by failures comes back on when the ping lands. */
export async function testWebhook(client: string, id: string): Promise<{ delivered: boolean; status: number | null; error: string | null }> {
  await ready();
  const row = (await pool!.query(`select * from api_webhooks where id = $1 and client = $2`, [id, client])).rows[0];
  if (!row) throw new WebhookError('No such webhook for this key.', 404, 'not_found');
  if (row.disabled_reason === 'Key revoked') throw new WebhookError('This key was revoked.', 403, 'revoked');
  const result = await deliver(row as StoredWebhook, {
    id: newEventId(),
    type: 'ping',
    createdAt: new Date().toISOString(),
    network: networkName(),
    route: null,
    data: { message: 'Hermes can reach this webhook.' },
    scoreMethod: scoreMethodMeta(),
  });
  if (result.ok && row.disabled_at) await pool!.query(`update api_webhooks set disabled_at = null, disabled_reason = null, failures = 0 where id = $1`, [id]);
  return { delivered: result.ok, status: result.status, error: result.error };
}

export interface AdminWebhook extends PublicWebhook {
  client: string;
  sent30: number;
  failed30: number;
}

/** Every webhook with its deliveries over 30 days, for the admin */
export async function adminWebhooks(): Promise<AdminWebhook[]> {
  if (!(await dbReady())) return [];
  const rows = (
    await pool!.query(
      `select w.*, coalesce(sum(d.sent), 0)::int as sent30, coalesce(sum(d.failed), 0)::int as failed30
       from api_webhooks w left join api_webhook_daily d on d.webhook_id = w.id and d.day > current_date - 30
       group by w.id order by w.created_at desc`
    )
  ).rows;
  // The host and path only, with long segments masked: a partner's address can carry its own token
  const masked = (raw: string) => {
    try {
      const url = new URL(raw);
      return `${url.host}${url.pathname.replace(/[^/]{21,}/g, '…')}`;
    } catch {
      return 'unreadable';
    }
  };
  return rows.map((row) => ({ ...publicWebhook(row), url: masked(row.url), client: row.client, sent30: row.sent30, failed30: row.failed30 }));
}
