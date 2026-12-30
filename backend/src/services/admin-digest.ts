import { logger } from '../utils/logger';
import { getRoute } from '../registry/routes';
import { solanaNetwork } from '../config/runtime';
import { dbReady, pool } from './db';
import { sendAdminNote, emailAlertsOn } from './email';
import { sendTelegramText } from './telegram-alerts';
import { adminAlertChats, adminAlertEmails } from './admin-alerts';
import { openWatchEvents } from './watch';

/**
 * The admin's daily digest and spike alerts (29 Dec 2026, owner's ask: make tracking user activity simpler). To the
 * same people as the watch's admin alerts (services/admin-alerts.ts): owners and operators in ADMIN_EMAILS, each
 * address in ADMIN_ALERT_EMAILS and each chat in ADMIN_TELEGRAM_CHAT_IDS.
 * - The digest: once a day after 07:00 UTC, what happened the day before: new and active wallets, what landed, what
 *   stopped and why, where visits came from, and the watch's open holds.
 * - Spikes: checked every 10 minutes over the last hour: five or more declines, or a route with five or more
 *   transactions that stopped, at least half of what it built. Each kind once in 6 hours (per route for routes).
 * Internal and test wallets stay out of every count. Counts only: no wallet address is ever in a message.
 */

const ADMIN_URL = (process.env.ADMIN_ORIGINS || 'https://admin.hermesagg.xyz').split(',')[0].trim().replace(/\/$/, '');
const DIGEST_KEY = 'admin_digest_day';
const SPIKE_KEY = 'admin_spikes_sent';
const DIGEST_HOUR_UTC = 7;
const SPIKE_EVERY_MS = 10 * 60_000;
const SPIKE_QUIET_MS = 6 * 60 * 60_000;
const SPIKE_MIN = 5;
const OK = `('confirmed', 'finalized')`;
const DEPOSITS = `('deposit', 'split')`;
const STOPPED = `('abandoned', 'expired', 'failed')`;
const USERS = `(t.wallet_id is null or exists (select 1 from wallets w where w.id = t.wallet_id and w.class = 'user'))`;

const num = (v: unknown) => (v == null ? 0 : Number(v));
const usd = (v: number) => `$${v.toLocaleString('en-US', { maximumFractionDigits: v >= 100 ? 0 : 2, minimumFractionDigits: v >= 100 ? 0 : 2 })}`;
const routeName = (id: string) => getRoute(id)?.name ?? id;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const REASON: Record<string, string> = {
  declined: 'declined in the wallet',
  'sign-failed': 'the wallet failed to sign',
  'wallet-failed': "the wallet's send failed",
  failed: "the wallet's send failed",
  'send-failed': "Hermes's send failed",
  refused: "the network's test run refused it",
  'not-landed': 'sent, never landed',
  'no-answer': 'the wallet never answered',
  'never-signed': 'never signed, no reason reported',
  'failed-on-chain': 'failed on chain',
};
const REASON_SQL = `coalesce(t.stop_result, case t.status when 'abandoned' then 'never-signed' when 'expired' then 'not-landed' when 'failed' then 'failed-on-chain' end)`;

async function setting(key: string): Promise<string | null> {
  const row = (await pool!.query(`select value from app_settings where key = $1`, [key]).catch(() => ({ rows: [] as { value: string }[] }))).rows[0];
  return row?.value ?? null;
}
async function save(key: string, value: string): Promise<void> {
  await pool!
    .query(`insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [key, value])
    .catch(() => undefined);
}

async function deliver(note: { eyebrow: string; subject: string; lines: string[]; link: string; button: string; footer: string }): Promise<boolean> {
  const emails = emailAlertsOn() ? adminAlertEmails() : [];
  const chats = adminAlertChats();
  if (!emails.length && !chats.length) return false;
  const results = await Promise.all([
    ...emails.map((a) => sendAdminNote(a, note)),
    ...chats.map((c) => sendTelegramText(c, [note.subject, '', ...note.lines, '', note.link].join('\n'))),
  ]);
  logger.info(`Admin note "${note.subject}": ${results.filter(Boolean).length} of ${results.length} sent`);
  return results.some(Boolean);
}

// ---------- The digest ----------

export async function digestFor(day: string) {
  const from = `${day}T00:00:00Z`;
  const to = new Date(Date.parse(from) + 86_400_000).toISOString();
  const net = solanaNetwork();
  const [wallets, flows, reasons, routes, sources] = await Promise.all([
    pool!.query(
      `select count(*) filter (where first_seen_at >= $1 and first_seen_at < $2) as new,
              count(*) filter (where last_active_at >= $1) as active_since
       from wallets where network = $3 and class = 'user'`,
      [from, to, net]
    ),
    pool!.query(
      `select count(*) filter (where t.kind in ${DEPOSITS} and t.status in ${OK}) as deposits,
              coalesce(sum(coalesce(t.verified_usd, t.usd_value, 0)) filter (where t.kind in ${DEPOSITS} and t.status in ${OK}), 0) as deposit_usd,
              count(*) filter (where t.kind = 'withdraw' and t.status in ${OK}) as withdrawals,
              coalesce(sum(coalesce(t.verified_usd, t.usd_value, 0)) filter (where t.kind = 'withdraw' and t.status in ${OK}), 0) as withdrawal_usd,
              count(*) filter (where t.kind = 'move' and t.status in ${OK}) as reroutes,
              count(*) as built, count(*) filter (where t.status in ${STOPPED}) as stopped,
              count(distinct t.wallet_id) as wallets
       from transactions t where t.created_at >= $1 and t.created_at < $2 and t.network = $3 and ${USERS}`,
      [from, to, net]
    ),
    pool!.query(
      `select ${REASON_SQL} as reason, count(*) as n from transactions t
       where t.created_at >= $1 and t.created_at < $2 and t.network = $3 and t.status in ${STOPPED} and ${USERS}
       group by 1 order by 2 desc limit 3`,
      [from, to, net]
    ),
    pool!.query(
      `select t.route_id, count(*) filter (where t.status in ${STOPPED}) as stopped, count(*) as built from transactions t
       where t.created_at >= $1 and t.created_at < $2 and t.network = $3 and ${USERS}
       group by 1 having count(*) filter (where t.status in ${STOPPED}) > 0 order by 2 desc limit 3`,
      [from, to, net]
    ),
    pool!.query(
      `select coalesce(nullif(e.properties->>'utmSource', ''), nullif(e.properties->>'ref', ''), nullif(e.properties->>'referrer', ''), 'Direct') as source,
              count(*) as n
       from activity_events e where e.event_name = 'visit_started' and e.received_at >= $1 and e.received_at < $2
       group by 1 order by 2 desc limit 3`,
      [from, to]
    ),
  ]);
  const f = flows.rows[0] ?? {};
  const holds = openWatchEvents().filter((e) => e.hold && !e.routeId.startsWith('sol:') && !e.routeId.startsWith('prog:'));
  const lines = [
    `New wallets: ${num(wallets.rows[0]?.new)}. Wallets that built a transaction: ${num(f.wallets)}.`,
    `Landed: ${count(num(f.deposits), 'deposit', 'deposits')} (${usd(num(f.deposit_usd))}), ${count(num(f.withdrawals), 'withdrawal', 'withdrawals')} (${usd(num(f.withdrawal_usd))}), ${count(num(f.reroutes), 'Reroute', 'Reroutes')}.`,
    num(f.stopped)
      ? `Stopped: ${num(f.stopped)} of ${num(f.built)} built. Why: ${reasons.rows.map((r) => `${REASON[r.reason] ?? r.reason} (${num(r.n)})`).join(', ')}.`
      : `Stopped: none of ${num(f.built)} built.`,
    ...(routes.rows.length ? [`Routes with stops: ${routes.rows.map((r) => `${routeName(r.route_id)} ${num(r.stopped)} of ${num(r.built)}`).join(', ')}.`] : []),
    sources.rows.length ? `Visits came from: ${sources.rows.map((r) => `${r.source} (${num(r.n)})`).join(', ')}.` : 'No visit recorded (visits count only after Accept All).',
    holds.length ? `Deposits paused now on: ${[...new Set(holds.map((h) => routeName(h.routeId)))].join(', ')}.` : 'No route is paused.',
  ];
  return { subject: `Hermes, ${day}`, lines };
}

let digestBusy = false;
async function maybeDigest(): Promise<void> {
  const now = new Date();
  if (now.getUTCHours() < DIGEST_HOUR_UTC || digestBusy) return;
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - 86_400_000).toISOString().slice(0, 10);
  if ((await setting(DIGEST_KEY)) === day) return;
  digestBusy = true;
  try {
    // Marked first, so a slow send never goes out twice
    await save(DIGEST_KEY, day);
    const { subject, lines } = await digestFor(day);
    await deliver({
      eyebrow: 'Hermes daily',
      subject,
      lines,
      link: `${ADMIN_URL}/journeys?range=1`,
      button: 'Open Journeys',
      footer: 'The daily digest for Hermes admins. Set who gets it with ADMIN_ALERT_EMAILS and ADMIN_TELEGRAM_CHAT_IDS on Render.',
    });
  } catch (error) {
    logger.warn(`Daily digest not sent: ${error instanceof Error ? error.message : error}`);
  } finally {
    digestBusy = false;
  }
}

// ---------- Spikes ----------

export interface Spike {
  key: string;
  subject: string;
  lines: string[];
}

export async function spikesNow(): Promise<Spike[]> {
  const net = solanaNetwork();
  const [declines, routes] = await Promise.all([
    pool!.query(
      `select count(*) as n, count(distinct t.wallet_id) as wallets, mode() within group (order by t.stop_wallet) as app
       from transactions t where t.stopped_at > now() - interval '1 hour' and t.stop_result = 'declined' and t.network = $1 and ${USERS}`,
      [net]
    ),
    pool!.query(
      `select t.route_id, count(*) as built, count(*) filter (where t.status in ${STOPPED} or t.stop_result is not null) as stopped,
              mode() within group (order by ${REASON_SQL}) as reason
       from transactions t where t.created_at > now() - interval '1 hour' and t.network = $1 and ${USERS}
       group by 1`,
      [net]
    ),
  ]);
  const spikes: Spike[] = [];
  const d = declines.rows[0] ?? {};
  if (num(d.n) >= SPIKE_MIN) {
    spikes.push({
      key: 'declines',
      subject: `${num(d.n)} declines in the last hour`,
      lines: [
        `${num(d.n)} transactions were declined in the wallet in the last hour, by ${num(d.wallets)} wallets${d.app ? `, most in ${d.app}` : ''}.`,
        'A wallet warning or a confusing review can cause this. Journeys shows each one.',
      ],
    });
  }
  for (const r of routes.rows) {
    if (num(r.stopped) >= SPIKE_MIN && num(r.stopped) * 2 >= num(r.built)) {
      spikes.push({
        key: `route:${r.route_id}`,
        subject: `${routeName(r.route_id)}: ${num(r.stopped)} of ${num(r.built)} stopped in the last hour`,
        lines: [
          `${num(r.stopped)} of the ${num(r.built)} transactions Hermes built for ${routeName(r.route_id)} in the last hour didn't land.`,
          `Most often: ${REASON[r.reason] ?? r.reason ?? 'no reason reported'}.`,
        ],
      });
    }
  }
  return spikes;
}

let lastSpikeCheck = 0;
async function maybeSpikes(): Promise<void> {
  if (Date.now() - lastSpikeCheck < SPIKE_EVERY_MS) return;
  lastSpikeCheck = Date.now();
  try {
    const spikes = await spikesNow();
    if (!spikes.length) return;
    let sent: Record<string, number> = {};
    try {
      sent = JSON.parse((await setting(SPIKE_KEY)) ?? '{}');
    } catch {
      sent = {};
    }
    for (const spike of spikes) {
      if (Date.now() - (sent[spike.key] ?? 0) < SPIKE_QUIET_MS) continue;
      sent[spike.key] = Date.now();
      await save(SPIKE_KEY, JSON.stringify(sent));
      await deliver({
        eyebrow: 'Hermes spike',
        subject: spike.subject,
        lines: spike.lines,
        link: `${ADMIN_URL}/journeys?range=1`,
        button: 'Open Journeys',
        footer: 'Sent to Hermes admins when failures spike. Set who gets these with ADMIN_ALERT_EMAILS and ADMIN_TELEGRAM_CHAT_IDS on Render.',
      });
    }
  } catch (error) {
    logger.warn(`Spike check failed: ${error instanceof Error ? error.message : error}`);
  }
}

/** Every minute: the digest once a day, spikes every 10 minutes. Needs DATABASE_URL. */
export async function runAdminDigest(): Promise<void> {
  if (!pool || !(await dbReady())) return;
  await maybeDigest();
  await maybeSpikes();
}
