import { logger } from '../utils/logger';
import { adminEmails, normalEmail } from '../admin/auth';
import { getRoute } from '../registry/routes';
import { sendAdminWatchEmail } from './email';
import { sendTelegramText } from './telegram-alerts';
import { openWatchEvents, SOLANA_PREFIX, WatchEvent } from './watch';
import { dbReady, pool } from './db';

/**
 * Admin alerts (owner's ask, 21 Dec 2026, after a Nysa RWA Prime hold sat unseen for ten hours): every sign the watch
 * raises on a route Hermes offers, or on a program they run on, goes to Hermes's own team at once, by email first and
 * on Telegram too. Who gets them:
 * - email: every owner and operator in ADMIN_EMAILS, and each address in ADMIN_ALERT_EMAILS (comma separated)
 * - Telegram: each chat id in ADMIN_TELEGRAM_CHAT_IDS (send /chatid to Tala in a private chat to read yours)
 * Tokens Hermes doesn't route to ("sol:") stay on the admin's Intelligence page: the routes exposed to them raise
 * their own sign, which comes here.
 */

const ADMIN_URL = (process.env.ADMIN_ORIGINS || 'https://admin.hermesagg.xyz').split(',')[0].trim().replace(/\/$/, '');

export function adminAlertEmails(): string[] {
  const team = [...adminEmails()].filter(([, role]) => role === 'owner' || role === 'operator').map(([address]) => address);
  const extra = (process.env.ADMIN_ALERT_EMAILS || '')
    .split(',')
    .map((a) => normalEmail(a.replace(/["']/g, '')))
    .filter((a) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a));
  return [...new Set([...team, ...extra])];
}

export function adminAlertChats(): number[] {
  return (process.env.ADMIN_TELEGRAM_CHAT_IDS || '')
    .split(',')
    .map((v) => Number(v.replace(/["'\s]/g, '')))
    .filter((n) => Number.isInteger(n) && n !== 0);
}

export function adminAlertMessage(event: WatchEvent): { subject: string; lines: string[]; link: string } {
  const route = getRoute(event.routeId);
  const name = route?.name ?? event.routeId.replace(/^prog:/, 'Program ');
  const link = `${ADMIN_URL}/intelligence`;
  const subject = event.hold ? `Deposits paused: ${name}` : `Watch alert: ${name}`;
  const lines = [
    event.title,
    event.detail,
    event.hold
      ? `New deposits into ${name} are paused for a day after the last sign. Withdrawals stay open. Lift the hold on the Intelligence page if it is a false alarm.`
      : 'Deposits stay open. Followers of the route got an alert.',
    `Seen ${new Date(event.firstAt).toISOString().replace('T', ' ').slice(0, 16)} UTC.`,
  ];
  return { subject, lines, link };
}

// The events already sent, by watch_events id, so a restart never sends one twice (app_settings, the last 500)
const SENT_KEY = 'admin_alerts_sent';
let sent: number[] | null = null;

async function sentIds(): Promise<number[]> {
  if (sent) return sent;
  sent = [];
  if (pool && (await dbReady())) {
    const { rows } = await pool.query(`select value from app_settings where key = $1`, [SENT_KEY]).catch(() => ({ rows: [] as { value: string }[] }));
    try {
      if (rows[0]) sent = (JSON.parse(rows[0].value) as unknown[]).filter((v): v is number => typeof v === 'number');
    } catch {
      sent = [];
    }
  }
  return sent;
}

async function markSent(id: number): Promise<void> {
  const ids = await sentIds();
  if (ids.includes(id)) return;
  ids.push(id);
  while (ids.length > 500) ids.shift();
  await pool
    ?.query(`insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [SENT_KEY, JSON.stringify(ids)])
    .catch(() => undefined);
}

/** Holds open now that no admin alert went out for (one raised before these alerts existed, or while sends failed) */
export async function sendOpenHolds(): Promise<void> {
  const ids = await sentIds();
  for (const event of openWatchEvents()) {
    if (event.hold && event.id !== null && !ids.includes(event.id)) await sendAdminAlert(event);
  }
}

export async function sendAdminAlert(event: WatchEvent): Promise<void> {
  if (event.routeId.startsWith(SOLANA_PREFIX)) return;
  if (event.id !== null && (await sentIds()).includes(event.id)) return;
  const { subject, lines, link } = adminAlertMessage(event);
  const emails = adminAlertEmails();
  const chats = adminAlertChats();
  const results = await Promise.all([
    ...emails.map((a) => sendAdminWatchEmail(a, subject, lines, link)),
    ...chats.map((c) => sendTelegramText(c, [subject, '', ...lines, '', link].join('\n'))),
  ]);
  logger.info(`Admin alert "${subject}": ${results.filter(Boolean).length} of ${results.length} sent`);
  if (event.id !== null && results.some(Boolean)) await markSent(event.id);
}
