import { dbReady, pool } from '../services/db';
import { alertCheckState, alertsPublicKey, Channel, noticesFor, Notice, recordDelivery, sendPush, signalsFor, unsubscribe } from '../services/alerts';
import { emailAlertsOn, sendAlertEmail } from '../services/email';
import { sendTelegramAlert, telegramAlertsOn, unlinkTelegramChat } from '../services/telegram-alerts';
import { getYieldRoutes } from '../services/yields';

/**
 * Alerts for the admin: how many devices, addresses and chats follow alerts, how many follow each route, what was
 * sent and what failed, what is firing now, a test send and a broadcast. Counts only: the admin never lists an
 * address or a chat, and Hermes never had a wallet to link them to.
 */

export async function alertStats() {
  const on = { push: !!(await alertsPublicKey()), email: emailAlertsOn(), telegram: telegramAlertsOn() };
  const empty = {
    on,
    subscribers: { push: 0, emailConfirmed: 0, emailWaiting: 0, telegramLinked: 0, telegramWaiting: 0 },
    routes: [],
    sent: [],
    deliveries: [],
    firing: [],
    check: alertCheckState(),
  };
  if (!pool || !(await dbReady())) return empty;

  const [push, email, telegram, routes, sent, deliveries] = await Promise.all([
    pool.query(`select count(*) filter (where cardinality(routes) + cardinality(held) > 0) as n from push_subscriptions`),
    pool.query(`select count(*) filter (where confirmed) as confirmed, count(*) filter (where not confirmed) as waiting from email_alerts`),
    pool.query(`select count(*) filter (where chat_id is not null) as linked, count(*) filter (where chat_id is null) as waiting from telegram_alerts`),
    pool.query(`
      select id, sum(watching)::int as watching, sum(holding)::int as holding from (
        select unnest(routes) as id, 1 as watching, 0 as holding from push_subscriptions
        union all select unnest(held), 0, 1 from push_subscriptions
        union all select unnest(routes), 1, 0 from email_alerts where confirmed
        union all select unnest(held), 0, 1 from email_alerts where confirmed
        union all select unnest(routes), 1, 0 from telegram_alerts where chat_id is not null
        union all select unnest(held), 0, 1 from telegram_alerts where chat_id is not null
      ) t group by id order by sum(watching) + sum(holding) desc`),
    pool.query(`
      select date_trunc('day', sent_at)::date as day, kind,
        case when endpoint like 'mail:%' then 'email' when endpoint like 'tg:%' then 'telegram' else 'push' end as channel,
        count(*)::int as n
      from alert_log where sent_at > now() - interval '30 days' group by 1, 2, 3 order by 1`),
    pool.query(`select day, channel, kind, sent, failed, gone from alert_deliveries where day > current_date - 30 order by day`),
  ]);

  return {
    on,
    subscribers: {
      push: Number(push.rows[0].n),
      emailConfirmed: Number(email.rows[0].confirmed),
      emailWaiting: Number(email.rows[0].waiting),
      telegramLinked: Number(telegram.rows[0].linked),
      telegramWaiting: Number(telegram.rows[0].waiting),
    },
    routes: routes.rows.map((row) => ({ routeId: row.id, watching: row.watching, holding: row.holding })),
    sent: sent.rows.map((row) => ({ day: row.day, kind: row.kind, channel: row.channel, count: row.n })),
    deliveries: deliveries.rows.map((row) => ({ day: row.day, channel: row.channel, kind: row.kind, sent: row.sent, failed: row.failed, gone: row.gone })),
    firing: await firingNow(routes.rows.map((row) => row.id)),
    check: alertCheckState(),
  };
}

// The signals firing right now on the routes people follow: what the next check sends to anyone who hasn't heard today
async function firingNow(ids: string[]) {
  if (ids.length === 0) return [];
  const all = await getYieldRoutes(undefined, true, { includeDelisted: true });
  const out: { routeId: string; name: string; kinds: string[] }[] = [];
  for (const id of ids) {
    const route = all.find((r) => r.id === id);
    if (!route) continue;
    const kinds = [...noticesFor(route, await signalsFor(route, all), false).keys()];
    if (kinds.length > 0) out.push({ routeId: id, name: route.name, kinds });
  }
  return out;
}

export async function testSend(channel: 'email' | 'telegram', to: string): Promise<'sent' | 'failed' | 'off'> {
  const notice: Notice = {
    title: 'Test alert from Hermes',
    body: 'An admin sent this to check that alerts reach you. Nothing changed on your routes.',
    url: `${process.env.SITE_URL || 'https://www.hermesagg.xyz'}/app`,
  };
  if (channel === 'email') {
    if (!emailAlertsOn()) return 'off';
    const ok = await sendAlertEmail(to, 'test', [notice]);
    await recordDelivery('email', 'test', ok ? 'sent' : 'failed');
    return ok ? 'sent' : 'failed';
  }
  if (!telegramAlertsOn()) return 'off';
  const chatId = Number(to);
  if (!Number.isSafeInteger(chatId)) return 'failed';
  const outcome = await sendTelegramAlert(chatId, [notice]);
  await recordDelivery('telegram', 'test', outcome);
  return outcome === 'sent' ? 'sent' : 'failed';
}

export interface BroadcastResult {
  push: { sent: number; failed: number };
  email: { sent: number; failed: number };
  telegram: { sent: number; failed: number };
}

/**
 * Send one notice to everyone following a route (watching or holding it), or to everyone following alerts. Each
 * device, address and chat gets it once.
 */
export async function broadcast(routeId: string | null, notice: Notice, channels: Channel[]): Promise<BroadcastResult> {
  const result: BroadcastResult = { push: { sent: 0, failed: 0 }, email: { sent: 0, failed: 0 }, telegram: { sent: 0, failed: 0 } };
  if (!pool || !(await dbReady())) return result;
  const match = routeId ? `and ($1 = any(routes) or $1 = any(held))` : `and cardinality(routes) + cardinality(held) > 0`;
  const params = routeId ? [routeId] : [];

  if (channels.includes('push') && (await alertsPublicKey())) {
    const rows = (await pool.query(`select endpoint, p256dh, auth from push_subscriptions where true ${match}`, params)).rows;
    for (const row of rows) {
      const outcome = await sendPush({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, notice);
      if (outcome === 'gone') await unsubscribe(row.endpoint);
      result.push[outcome === 'sent' ? 'sent' : 'failed'] += 1;
      await recordDelivery('push', 'broadcast', outcome);
    }
  }
  if (channels.includes('email') && emailAlertsOn()) {
    const rows = (await pool.query(`select distinct on (email) token, email from email_alerts where confirmed ${match}`, params)).rows;
    for (const row of rows) {
      const ok = await sendAlertEmail(row.email, row.token, [notice]);
      result.email[ok ? 'sent' : 'failed'] += 1;
      await recordDelivery('email', 'broadcast', ok ? 'sent' : 'failed');
    }
  }
  if (channels.includes('telegram') && telegramAlertsOn()) {
    const rows = (await pool.query(`select chat_id from telegram_alerts where chat_id is not null ${match}`, params)).rows;
    for (const row of rows) {
      const outcome = await sendTelegramAlert(Number(row.chat_id), [notice]);
      if (outcome === 'gone') await unlinkTelegramChat(Number(row.chat_id));
      result.telegram[outcome === 'sent' ? 'sent' : 'failed'] += 1;
      await recordDelivery('telegram', 'broadcast', outcome);
    }
  }
  return result;
}

// How many a broadcast would reach, before the owner sends it
export async function broadcastReach(routeId: string | null): Promise<{ push: number; email: number; telegram: number }> {
  if (!pool || !(await dbReady())) return { push: 0, email: 0, telegram: 0 };
  const match = routeId ? `and ($1 = any(routes) or $1 = any(held))` : `and cardinality(routes) + cardinality(held) > 0`;
  const params = routeId ? [routeId] : [];
  const [push, email, telegram] = await Promise.all([
    pool.query(`select count(*)::int as n from push_subscriptions where true ${match}`, params),
    pool.query(`select count(distinct email)::int as n from email_alerts where confirmed ${match}`, params),
    pool.query(`select count(*)::int as n from telegram_alerts where chat_id is not null ${match}`, params),
  ]);
  return { push: push.rows[0].n, email: email.rows[0].n, telegram: telegram.rows[0].n };
}
