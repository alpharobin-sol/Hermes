import { logger } from '../utils/logger';
import { getRoute, HERMES_ROUTES, RouteConfig } from '../registry/routes';
import { getRate, Rate } from './rates';
import { dbReady, pool } from './db';
import { activeHold, activeHolds, clearHold, Hold, setHold } from './holds';
import { CollateralItem, refreshCollateral, routeCollateral, RouteCollateral } from './collateral';

/**
 * THE MINUTE WATCH (12 Dec 2026, after the Hylo exploit of 11 Dec)
 * On 11 Dec at 22:16:29 UTC an attacker borrowed SOL in 11 Kamino flash loans and, in 12 seconds, pushed hyloSOL's
 * value in its stake pool from 1.0894 to 1.2451 SOL (14.3%) inside one epoch. Hylo valued hyloSOL at that live value
 * and at a value stored at the start of the epoch, and the gap cost its Earn Pool 9.86M hyUSD. Hylo paused 13 minutes
 * after the first transaction. A day later DefiLlama's hacks list, which Hermes's incident deduction reads, still
 * didn't list it, and Hermes's alerts ran every 10 minutes, at most once a day per kind.
 *
 * So every minute, after the rates refresh, Hermes checks each route for what that looked like:
 * - value-jump: a staking token's or share's value rose more between two readings than it ever does. Staking adds
 *   about 0.03% an epoch. The line is 4 times the route's largest rise between two 10-minute readings in 30 days of
 *   Hermes's own history, and never under 0.25%.
 * - value-fall: the value fell more than 0.05% (or twice its largest fall in 30 days). A token loses value only when
 *   its pool loses what backs it.
 * - fast-outflow: 10% or more of the route's deposits, in its token, left within 30 minutes (or twice its largest
 *   30-minute fall in 30 days).
 * - collateral: a token borrowers post against a lending route lost its peg or is valued by the protocol 5% or more
 *   above the market (services/collateral.ts), and it is worth 0.5% or more of the route.
 * What Hermes does, within the minute:
 * - pauses new deposits into the route (deposits, splits, Pay with, Reroutes into it): a hold. Withdrawals never stop.
 *   Value and outflow holds last a day after the last sign, collateral holds an hour after the flag clears, and an
 *   operator can lift one in the admin. A hold takes 25 points off the Safety Score while it lasts.
 * - sends the alert to everyone who watches or holds the route, and the webhook, at once (services/alerts.ts,
 *   services/webhooks.ts), not at the next 10-minute check.
 * - records it (watch_events), with the reading, the route's normal and the line, for the admin's Data health.
 */

// exposure: a staking token anywhere on Solana that this route holds or lends against jumped or fell (the Solana-wide
// watch, services/solana-watch.ts)
// program: the code of a program a route runs on changed, or who may change it (services/solana-watch.ts). Kept under
// "prog:<program>" for the admin, never a hold or an alert: protocols upgrade often, and the admin judges each one.
export type WatchKind = 'value-jump' | 'value-fall' | 'fast-outflow' | 'collateral' | 'exposure' | 'program';
export const WATCH_KINDS: WatchKind[] = ['value-jump', 'value-fall', 'fast-outflow', 'collateral', 'exposure', 'program'];

// Events on a staking token Hermes doesn't route to are kept under "sol:<mint>", and on a program under
// "prog:<program>" (services/solana-watch.ts). Neither is a route: no hold, no alert, the admin only.
export const SOLANA_PREFIX = 'sol:';
export const PROGRAM_PREFIX = 'prog:';
export const isRouteSubject = (id: string): boolean => !id.startsWith(SOLANA_PREFIX) && !id.startsWith(PROGRAM_PREFIX);

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const VALUE_JUMP_FLOOR = 0.0025;
export const VALUE_JUMP_FACTOR = 4;
export const VALUE_FALL_FLOOR = 0.0005;
export const VALUE_FALL_FACTOR = 2;
export const OUTFLOW_FLOOR = 0.1;
// Learned lines (1 Jan 2027, the owner's ask to let each check learn its own line): once a route has its normal, a
// quiet route's line can tighten below the floor above, never under these. A stake pool's value moves inside one
// epoch only by deposit and withdrawal fees, so a move there is held to its own in-epoch normal.
export const IN_EPOCH_JUMP_MIN = 0.0005;
export const OUTFLOW_MIN = 0.05;
export const OUTFLOW_FACTOR = 2;
export const OUTFLOW_WINDOW_MS = 30 * MINUTE_MS;
export const COLLATERAL_ALERT_SHARE = 0.005;
export const COLLATERAL_HOLD_SHARE = 0.05;
const HOLD_MS = DAY_MS;
const COLLATERAL_HOLD_MS = HOUR_MS;
const KEEP_READINGS_MS = 2 * HOUR_MS;
const MIN_NORMAL_READINGS = 1000; // about a week of 10-minute readings before a route's own normal counts
const WRITE_EVERY_MS = 10 * MINUTE_MS;
const MIN_IN_EPOCH_READINGS = 500;

/** The lines a route's normal sets, used by the checks and shown in the admin */
export function watchLines(normal: Normal | null) {
  const known = !!normal && normal.readings >= MIN_NORMAL_READINGS;
  const jump = Math.max(VALUE_JUMP_FLOOR, known && normal!.up !== null ? VALUE_JUMP_FACTOR * Math.max(0, normal!.up) : 0);
  const inEpochKnown = !!normal && (normal.inEpochReadings ?? 0) >= MIN_IN_EPOCH_READINGS && normal.inEpochUp != null;
  const inEpochJump = inEpochKnown
    ? Math.min(jump, Math.max(IN_EPOCH_JUMP_MIN, VALUE_JUMP_FACTOR * Math.max(0, normal!.inEpochUp!)))
    : jump;
  return {
    jump,
    inEpochJump,
    inEpochLearned: inEpochKnown,
    fall: Math.max(VALUE_FALL_FLOOR, known && normal!.down !== null ? VALUE_FALL_FACTOR * Math.abs(Math.min(0, normal!.down)) : 0),
    outflow:
      known && normal!.outflow !== null
        ? Math.max(OUTFLOW_MIN, OUTFLOW_FACTOR * Math.max(0, normal!.outflow))
        : OUTFLOW_FLOOR,
  };
}

export interface WatchEvent {
  id: number | null; // the watch_events row, null without a database
  routeId: string;
  kind: WatchKind;
  title: string; // "hyloSOL's value jumped 14.29%"
  detail: string; // the reading against the route's normal, in sentences
  reason: string; // for the paused deposit: "Hermes saw its value jump 14.29% in a minute"
  measured: number; // the move or the share, decimal
  normal: number | null; // the route's own largest such move in 30 days, when known
  threshold: number; // the line it crossed
  hold: boolean;
  firstAt: number; // ms
  lastAt: number;
  clearedAt: number | null;
  clearedBy: string | null;
  inEpoch?: boolean; // a value move inside one epoch
}

// What the watch found on one route in one pass, before it becomes an event
export interface Finding {
  kind: WatchKind;
  title: string;
  detail: string;
  reason: string;
  measured: number;
  normal: number | null;
  threshold: number;
  hold: boolean;
  inEpoch?: boolean; // a value move between two readings of the same epoch: the Hylo signature
}

export interface Normal {
  up: number | null; // largest rise in value between two 10-minute readings (the 99.9th percentile), 30 days
  down: number | null; // largest fall, as a negative number
  outflow: number | null; // largest fall in deposits within 30 minutes
  inEpochUp?: number | null; // largest rise between two readings 12 hours or more into one epoch, once pools have updated
  inEpochReadings?: number;
  readings: number;
  since: string | null;
}

export interface Reading {
  at: number;
  value?: number;
  deposits?: number;
  epoch?: number;
}

const percent = (value: number) => `${(value * 100).toFixed(Math.abs(value) >= 0.1 ? 1 : 2)}%`;
const amount = (value: number) =>
  value >= 1e6 ? `${(value / 1e6).toFixed(2)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}K` : value.toFixed(value >= 10 ? 0 : 2);
const usd = (value: number) => `$${amount(value)}`;
const span = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
  return minutes === 1 ? 'a minute' : `${minutes} minutes`;
};

// What a value reading is of: "hyloSOL" in SOL for a staking token, "A Steakhouse USDC share" in USDC for a vault
export interface ValueSubject {
  name: string;
  unit: string;
  staking: boolean;
}

function valueLabel(config: RouteConfig): ValueSubject {
  if (config.category === 'liquid-staking') return { name: config.receipt?.symbol ?? config.name, unit: 'SOL', staking: true };
  return { name: `A ${config.name} share`, unit: config.token, staking: false };
}

// ---------- The checks, pure so the replay can run them ----------

/**
 * A staking token's or share's value between two readings. Staking moves it once an epoch, by a few hundredths of a
 * percent. Hylo's attacker moved hyloSOL's 14.3% in 12 seconds.
 */
export function valueFinding(config: RouteConfig, before: Reading, after: Reading, normal: Normal | null, apy?: number): Finding | null {
  return valueMoveFinding(valueLabel(config), before, after, normal, apy);
}

export function valueMoveFinding(subject: ValueSubject, before: Reading, after: Reading, normal: Normal | null, apy?: number): Finding | null {
  if (!before.value || !after.value || before.value <= 0 || after.value <= 0) return null;
  const move = after.value / before.value - 1;
  const { name, unit } = subject;
  const known = normal && normal.readings >= MIN_NORMAL_READINGS;
  const sameEpoch = before.epoch !== undefined && after.epoch !== undefined && before.epoch === after.epoch;
  const ms = after.at - before.at;
  const when = `between two readings ${ms < MINUTE_MS ? `${Math.max(1, Math.round(ms / 1000))} seconds` : span(ms)} apart${sameEpoch ? ', inside one epoch' : ''}`;
  const staking =
    subject.staking && apy !== undefined && apy > 0
      ? ` Staking adds about ${percent(Math.pow(1 + apy, 1 / 182.5) - 1)} an epoch at today's ${percent(apy)} APY.`
      : subject.staking && sameEpoch
        ? ' A staking token\'s value moves only when its pool counts a new epoch.'
        : '';
  const inTime = ms < MINUTE_MS ? `${Math.max(1, Math.round(ms / 1000))} seconds` : span(ms);

  // A pool that missed epoch updates catches them up at once: allow twice each crossed epoch's staking on top
  const crossed = before.epoch !== undefined && after.epoch !== undefined ? Math.max(0, after.epoch - before.epoch) : 0;
  const perEpoch = apy !== undefined && apy > 0 ? Math.pow(1 + apy, 1 / 182.5) - 1 : 0.001;
  const learned = watchLines(normal);
  const up = (sameEpoch ? learned.inEpochJump : learned.jump) + 2 * crossed * perEpoch;
  if (move >= up) {
    return {
      kind: 'value-jump',
      title: `${name}'s value jumped ${percent(move)}`,
      // The line it crossed stays out of the words: users see the reading, Hermes's team sees the line (admin)
      detail: `${name}'s value went from ${before.value.toPrecision(7)} to ${after.value.toPrecision(7)} ${unit} ${when}.${staking}${
        known && normal!.up !== null ? ` Its largest rise between two of Hermes's readings in 30 days was ${percent(Math.max(0, normal!.up))}.` : ''
      } A jump like this is how hyloSOL's value was pushed before Hylo lost 9.86M hyUSD on 11 Dec.`,
      reason: `Hermes saw its value jump ${percent(move)} in ${inTime}`,
      measured: move,
      normal: known ? normal!.up : null,
      threshold: up,
      hold: true,
      inEpoch: sameEpoch,
    };
  }

  const down = learned.fall;
  if (-move >= down) {
    return {
      kind: 'value-fall',
      title: `${name}'s value fell ${percent(-move)}`,
      detail: `${name}'s value went from ${before.value.toPrecision(7)} to ${after.value.toPrecision(7)} ${unit} ${when}. ${
        subject.staking ? 'A staking token loses value only when its pool loses SOL.' : 'A share loses value only when the vault loses what it lent.'
      }`,
      reason: `Hermes saw its value fall ${percent(-move)} in ${inTime}`,
      measured: move,
      normal: known ? normal!.down : null,
      threshold: -down,
      hold: true,
      inEpoch: sameEpoch,
    };
  }
  return null;
}

/**
 * Deposits leaving within 30 minutes, counted in the route's token so price moves don't count
 */
export function outflowFinding(config: RouteConfig, readings: Reading[], normal: Normal | null): Finding | null {
  const latest = readings[readings.length - 1];
  if (!latest || latest.deposits === undefined) return null;
  const window = readings.filter((r) => r.deposits !== undefined && latest.at - r.at <= OUTFLOW_WINDOW_MS);
  if (window.length < 4) return null;
  // Every level is one two readings in a row agree on, so one reading out of step (an API answering half a vault)
  // can't make a fall or a high: the high is the most two readings in a row both held, now the more of the last two
  let high = { at: window[0].at, deposits: 0 };
  for (let i = 0; i + 1 < window.length - 1; i++) {
    const level = Math.min(window[i].deposits!, window[i + 1].deposits!);
    if (level >= high.deposits) high = { at: window[i + 1].at, deposits: level };
  }
  if (!(high.deposits > 0)) return null;
  const now = Math.max(latest.deposits, window[window.length - 2].deposits!);
  const fall = (high.deposits - now) / high.deposits;
  const known = normal && normal.readings >= MIN_NORMAL_READINGS && normal.outflow !== null;
  const line = watchLines(normal).outflow;
  if (fall < line) return null;
  const minutes = span(latest.at - high.at);
  return {
    kind: 'fast-outflow',
    title: `${percent(fall)} of ${config.name}'s deposits left in ${minutes}`,
    detail: `The ${config.token} in ${config.name} fell from ${amount(high.deposits)} to ${amount(now)} ${config.token} in ${minutes}. ${
      known ? `That is more than its deposits have ever fallen that fast in 30 days of Hermes's readings.` : 'That is far faster than deposits usually leave.'
    }`,
    reason: `Hermes saw ${percent(fall)} of its deposits leave in ${minutes}`,
    measured: fall,
    normal: known ? normal!.outflow : null,
    threshold: line,
    hold: true,
  };
}

/**
 * Collateral behind a lending route that lost its peg or is valued above the market, worth 0.5% or more of the route
 */
export function collateralFinding(config: RouteConfig, collateral: RouteCollateral | null): Finding | null {
  if (!collateral) return null;
  const flagged = collateral.items
    .filter((item): item is CollateralItem & { flag: string } => !!item.flag && item.share >= COLLATERAL_ALERT_SHARE)
    .sort((a, b) => b.share - a.share);
  const top = flagged[0];
  if (!top) return null;
  const hold = top.share >= COLLATERAL_HOLD_SHARE;
  const short =
    top.peg === 'usd' && top.price !== null && top.price < 1
      ? `trades ${percent(1 - top.price)} under $1`
      : top.price !== null && top.protocolPrice !== null && top.protocolPrice > top.price
        ? `is valued ${percent(top.protocolPrice / top.price - 1)} above the market`
        : 'lost its usual price';
  const more = flagged.length - 1;
  return {
    kind: 'collateral',
    title: `${top.symbol}, collateral in ${config.name}, ${short}`,
    detail: `${top.flag} Borrowers have ${usd(top.depositedUsd)} of it posted where it can back loans of the ${config.token} in ${config.name}, worth ${percent(
      top.share
    )} of it. When collateral is worth less than the protocol counts, a loan can go bad and lenders take the loss.${more > 0 ? ` ${more} more ${more === 1 ? 'token is' : 'tokens are'} flagged.` : ''}`,
    reason: `${top.symbol}, posted as collateral against its loans, ${short}`,
    measured: top.share,
    normal: null,
    threshold: COLLATERAL_ALERT_SHARE,
    hold,
  };
}

// ---------- State ----------

// A move the next reading must confirm: a fall anywhere, or a jump read from more than one account or an API
const toConfirm = new Map<string, { kind: WatchKind; base: Reading; glitch: Reading }>();

const readings = new Map<string, Reading[]>();
const collateralSeen = new Map<string, number>(); // passes in a row a route's collateral was flagged
const events = new Map<string, WatchEvent>(); // the open event per route and kind
const written = new Map<string, number>(); // when each open event was last written
let normals = new Map<string, Normal>();
let normalsAt = 0;
let loaded = false;
let running = false;
const listeners: ((event: WatchEvent) => void)[] = [];

/** Called with each new event, to send its alerts and webhooks at once (wired in index.ts) */
export function onWatchEvent(listener: (event: WatchEvent) => void): void {
  listeners.push(listener);
}

const keyOf = (routeId: string, kind: WatchKind) => `${routeId}:${kind}`;

function holdFor(event: WatchEvent): Hold {
  return {
    routeId: event.routeId,
    kind: event.kind,
    reason: event.reason,
    since: event.firstAt,
    until: event.lastAt + (event.kind === 'collateral' ? COLLATERAL_HOLD_MS : HOLD_MS),
    eventId: event.id,
  };
}

export const watchOpen = (event: WatchEvent) => !event.clearedAt && Date.now() - event.lastAt < (event.kind === 'collateral' ? COLLATERAL_HOLD_MS : HOLD_MS);
const open = watchOpen;

async function raise(routeId: string, finding: Finding, now = Date.now()): Promise<void> {
  const key = keyOf(routeId, finding.kind);
  const current = events.get(key);
  if (current && open(current)) {
    // The same sign again: keep the event open, its reading the largest seen
    current.lastAt = now;
    if (Math.abs(finding.measured) >= Math.abs(current.measured)) Object.assign(current, { title: finding.title, detail: finding.detail, reason: finding.reason, measured: finding.measured });
    current.hold = current.hold || finding.hold;
    if (current.hold && isRouteSubject(routeId)) setHold(holdFor(current));
    if (current.id !== null && now - (written.get(key) ?? 0) >= WRITE_EVERY_MS) {
      written.set(key, now);
      await pool
        ?.query(`update watch_events set last_at = $2, title = $3, detail = $4, measured = $5, hold = $6 where id = $1`, [
          current.id,
          new Date(now),
          current.title,
          current.detail,
          current.measured,
          current.hold,
        ])
        .catch((error) => logger.warn(`Watch event not updated: ${error instanceof Error ? error.message : error}`));
    }
    return;
  }

  const event: WatchEvent = { id: null, routeId, ...finding, firstAt: now, lastAt: now, clearedAt: null, clearedBy: null };
  if (pool && (await dbReady())) {
    try {
      const { rows } = await pool.query(
        `insert into watch_events (route_id, kind, title, detail, reason, measured, normal, threshold, hold, first_at, last_at, in_epoch)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11) returning id`,
        [routeId, event.kind, event.title, event.detail, event.reason, event.measured, event.normal, event.threshold, event.hold, new Date(now), event.inEpoch ?? null]
      );
      event.id = Number(rows[0].id);
      written.set(key, now);
    } catch (error) {
      logger.warn(`Watch event not recorded: ${error instanceof Error ? error.message : error}`);
    }
  }
  events.set(key, event);
  if (event.hold && isRouteSubject(routeId)) setHold(holdFor(event));
  logger.warn(`Watch: ${routeId} ${event.kind}: ${event.title}${event.hold ? ' (deposits held)' : ''}`);
  for (const listener of listeners) {
    try {
      listener(event);
    } catch (error) {
      logger.warn(`Watch listener failed: ${error instanceof Error ? error.message : error}`);
    }
  }
}

// ---------- Learning each route's normal ----------

/**
 * Each route's own normal from 30 days of Hermes's 10-minute readings: the largest rise and fall in value between two
 * readings and the largest fall in deposits within 30 minutes, each the 99.9th percentile so one odd reading doesn't
 * set it. Read every hour.
 */
async function learnNormals(): Promise<void> {
  if (Date.now() - normalsAt < HOUR_MS || !pool || !(await dbReady())) return;
  normalsAt = Date.now();
  try {
    const { rows } = await pool.query(`
      with s as (
        select route_id, taken_at, token_value, deposits,
          (select max(e.started_at) from epoch_starts e where e.started_at <= r.taken_at) as epoch_at,
          lag(token_value) over w as prev_value,
          lag(taken_at) over w as prev_at,
          max(deposits) over (partition by route_id order by taken_at range between interval '30 minutes' preceding and current row) as high
        from rate_snapshots r
        where taken_at > now() - interval '30 days'
        window w as (partition by route_id order by taken_at)
      ), m as (
        select route_id, taken_at,
          case when prev_value > 0 and token_value > 0 and taken_at - prev_at <= interval '15 minutes' then token_value / prev_value - 1 end as move,
          case when high > 0 and deposits is not null then (high - deposits) / high end as fall,
          -- Both readings 12 hours or more into the same epoch: every pool has counted the epoch by then, so what moves
          -- is fees alone. Epochs run about two days.
          case when prev_value > 0 and token_value > 0 and taken_at - prev_at <= interval '15 minutes'
            and epoch_at is not null and prev_at >= epoch_at + interval '12 hours' then token_value / prev_value - 1 end as in_epoch
        from s
      )
      select route_id, count(*)::int as readings, min(taken_at) as since,
        percentile_cont(0.999) within group (order by move) as up,
        percentile_cont(0.001) within group (order by move) as down,
        percentile_cont(0.999) within group (order by fall) as outflow,
        percentile_cont(0.999) within group (order by in_epoch) as in_epoch_up,
        count(in_epoch)::int as in_epoch_readings
      from m group by route_id`);
    const next = new Map<string, Normal>();
    const value = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
    for (const row of rows) {
      next.set(row.route_id, {
        up: value(row.up),
        down: value(row.down),
        outflow: value(row.outflow),
        inEpochUp: value(row.in_epoch_up),
        inEpochReadings: Number(row.in_epoch_readings ?? 0),
        readings: Number(row.readings),
        since: row.since ? new Date(row.since).toISOString() : null,
      });
    }
    normals = next;
  } catch (error) {
    normalsAt = Date.now() - HOUR_MS + 5 * MINUTE_MS; // try again in 5 minutes
    logger.warn(`Watch normals not read: ${error instanceof Error ? error.message : error}`);
  }
}

// ---------- The pass ----------

// Open events and holds from before a restart
async function loadWatch(): Promise<void> {
  if (loaded) return;
  loaded = true;
  if (!pool || !(await dbReady())) return;
  try {
    const { rows } = await pool.query(
      `select * from watch_events where cleared_at is null and last_at > now() - interval '1 day' order by first_at`
    );
    for (const row of rows) {
      const event: WatchEvent = {
        id: Number(row.id),
        routeId: row.route_id,
        kind: row.kind,
        title: row.title,
        detail: row.detail,
        reason: row.reason,
        measured: Number(row.measured),
        normal: row.normal === null ? null : Number(row.normal),
        threshold: Number(row.threshold),
        hold: !!row.hold,
        firstAt: new Date(row.first_at).getTime(),
        lastAt: new Date(row.last_at).getTime(),
        clearedAt: null,
        clearedBy: null,
        inEpoch: row.in_epoch ?? undefined,
      };
      if (!open(event)) continue;
      events.set(keyOf(event.routeId, event.kind), event);
      if (event.hold && isRouteSubject(event.routeId)) setHold(holdFor(event));
    }
    if (rows.length) logger.info(`Watch: ${rows.length} open event${rows.length === 1 ? '' : 's'} read back`);
  } catch (error) {
    loaded = false;
    logger.warn(`Watch events not read: ${error instanceof Error ? error.message : error}`);
  }
}

export function record(routeId: string, rate: Rate): { before: Reading | null; after: Reading } | null {
  const list = readings.get(routeId) ?? [];
  const last = list[list.length - 1];
  // A cached rate read again: nothing new
  if (last && last.at >= rate.updatedAt) return null;
  // A node behind the chain answered with an epoch already passed: not a reading
  if (last?.epoch !== undefined && rate.epoch !== undefined && rate.epoch < last.epoch) return null;
  const reading: Reading = { at: rate.updatedAt, value: rate.tokenValue, deposits: rate.deposits, epoch: rate.epoch };
  list.push(reading);
  while (list.length && rate.updatedAt - list[0].at > KEEP_READINGS_MS) list.shift();
  readings.set(routeId, list);
  return { before: last ?? null, after: reading };
}

/**
 * A value move between two readings, acted on at once only where one account read on chain gives it: a stake pool's
 * SOL and its token supply sit in the same account, so a jump there is real (Hylo's was). Everything else, and every
 * fall, waits for the next reading to hold it. A reading the next one doesn't hold is dropped as out of step.
 */
export function valueStep(config: RouteConfig, before: Reading | null, after: Reading, normal: Normal | null, apy?: number): Finding | null {
  const waiting = toConfirm.get(config.id);
  if (waiting) {
    toConfirm.delete(config.id);
    const held = valueFinding(config, waiting.base, after, normal, apy);
    if (held?.kind === waiting.kind) return held;
    if (!held) {
      const list = readings.get(config.id);
      const at = list?.indexOf(waiting.glitch) ?? -1;
      if (list && at >= 0) list.splice(at, 1);
    }
    return null;
  }
  if (!before) return null;
  let found = valueFinding(config, before, after, normal, apy);
  if (!found) return null;
  // The base must be a level two readings in a row agree on, as for outflows: on 21 Dec 2026 one Nysa RWA Prime
  // reading came back 0.09% high (Kamino's answers out of step during a withdrawal), the next normal reading looked
  // like a fall, the one after held it, and deposits paused for a day though Kamino's own share price never fell.
  // Stake pools are one account read on chain, so their readings stand alone.
  if (config.source.kind !== 'stake-pool') {
    const list = readings.get(config.id) ?? [];
    const prev = list[list.length - 3];
    if (prev?.value && before.value && list[list.length - 2] === before) {
      const steady = found.kind === 'value-fall' ? Math.min(prev.value, before.value) : Math.max(prev.value, before.value);
      found = valueFinding(config, { ...before, value: steady }, after, normal, apy);
      if (!found) return null;
    }
  }
  if (found.kind === 'value-jump' && config.source.kind === 'stake-pool') return found;
  toConfirm.set(config.id, { kind: found.kind, base: before, glitch: after });
  return null;
}

/**
 * Check every route once. Runs every minute after the rates refresh.
 */
export async function runWatch(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await loadWatch();
    await learnNormals();
    for (const config of HERMES_ROUTES) {
      const rate = await getRate(config.source);
      if (!rate) continue;
      const step = record(config.id, rate);
      if (!step) continue;
      const normal = normals.get(config.id) ?? null;
      const value = valueStep(config, step.before, step.after, normal, rate.apy);
      if (value) await raise(config.id, value);
      const outflow = outflowFinding(config, readings.get(config.id) ?? [], normal);
      if (outflow) await raise(config.id, outflow);
    }
    try {
      await refreshCollateral();
    } catch (error) {
      logger.warn(`Collateral not read: ${error instanceof Error ? error.message : error}`);
    }
    await runCollateralWatch();
  } catch (error) {
    logger.warn(`Watch failed: ${error instanceof Error ? error.message : error}`);
  } finally {
    running = false;
  }
}

let collateralRunning = false;

/**
 * Each lending route's collateral against the lines, after each pricing: every minute, and every 15 seconds for the
 * collateral that matters most (services/solana-watch.ts). Two flagged passes in a row raise it, so one bad price read
 * never pauses a route.
 */
export async function runCollateralWatch(): Promise<void> {
  if (collateralRunning) return;
  collateralRunning = true;
  try {
    for (const config of HERMES_ROUTES) {
      const finding = collateralFinding(config, routeCollateral(config.id));
      const seen = finding ? (collateralSeen.get(config.id) ?? 0) + 1 : 0;
      collateralSeen.set(config.id, seen);
      if (finding && seen >= 2) await raise(config.id, finding);
    }
  } finally {
    collateralRunning = false;
  }
}

// ---------- Reading it ----------

export interface WatchState {
  held: boolean;
  hold: Hold | null;
  events: WatchEvent[]; // open events on the route
}

export function watchState(routeId: string): WatchState {
  const open_ = WATCH_KINDS.map((kind) => events.get(keyOf(routeId, kind))).filter((event): event is WatchEvent => !!event && open(event));
  const hold = activeHold(routeId);
  return { held: !!hold, hold, events: open_ };
}

/** Open events on every route, for the alerts and webhooks */
export function openEvents(routeId: string): WatchEvent[] {
  return watchState(routeId).events;
}

/**
 * Lift a route's hold from the admin: its open events close, and deposits open again until the watch sees a new sign
 */
export async function liftHold(routeId: string, actor: string): Promise<boolean> {
  const hold = activeHold(routeId);
  const now = Date.now();
  let closed = 0;
  for (const kind of WATCH_KINDS) {
    const event = events.get(keyOf(routeId, kind));
    if (!event || event.clearedAt) continue;
    event.clearedAt = now;
    event.clearedBy = actor;
    events.delete(keyOf(routeId, kind));
    closed += 1;
    if (event.id !== null) {
      await pool
        ?.query(`update watch_events set cleared_at = $2, cleared_by = $3 where id = $1`, [event.id, new Date(now), actor])
        .catch((error) => logger.warn(`Watch event not cleared: ${error instanceof Error ? error.message : error}`));
    }
  }
  clearHold(routeId);
  lifted.set(routeId, now);
  return !!hold || closed > 0;
}

// When an operator last lifted each route's hold: a sign seen before then doesn't pause it again
const lifted = new Map<string, number>();
export const liftedAt = (routeId: string): number => lifted.get(routeId) ?? 0;

export interface WatchReport {
  holds: Hold[];
  events: (Omit<WatchEvent, 'firstAt' | 'lastAt' | 'clearedAt'> & { name: string; firstAt: string; lastAt: string; clearedAt: string | null })[];
  normals: { routeId: string; name: string; normal: Normal | null; lines: ReturnType<typeof watchLines> }[];
  rules: { inEpochJumpMin: number; outflowMin: number; jumpFloor: number; jumpFactor: number; fallFloor: number; outflowFloor: number; outflowFactor: number; collateralAlert: number; collateralHold: number };
}

/**
 * For the admin's Data health: holds now, every event in 30 days, and each route's normal with the lines it sets
 */
export async function watchReport(): Promise<WatchReport> {
  const name = subjectName;
  let rows: WatchEvent[] = [...events.values()];
  if (pool && (await dbReady())) {
    try {
      const result = await pool.query(`select * from watch_events where first_at > now() - interval '30 days' order by first_at desc limit 200`);
      rows = result.rows.map((row) => ({
        id: Number(row.id),
        routeId: row.route_id,
        kind: row.kind,
        title: row.title,
        detail: row.detail,
        reason: row.reason,
        measured: Number(row.measured),
        normal: row.normal === null ? null : Number(row.normal),
        threshold: Number(row.threshold),
        hold: !!row.hold,
        firstAt: new Date(row.first_at).getTime(),
        lastAt: new Date(row.last_at).getTime(),
        clearedAt: row.cleared_at ? new Date(row.cleared_at).getTime() : null,
        clearedBy: row.cleared_by,
        inEpoch: row.in_epoch ?? undefined,
      }));
    } catch (error) {
      logger.warn(`Watch events not read: ${error instanceof Error ? error.message : error}`);
    }
  }
  const lines = watchLines;
  return {
    holds: activeHolds(),
    events: rows.map((event) => ({
      ...event,
      name: name(event.routeId),
      firstAt: new Date(event.firstAt).toISOString(),
      lastAt: new Date(event.lastAt).toISOString(),
      clearedAt: event.clearedAt ? new Date(event.clearedAt).toISOString() : null,
    })),
    normals: HERMES_ROUTES.map((route) => ({ routeId: route.id, name: route.name, normal: normals.get(route.id) ?? null, lines: lines(normals.get(route.id) ?? null) })),
    rules: {
      inEpochJumpMin: IN_EPOCH_JUMP_MIN,
      outflowMin: OUTFLOW_MIN,
      jumpFloor: VALUE_JUMP_FLOOR,
      jumpFactor: VALUE_JUMP_FACTOR,
      fallFloor: VALUE_FALL_FLOOR,
      outflowFloor: OUTFLOW_FLOOR,
      outflowFactor: OUTFLOW_FACTOR,
      collateralAlert: COLLATERAL_ALERT_SHARE,
      collateralHold: COLLATERAL_HOLD_SHARE,
    },
  };
}

/** For tests: record a finding as the pass would */
export const raiseFindingForTests = (routeId: string, finding: Finding, now?: number) => raise(routeId, finding, now);

/** For the Solana-wide watch (services/solana-watch.ts): record a finding on a route or on "sol:<mint>" */
export const raiseEvent = (subjectId: string, finding: Finding, now?: number) => raise(subjectId, finding, now);

/** A route's own normal, learned from 30 days of Hermes's readings */
export const normalOf = (routeId: string): Normal | null => normals.get(routeId) ?? null;

/** Every open value jump or fall, on routes and on staking tokens Hermes doesn't route to */
export function openValueEvents(): WatchEvent[] {
  return [...events.values()].filter((event) => (event.kind === 'value-jump' || event.kind === 'value-fall') && open(event));
}

/** Every event still open, for the intelligence report */
export function openWatchEvents(): WatchEvent[] {
  return [...events.values()].filter(open);
}

// Names for "sol:<mint>" and "prog:<program>" subjects, from the Solana-wide watch
const subjectNamers: ((id: string) => string | null)[] = [];
export function setSubjectNamer(namer: (id: string) => string | null): void {
  subjectNamers.push(namer);
}
export const subjectName = (id: string): string => {
  const route = getRoute(id);
  if (route) return route.name;
  for (const namer of subjectNamers) {
    const name = namer(id);
    if (name) return name;
  }
  return id;
};

/** For tests: forget everything held in memory */
export function resetWatchForTests(): void {
  readings.clear();
  collateralSeen.clear();
  toConfirm.clear();
  for (const hold of activeHolds()) clearHold(hold.routeId);
  events.clear();
  written.clear();
  lifted.clear();
  normals = new Map();
  normalsAt = 0;
  loaded = false;
}
