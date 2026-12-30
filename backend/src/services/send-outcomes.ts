import { logger } from '../utils/logger';
import { dbReady, pool } from './db';
import { getRoute } from '../registry/routes';
import { requestSource, RequestSource } from './request-source';

/**
 * SEND OUTCOMES (Engine IV, 11 Dec 2026)
 * How each transaction Hermes built went once the browser had it: signed or not, refused by the network's test run,
 * taken by Jito or not, sent by the wallet or not, landed, failed on chain, or never seen. The browser reports each
 * step (frontend/lib/send-transaction.ts) with the reason the wallet, the network or Jito gave, the send path, the
 * wallet app's name and the kind of screen (a phone, a phone in desktop mode, a tablet, a computer). Hermes sorts the
 * reason into a cause, strips addresses and amounts from it, and counts it per day. Never the wallet address or the
 * signature.
 *
 * What Hermes learns from it (sendPlan, served in GET /api/status and applied by every browser):
 * - Jito. When most recent sends to Jito's block engine were refused or got no answer, and the latest too, swaps go
 *   through the RPC at once (still with the network's test run), and 1 in 5 still tries Jito, so Hermes sees when it
 *   works again. Up to nine regions time out before a swap reaches the RPC, so a Jito outage cost each user up to
 *   45 seconds before this.
 * - Wallets. A wallet app whose own send keeps failing on a kind of screen (Solflare answered -32603 "Internal error"
 *   on 6 Dec 2026 on a computer) signs only there, and Hermes sends for it, for every user, not only after one failure
 *   in one visit. Mobile Wallet Adapter never: its answer can drop on the way back from the wallet app.
 * Only reports tied to a build Hermes made (its usage id, once per build and step) feed the plan, so a stream of
 * made-up reports can't steer it.
 */

export const SEND_KINDS = ['deposit', 'pay', 'split', 'withdraw', 'move', 'gift', 'claim'] as const;
export type SendKind = (typeof SEND_KINDS)[number];

// step: 'jito' (Hermes's send to Jito), 'wallet-send' (the wallet's own send) or 'end' (how the send ended)
export const SEND_STEPS = ['jito', 'wallet-send', 'end'] as const;
export type SendStep = (typeof SEND_STEPS)[number];
export const RESULTS: Record<SendStep, readonly string[]> = {
  jito: ['accepted', 'refused', 'unreachable'],
  'wallet-send': ['sent', 'failed', 'declined'],
  // landed; failed (on chain, the program refused it); declined (the user said no); refused (the network's test run);
  // sign-failed (the wallet couldn't sign); wallet-failed (the wallet's own send failed); send-failed (Hermes's send
  // through the RPC failed); not-landed (sent, never seen before the blockhash expired); no-answer (the wallet never
  // answered and nothing landed)
  end: ['landed', 'failed', 'declined', 'refused', 'sign-failed', 'wallet-failed', 'send-failed', 'not-landed', 'no-answer'],
};
export const DEVICES = ['phone', 'phone-desktop', 'tablet', 'tablet-desktop', 'computer', 'unknown'] as const;
export type Device = (typeof DEVICES)[number];
export const VIAS = ['jito', 'jito-rpc', 'rpc', 'wallet', ''] as const;

export type Cause =
  | 'none'
  | 'declined'
  | 'slippage'
  | 'blockhash'
  | 'balance'
  | 'compute'
  | 'size'
  | 'account'
  | 'program'
  | 'wallet-internal'
  | 'wallet-connection'
  | 'jito-refused'
  | 'jito-unreachable'
  | 'network'
  | 'not-landed'
  | 'no-answer'
  | 'other';

// What the cause is, from the step, the result and the words the wallet, the network or Jito gave
export function causeOf(step: SendStep, result: string, reason: string): Cause {
  if (['landed', 'accepted', 'sent'].includes(result)) return 'none';
  if (result === 'declined') return 'declined';
  if (step === 'jito') return result === 'refused' ? 'jito-refused' : 'jito-unreachable';
  if (result === 'no-answer') return 'no-answer';
  const text = reason.toLowerCase();
  if (/0x1771\b|\b6001\b|slippage/.test(text)) return 'slippage';
  if (/blockhash/.test(text)) return 'blockhash';
  if (/insufficient (funds|lamports)|no record of a prior credit|custom program error: 0x1\b|insufficientfunds/.test(text)) return 'balance';
  if (/computational budget|compute units|exceeded cus|programfailedtocomplete/.test(text)) return 'compute';
  if (/too large|transaction size|encoding overruns|exceeds the maximum/.test(text)) return 'size';
  if (/-32603|internal error/.test(text)) return 'wallet-internal';
  if (/disconnect|not connected|association|session|wallet (closed|timed out)|connection (closed|lost)/.test(text)) return 'wallet-connection';
  if (/failed to fetch|network|timed? ?out|\b50[234]\b|\b429\b|too many requests|rate limit|econn|socket/.test(text)) return 'network';
  if (/accountnotfound|account (not found|in use|already)|invalid account|accountinuse/.test(text)) return 'account';
  if (/custom program error|instruction|program failed|instructionerror/.test(text)) return 'program';
  if (result === 'not-landed' && !text) return 'not-landed';
  return 'other';
}

// The reason without what could point to a wallet: addresses and signatures (base58), amounts (long numbers and
// decimals). Program error codes stay (0x1771, 6001), since they say what failed.
export function cleanSendReason(message: string): string {
  return message
    .replace(/[1-9A-HJ-NP-Za-km-z]{32,88}/g, '…')
    .replace(/\b\d+\.\d+\b/g, '#')
    .replace(/\b(?!0x)\d{6,}\b/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

// A wallet app's name as its adapter gives it ("Phantom", "Solflare", "Mobile Wallet Adapter"), or 'other'
export function walletLabel(name: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (!clean) return 'unknown';
  return /^[A-Za-z0-9 .\-()'&]{1,40}$/.test(clean) ? clean : 'other';
}

export interface OutcomeReport {
  id?: string | null;
  kind: SendKind;
  routeId: string;
  step: SendStep;
  result: string;
  reason?: string | null;
  via?: string | null;
  wallet?: string | null;
  device: Device;
}

const MOBILE_WALLET_ADAPTER = 'Mobile Wallet Adapter';
// A claim link can carry a wallet's own SOL, USDC or JupUSD (services/claim-links.ts), which is no route
const knownRoute = (id: string) => !!getRoute(id) || /^token-(SOL|USDC|JupUSD)$/.test(id);
const on = async () => !!pool && (await dbReady());
const today = () => new Date().toISOString().slice(0, 10);

// Recent sends to Jito that a build vouches for, newest last, kept 6 hours in memory: the plan's Jito part reads them
const JITO_WINDOW_MS = 6 * 60 * 60 * 1000;
const jitoAttempts: { at: number; ok: boolean }[] = [];

// Ties a report to a build Hermes made, once per build and step. True when it is the first such report.
async function vouch(id: string | null | undefined, step: SendStep): Promise<boolean> {
  if (!id || step === 'end') return false;
  const row = (
    await pool!.query(
      `update usage_pending set reported = coalesce(reported, '{}') || $2::text
       where id = $1 and not ($2 = any(coalesce(reported, '{}'))) returning id`,
      [id, step]
    )
  ).rows[0];
  return Boolean(row);
}

export async function recordSendOutcome(report: OutcomeReport): Promise<'ok' | 'unknown'> {
  if (!RESULTS[report.step].includes(report.result)) return 'unknown';
  if (!knownRoute(report.routeId)) return 'unknown';
  const source = requestSource() ?? '';
  if (!(await on())) return 'unknown';
  try {
    const reason = cleanSendReason(report.reason ?? '');
    const cause = causeOf(report.step, report.result, report.reason ?? '');
    const via = (VIAS as readonly string[]).includes(report.via ?? '') ? (report.via ?? '') : '';
    const wallet = walletLabel(report.wallet);
    const verified = await vouch(report.id, report.step);
    await pool!.query(
      `insert into send_outcomes (day, kind, route_id, step, result, cause, reason, via, wallet, device, verified, source, count)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 1)
       on conflict (day, kind, route_id, step, result, cause, reason, via, wallet, device, verified, source)
       do update set count = send_outcomes.count + 1`,
      [today(), report.kind, report.routeId, report.step, report.result, cause, reason, via, wallet, report.device, verified, source]
    );
    if (verified && report.step === 'jito') {
      jitoAttempts.push({ at: Date.now(), ok: report.result === 'accepted' });
      while (jitoAttempts.length && (jitoAttempts[0].at < Date.now() - JITO_WINDOW_MS || jitoAttempts.length > 200)) jitoAttempts.shift();
    }
    if (verified && report.step === 'wallet-send') walletsRead = 0;
    // A send that stopped short is kept on its transaction's record, so the admin shows why that one never landed
    const stopped = !['landed', 'accepted', 'sent'].includes(report.result) && report.step !== 'jito';
    if (stopped && report.id) {
      await pool!
        .query(
          `update transactions set stop_step = $2, stop_result = $3, stop_cause = $4, stop_reason = nullif($5, ''),
             stop_wallet = $6, stop_device = $7, stopped_at = now(), updated_at = now()
           where build_id = $1 and status in ('initiated', 'signature_received', 'expired', 'abandoned', 'failed')`,
          [report.id, report.step, report.result, cause, reason, wallet, report.device]
        )
        .catch((error) => logger.info(`Send stop not kept on its record: ${error instanceof Error ? error.message : error}`));
    }
    if (report.result !== 'landed' && report.result !== 'accepted' && report.result !== 'sent') {
      logger.info(`Send ${report.step} ${report.result} (${cause}) ${report.kind} ${report.routeId} ${wallet} ${report.device}${reason ? `: ${reason}` : ''}`);
    }
    return 'ok';
  } catch (error) {
    logger.warn(`Send outcome not counted: ${error instanceof Error ? error.message : error}`);
    return 'unknown';
  }
}

export async function sweepSendOutcomes(): Promise<void> {
  try {
    if (!(await on())) return;
    await pool!.query(`delete from send_outcomes where day < current_date - 90`);
  } catch (error) {
    logger.warn(`Send outcome sweep failed: ${error instanceof Error ? error.message : error}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The send plan

const JITO_MIN = 10; // sends to Jito in 6 hours before Hermes judges it
const JITO_RECENT = 10; // the newest sends judged
export const PROBE_EVERY = 5; // while Jito is judged down, 1 swap in this many still tries it
const WALLET_DAYS = 7;
const WALLET_MIN = 5; // a wallet's own sends on a kind of screen in 7 days before Hermes judges them
const WALLET_FAILED_MIN = 2;
const WALLET_FAILED_SHARE = 0.1;

export interface SendPlan {
  jito: { mode: 'on' | 'probe'; attempts: number; failed: number; why: string };
  signOnly: { wallet: string; device: Device; sends: number; failed: number; why: string }[];
}

export function jitoPlan(attempts: { at: number; ok: boolean }[] = jitoAttempts, now = Date.now()): SendPlan['jito'] {
  const recent = attempts.filter((a) => a.at >= now - JITO_WINDOW_MS);
  const last = recent.slice(-JITO_RECENT);
  const failed = last.filter((a) => !a.ok).length;
  const latestFailed = last.length > 0 && !last[last.length - 1].ok;
  if (recent.length >= JITO_MIN && failed * 2 > last.length && latestFailed) {
    return {
      mode: 'probe',
      attempts: last.length,
      failed,
      why: `${failed} of the last ${last.length} sends to Jito were refused or got no answer, the latest too. Swaps go through the RPC at once, and 1 in ${PROBE_EVERY} still tries Jito.`,
    };
  }
  return {
    mode: 'on',
    attempts: last.length,
    failed,
    why:
      recent.length < JITO_MIN
        ? `${recent.length} sends to Jito in 6 hours. Hermes judges Jito from ${JITO_MIN}.`
        : `${last.length - failed} of the last ${last.length} sends to Jito were taken.`,
  };
}

export function walletPlan(rows: { wallet: string; device: string; result: string; count: number }[]): SendPlan['signOnly'] {
  const by = new Map<string, { wallet: string; device: Device; sent: number; failed: number }>();
  for (const row of rows) {
    if (row.wallet === MOBILE_WALLET_ADAPTER || row.wallet === 'other' || row.wallet === 'unknown') continue;
    const key = `${row.wallet}|${row.device}`;
    const entry = by.get(key) ?? { wallet: row.wallet, device: row.device as Device, sent: 0, failed: 0 };
    if (row.result === 'sent') entry.sent += row.count;
    if (row.result === 'failed') entry.failed += row.count;
    by.set(key, entry);
  }
  const plan: SendPlan['signOnly'] = [];
  for (const entry of by.values()) {
    const sends = entry.sent + entry.failed;
    if (sends < WALLET_MIN || entry.failed < WALLET_FAILED_MIN || entry.failed / sends <= WALLET_FAILED_SHARE) continue;
    plan.push({
      wallet: entry.wallet,
      device: entry.device,
      sends,
      failed: entry.failed,
      why: `${entry.wallet}'s own send failed ${entry.failed} of ${sends} times on a ${DEVICE_WORDS[entry.device]} in ${WALLET_DAYS} days. It signs only there, and Hermes sends.`,
    });
  }
  return plan.sort((a, b) => b.failed - a.failed);
}

export const DEVICE_WORDS: Record<Device, string> = {
  phone: 'phone',
  'phone-desktop': 'phone in desktop mode',
  tablet: 'tablet',
  'tablet-desktop': 'tablet in desktop mode',
  computer: 'computer',
  unknown: 'screen Hermes couldn’t tell',
};

let walletRows: { wallet: string; device: string; result: string; count: number }[] = [];
let walletsRead = 0;
const WALLETS_READ_MS = 5 * 60 * 1000;

async function readWallets(): Promise<void> {
  if (Date.now() - walletsRead < WALLETS_READ_MS) return;
  walletsRead = Date.now();
  try {
    if (!(await on())) return;
    walletRows = (
      await pool!.query(
        `select wallet, device, result, sum(count)::int as count from send_outcomes
         where verified and step = 'wallet-send' and day >= current_date - ($1::int - 1)
         group by wallet, device, result`,
        [WALLET_DAYS]
      )
    ).rows;
  } catch (error) {
    walletsRead = 0;
    logger.warn(`Send plan read failed: ${error instanceof Error ? error.message : error}`);
  }
}

export async function sendPlan(): Promise<SendPlan> {
  await readWallets();
  return { jito: jitoPlan(), signOnly: walletPlan(walletRows) };
}

// What every browser gets: the plan without the counts
export async function publicSendPlan(): Promise<{ jito: 'on' | 'probe'; probeEvery: number; signOnly: { wallet: string; device: Device }[] }> {
  const plan = await sendPlan();
  return { jito: plan.jito.mode, probeEvery: PROBE_EVERY, signOnly: plan.signOnly.map(({ wallet, device }) => ({ wallet, device })) };
}

// ---------------------------------------------------------------------------------------------------------------
// The admin's Data health: why sends fail

export interface SendOutcomeStats {
  days: number;
  ends: { total: number; landed: number; failed: number; declined: number; stopped: number };
  causes: { cause: string; count: number; reason: string }[];
  results: { result: string; count: number }[];
  wallets: { wallet: string; device: string; total: number; landed: number; failed: number; declined: number }[];
  paths: { via: string; total: number; landed: number; failed: number }[];
  jito: { accepted: number; refused: number; unreachable: number };
  walletSends: { sent: number; failed: number; declined: number };
  routes: { routeId: string; kind: string; total: number; failed: number }[];
  reasons: { result: string; cause: string; reason: string; count: number }[];
  plan: SendPlan;
}

const OK_ENDS = new Set(['landed']);
const USER_ENDS = new Set(['declined']);

export async function sendOutcomeStats(days: number, source?: RequestSource): Promise<SendOutcomeStats> {
  const empty: SendOutcomeStats = {
    days,
    ends: { total: 0, landed: 0, failed: 0, declined: 0, stopped: 0 },
    causes: [],
    results: [],
    wallets: [],
    paths: [],
    jito: { accepted: 0, refused: 0, unreachable: 0 },
    walletSends: { sent: 0, failed: 0, declined: 0 },
    routes: [],
    reasons: [],
    plan: await sendPlan(),
  };
  if (!(await on())) return empty;
  const rows: { kind: string; route_id: string; step: string; result: string; cause: string; reason: string; via: string; wallet: string; device: string; count: number }[] = (
    await pool!.query(
      `select kind, route_id, step, result, cause, reason, via,
         case when source = 'android' and wallet = 'unknown' then 'Hermes for Android' else wallet end as wallet,
         device, sum(count)::int as count from send_outcomes
       where day >= (current_date - ($1::int - 1)) and ($2::text is null or source = $2)
       group by 1, 2, 3, 4, 5, 6, 7, 8, 9`,
      [days, source ?? null]
    )
  ).rows;
  const stats = empty;
  const causes = new Map<string, { count: number; reasons: Map<string, number> }>();
  const results = new Map<string, number>();
  const wallets = new Map<string, SendOutcomeStats['wallets'][number]>();
  const paths = new Map<string, SendOutcomeStats['paths'][number]>();
  const routes = new Map<string, SendOutcomeStats['routes'][number]>();
  const reasons = new Map<string, SendOutcomeStats['reasons'][number]>();
  for (const row of rows) {
    if (row.step === 'jito') {
      stats.jito[row.result as keyof SendOutcomeStats['jito']] += row.count;
      continue;
    }
    if (row.step === 'wallet-send') {
      stats.walletSends[row.result as keyof SendOutcomeStats['walletSends']] += row.count;
      continue;
    }
    const ok = OK_ENDS.has(row.result);
    const user = USER_ENDS.has(row.result);
    stats.ends.total += row.count;
    if (ok) stats.ends.landed += row.count;
    else if (user) stats.ends.declined += row.count;
    else stats.ends.failed += row.count;
    results.set(row.result, (results.get(row.result) ?? 0) + row.count);

    const walletKey = `${row.wallet}|${row.device}`;
    const wallet = wallets.get(walletKey) ?? { wallet: row.wallet, device: row.device, total: 0, landed: 0, failed: 0, declined: 0 };
    wallet.total += row.count;
    if (ok) wallet.landed += row.count;
    else if (user) wallet.declined += row.count;
    else wallet.failed += row.count;
    wallets.set(walletKey, wallet);

    const path = paths.get(row.via) ?? { via: row.via, total: 0, landed: 0, failed: 0 };
    path.total += row.count;
    if (ok) path.landed += row.count;
    else if (!user) path.failed += row.count;
    paths.set(row.via, path);

    const routeKey = `${row.kind}|${row.route_id}`;
    const route = routes.get(routeKey) ?? { routeId: row.route_id, kind: row.kind, total: 0, failed: 0 };
    route.total += row.count;
    if (!ok && !user) route.failed += row.count;
    routes.set(routeKey, route);

    if (!ok && !user) {
      const cause = causes.get(row.cause) ?? { count: 0, reasons: new Map<string, number>() };
      cause.count += row.count;
      if (row.reason) cause.reasons.set(row.reason, (cause.reasons.get(row.reason) ?? 0) + row.count);
      causes.set(row.cause, cause);
      const reasonKey = `${row.result}|${row.cause}|${row.reason}`;
      const reason = reasons.get(reasonKey) ?? { result: row.result, cause: row.cause, reason: row.reason, count: 0 };
      reason.count += row.count;
      reasons.set(reasonKey, reason);
    }
  }
  stats.causes = [...causes.entries()]
    .map(([cause, entry]) => ({ cause, count: entry.count, reason: [...entry.reasons.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '' }))
    .sort((a, b) => b.count - a.count);
  stats.results = [...results.entries()].map(([result, count]) => ({ result, count })).sort((a, b) => b.count - a.count);
  stats.wallets = [...wallets.values()].sort((a, b) => b.total - a.total);
  stats.paths = [...paths.values()].sort((a, b) => b.total - a.total);
  stats.routes = [...routes.values()].filter((r) => r.failed > 0).sort((a, b) => b.failed - a.failed).slice(0, 12);
  stats.reasons = [...reasons.values()].sort((a, b) => b.count - a.count).slice(0, 12);
  return stats;
}
