/**
 * THE TROUBLE MODEL (2 Jan 2027, the owner's ask: "models that consume data and train ... that get smarter and better")
 *
 * Two things, both Hermes's own:
 *
 * 1. Second voices. Every hour, for each route, Hermes records what other sources say beside its own reading
 *    (source_readings): DefiLlama's APY and TVL for the route's pool, and for a staking token Jupiter's market price
 *    against the SOL behind it. DefiLlama stays one voice among several, never dropped. How far the voices disagree is
 *    a feature the model learns from.
 *
 * 2. A model that trains. Once a day Hermes rebuilds, from its own 10-minute readings, one row per route per hour:
 *    what the route looked like then (its value's moves, its deposits' moves, its APY's move, how much can leave, its
 *    Safety Score's move, the watch's signs, the voices' disagreement), and whether trouble followed within 24 hours
 *    (its value fell, a quarter of its deposits left, what can leave fell to 5% or less, or the watch paused it). It
 *    fits a logistic regression on that: one weight per feature, each readable as how much that feature raises the
 *    odds of trouble. The last fifth of the time is held out to measure it: how much trouble it would have seen
 *    coming, and how often it would have cried wolf.
 *
 * Shadow mode: the model scores every route each hour and the admin shows it, but it pauses and alerts nothing. The
 * watch's rules still decide. It earns a say only once its record shows it sees trouble the rules miss.
 *
 * Plain statistics: a weight per feature, its sources named. No model Hermes can't explain (AGENTS.md, Intelligence).
 */
import { HERMES_ROUTES, TOKENS } from '../registry/routes';
import { dbReady, pool } from './db';
import { defillamaPoolRate, getRate } from './rates';
import { jupiterPrices } from './jupiter-prices';
import { logger } from '../utils/logger';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const TRAIN_DAYS = 90;
const MIN_TROUBLE = 10; // rows with trouble before a fit means anything

export const FEATURES = [
  { key: 'valueMove1h', label: "Value's move in the last hour", source: 'Hermes readings' },
  { key: 'valueMax24h', label: "Largest value move between readings, 24h", source: 'Hermes readings' },
  { key: 'depositsFall1h', label: 'Deposits fall in the last hour', source: 'Hermes readings' },
  { key: 'depositsFall24h', label: 'Deposits fall in 24h', source: 'Hermes readings' },
  { key: 'apyMove24h', label: "APY's move in 24h, relative", source: 'Hermes readings' },
  { key: 'leaveShare', label: 'Share that can leave now (1 − this)', source: 'Hermes readings' },
  { key: 'leaveFall24h', label: 'Fall in what can leave, 24h', source: 'Hermes readings' },
  { key: 'safetyFall24h', label: 'Safety Score fall, 24h', source: 'Hermes readings' },
  { key: 'watchSigns24h', label: "Watch signs in 24h", source: 'Hermes watch' },
  { key: 'apyDisagree', label: "APY gap to DefiLlama's", source: 'DefiLlama' },
  { key: 'tvlDisagree', label: "TVL gap to DefiLlama's", source: 'DefiLlama' },
  { key: 'marketGap', label: "Jupiter price under the SOL behind it", source: 'Jupiter' },
] as const;
export type FeatureKey = (typeof FEATURES)[number]['key'];
type Row = Record<FeatureKey, number>;

export interface TroubleModel {
  trainedAt: string;
  rows: number;
  trouble: number;
  weights: Record<FeatureKey, number> | null; // per one standard deviation of the feature
  bias: number | null;
  means: Record<FeatureKey, number> | null;
  stds: Record<FeatureKey, number> | null;
  heldOut: { rows: number; trouble: number; caught: number; falseAlarms: number; quiet: number } | null;
  note: string;
}

let current: TroubleModel | null = null;
let trainedAt = 0;
let recordedAt = 0;

// ---------- Second voices ----------

async function recordVoices(): Promise<void> {
  if (Date.now() - recordedAt < HOUR_MS || !pool || !(await dbReady())) return;
  recordedAt = Date.now();
  const rows: [string, string, string, number, number][] = [];
  let solUsd: number | null = null;
  let market: Record<string, Record<string, unknown>> = {};
  const staking = HERMES_ROUTES.filter((r) => r.category === 'liquid-staking' && r.receipt?.mint);
  try {
    market = await jupiterPrices([TOKENS.SOL.mint, ...staking.map((r) => r.receipt!.mint)], 10 * MINUTE_MS);
    solUsd = Number(market[TOKENS.SOL.mint]?.usdPrice) || null;
  } catch {
    // Jupiter silent this hour: its voice is missing, not zero
  }
  for (const route of HERMES_ROUTES) {
    const ours = await getRate(route.source).catch(() => undefined);
    if (!ours) continue;
    const poolId = route.defillamaPool ?? ours.defillamaPool;
    if (poolId && route.source.kind !== 'defillama') {
      const theirs = await defillamaPoolRate(poolId).catch(() => undefined);
      if (theirs) {
        rows.push([route.id, 'apy', 'DefiLlama', ours.apy, theirs.apy]);
        if (ours.tvl > 0 && theirs.tvl > 0) rows.push([route.id, 'tvl', 'DefiLlama', ours.tvl, theirs.tvl]);
      }
    }
    const mint = route.receipt?.mint;
    const price = mint ? Number(market[mint]?.usdPrice) : NaN;
    if (route.category === 'liquid-staking' && solUsd && price > 0 && ours.tokenValue && ours.tokenValue > 0) {
      rows.push([route.id, 'market', 'Jupiter', ours.tokenValue, price / solUsd]);
    }
  }
  if (!rows.length) return;
  const values = rows.map((_, i) => `($${i * 5 + 1}, now(), $${i * 5 + 2}, $${i * 5 + 3}, $${i * 5 + 4}, $${i * 5 + 5})`);
  try {
    await pool.query(
      `insert into source_readings (route_id, taken_at, metric, source, ours, theirs) values ${values.join(', ')}`,
      rows.flat(),
    );
  } catch (error) {
    logger.warn(`Source readings not kept: ${error instanceof Error ? error.message : error}`);
  }
}

// ---------- The rows ----------

interface Snap {
  at: number;
  apy: number;
  tvl: number;
  deposits: number | null;
  value: number | null;
  withdrawable: number | null;
  safety: number | null;
}

const fall = (from: number | null | undefined, to: number | null | undefined) =>
  from && to !== null && to !== undefined && from > 0 ? Math.max(0, (from - to) / from) : 0;

/** One row per route per hour, with the features then and whether trouble followed within 24 hours */
export function buildRows(
  snaps: Snap[],
  signs: number[], // watch holds' start times on the route
  voices: { at: number; metric: string; ours: number; theirs: number }[],
): { at: number; x: Row; trouble: boolean }[] {
  const out: { at: number; x: Row; trouble: boolean }[] = [];
  if (snaps.length < 10) return out;
  let lastHour = -1;
  let hourLo = 0;
  let dayLo = 0;
  for (let i = 1; i < snaps.length; i++) {
    const s = snaps[i];
    const hour = Math.floor(s.at / HOUR_MS);
    if (hour === lastHour) continue;
    lastHour = hour;
    if (snaps[snaps.length - 1].at - s.at < DAY_MS) break; // the future isn't known yet
    while (s.at - snaps[hourLo].at > HOUR_MS) hourLo++;
    while (s.at - snaps[dayLo].at > DAY_MS) dayLo++;
    const hourAgo = snaps[hourLo];
    const dayAgo = snaps.slice(dayLo, i + 1);
    const day0 = dayAgo[0];
    let valueMax = 0;
    for (let j = 1; j < dayAgo.length; j++) {
      const a = dayAgo[j - 1].value;
      const b = dayAgo[j].value;
      if (a && b) valueMax = Math.max(valueMax, Math.abs(b / a - 1));
    }
    const share = (p: Snap) => (p.withdrawable !== null && p.deposits ? p.withdrawable / p.deposits : null);
    const voice = (metric: string) => {
      const v = voices.filter((r) => r.metric === metric && Math.abs(r.at - s.at) <= 2 * HOUR_MS).pop();
      return v && v.ours > 0 ? Math.abs(v.theirs - v.ours) / Math.max(Math.abs(v.ours), metric === 'apy' ? 0.005 : 1e-9) : 0;
    };
    const market = voices.filter((r) => r.metric === 'market' && Math.abs(r.at - s.at) <= 2 * HOUR_MS).pop();
    const x: Row = {
      valueMove1h: hourAgo?.value && s.value ? Math.abs(s.value / hourAgo.value - 1) : 0,
      valueMax24h: valueMax,
      depositsFall1h: fall(hourAgo?.deposits, s.deposits),
      depositsFall24h: fall(day0?.deposits, s.deposits),
      apyMove24h: day0 && day0.apy > 0 ? Math.abs(s.apy / day0.apy - 1) : 0,
      leaveShare: share(s) !== null ? 1 - Math.min(1, share(s)!) : 0,
      leaveFall24h: share(day0) !== null && share(s) !== null ? Math.max(0, share(day0)! - share(s)!) : 0,
      safetyFall24h: day0?.safety != null && s.safety != null ? Math.max(0, day0.safety - s.safety) / 100 : 0,
      watchSigns24h: signs.filter((t) => t <= s.at && s.at - t <= DAY_MS).length,
      apyDisagree: voice('apy'),
      tvlDisagree: voice('tvl'),
      marketGap: market && market.ours > 0 ? Math.max(0, 1 - market.theirs / market.ours) : 0,
    };
    // Trouble within the next 24 hours, from what Hermes saw then
    const next: Snap[] = [];
    for (let j = i + 1; j < snaps.length && snaps[j].at - s.at <= DAY_MS; j++) next.push(snaps[j]);
    const valueFell = next.some((p) => p.value && s.value && p.value / s.value - 1 <= -0.001);
    const depositsRan = next.some((p) => fall(s.deposits, p.deposits) >= 0.25);
    const shareNow = share(s);
    const exitShut = shareNow !== null && shareNow > 0.05 && next.some((p) => share(p) !== null && share(p)! <= 0.05);
    const paused = signs.some((t) => t > s.at && t - s.at <= DAY_MS);
    out.push({ at: s.at, x, trouble: valueFell || depositsRan || exitShut || paused });
  }
  return out;
}

// ---------- The fit ----------

const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** Logistic regression on standardized features, weighted so trouble and calm count alike, with a light L2 */
export function fit(rows: { x: Row; trouble: boolean }[], iterations = 800, rate = 0.1, l2 = 0.01) {
  const keys = FEATURES.map((f) => f.key);
  const means = {} as Record<FeatureKey, number>;
  const stds = {} as Record<FeatureKey, number>;
  for (const k of keys) {
    const vs = rows.map((r) => r.x[k]);
    const m = vs.reduce((a, b) => a + b, 0) / vs.length;
    const sd = Math.sqrt(vs.reduce((a, b) => a + (b - m) ** 2, 0) / vs.length);
    means[k] = m;
    stds[k] = sd > 1e-12 ? sd : 0;
  }
  const z = (r: Row) => keys.map((k) => (stds[k] ? (r[k] - means[k]) / stds[k] : 0));
  const xs = rows.map((r) => z(r.x));
  const ys = rows.map((r) => (r.trouble ? 1 : 0));
  const positives = ys.reduce<number>((a, b) => a + b, 0);
  const wPos = positives ? rows.length / (2 * positives) : 1;
  const wNeg = rows.length - positives ? rows.length / (2 * (rows.length - positives)) : 1;
  const w = keys.map(() => 0);
  let b = 0;
  for (let it = 0; it < iterations; it++) {
    const grad = keys.map(() => 0);
    let gb = 0;
    for (let i = 0; i < xs.length; i++) {
      const p = sigmoid(b + xs[i].reduce((a, v, j) => a + v * w[j], 0));
      const e = (p - ys[i]) * (ys[i] ? wPos : wNeg);
      for (let j = 0; j < w.length; j++) grad[j] += e * xs[i][j];
      gb += e;
    }
    for (let j = 0; j < w.length; j++) w[j] -= rate * (grad[j] / xs.length + l2 * w[j]);
    b -= rate * (gb / xs.length);
  }
  const weights = {} as Record<FeatureKey, number>;
  keys.forEach((k, j) => (weights[k] = w[j]));
  const score = (r: Row) => sigmoid(b + z(r).reduce((a, v, j) => a + v * w[j], 0));
  return { weights, bias: b, means, stds, score };
}

export async function trainModel(force = false): Promise<TroubleModel | null> {
  if ((!force && Date.now() - trainedAt < DAY_MS) || !pool || !(await dbReady())) return current;
  trainedAt = Date.now();
  try {
    const [snaps, signs, voices] = await Promise.all([
      pool.query(
        `select route_id, taken_at, apy, tvl_usd, deposits, token_value, withdrawable, safety_score
         from rate_snapshots where taken_at > now() - interval '${TRAIN_DAYS} days' order by route_id, taken_at`,
      ),
      pool.query(`select route_id, first_at from watch_events where hold and kind <> 'program' and first_at > now() - interval '${TRAIN_DAYS + 1} days'`),
      pool.query(`select route_id, taken_at, metric, ours, theirs from source_readings where taken_at > now() - interval '${TRAIN_DAYS} days' order by taken_at`),
    ]);
    const by = <T>(rows: any[], map: (r: any) => T) => {
      const m = new Map<string, T[]>();
      for (const r of rows) (m.get(r.route_id) ?? m.set(r.route_id, []).get(r.route_id)!).push(map(r));
      return m;
    };
    const snapBy = by(snaps.rows, (r) => ({
      at: new Date(r.taken_at).getTime(),
      apy: Number(r.apy),
      tvl: Number(r.tvl_usd),
      deposits: r.deposits === null ? null : Number(r.deposits),
      value: r.token_value === null ? null : Number(r.token_value),
      withdrawable: r.withdrawable === null ? null : Number(r.withdrawable),
      safety: r.safety_score === null ? null : Number(r.safety_score),
    }));
    const signBy = by(signs.rows, (r) => new Date(r.first_at).getTime());
    const voiceBy = by(voices.rows, (r) => ({ at: new Date(r.taken_at).getTime(), metric: r.metric, ours: Number(r.ours), theirs: Number(r.theirs) }));
    const all: { at: number; x: Row; trouble: boolean }[] = [];
    for (const route of HERMES_ROUTES) {
      all.push(...buildRows(snapBy.get(route.id) ?? [], signBy.get(route.id) ?? [], voiceBy.get(route.id) ?? []));
    }
    all.sort((a, b) => a.at - b.at);
    const trouble = all.filter((r) => r.trouble).length;
    const base: TroubleModel = {
      trainedAt: new Date().toISOString(),
      rows: all.length,
      trouble,
      weights: null,
      bias: null,
      means: null,
      stds: null,
      heldOut: null,
      note: '',
    };
    if (trouble < MIN_TROUBLE || all.length - trouble < MIN_TROUBLE) {
      base.note = `Not fitted: ${trouble} hours with trouble in ${all.length}. It needs ${MIN_TROUBLE} of each.`;
    } else {
      const cut = Math.floor(all.length * 0.8);
      const test = all.slice(cut);
      const trial = fit(all.slice(0, cut));
      let caught = 0;
      let falseAlarms = 0;
      let quiet = 0;
      for (const r of test) {
        const flagged = trial.score(r.x) >= 0.5;
        if (r.trouble && flagged) caught++;
        else if (!r.trouble && flagged) falseAlarms++;
        else if (!r.trouble) quiet++;
      }
      const final = fit(all);
      Object.assign(base, {
        weights: final.weights,
        bias: final.bias,
        means: final.means,
        stds: final.stds,
        heldOut: { rows: test.length, trouble: test.filter((r) => r.trouble).length, caught, falseAlarms, quiet },
        note: 'Shadow mode: scored and shown, acts on nothing.',
      });
    }
    current = base;
    await pool.query(`insert into intel_models (trained_at, model) values (now(), $1)`, [JSON.stringify(base)]);
    return base;
  } catch (error) {
    trainedAt = Date.now() - DAY_MS + HOUR_MS; // try again in an hour
    logger.warn(`Trouble model not trained: ${error instanceof Error ? error.message : error}`);
    return current;
  }
}

async function loadModel(): Promise<void> {
  if (current || !pool || !(await dbReady())) return;
  try {
    const { rows } = await pool.query(`select trained_at, model from intel_models order by trained_at desc limit 1`);
    if (rows[0]) {
      current = rows[0].model as TroubleModel;
      trainedAt = new Date(rows[0].trained_at).getTime();
    }
  } catch {
    // none yet
  }
}

/** Hourly: the voices, then a fit once a day */
export async function runIntelModel(): Promise<void> {
  await loadModel();
  await recordVoices();
  await trainModel();
}

/** For the admin: the model, each weight as the odds it multiplies per standard deviation, and its history */
export async function intelModelReport(): Promise<{
  model: TroubleModel | null;
  features: { key: FeatureKey; label: string; source: string; weight: number | null; odds: number | null }[];
  history: { trainedAt: string; rows: number; trouble: number; caught: number | null; falseAlarms: number | null }[];
  voices: { routeId: string; metric: string; source: string; ours: number; theirs: number; at: string }[];
}> {
  await loadModel();
  let history: any[] = [];
  let voices: any[] = [];
  if (pool && (await dbReady())) {
    try {
      history = (await pool.query(`select trained_at, model from intel_models order by trained_at desc limit 30`)).rows;
      voices = (
        await pool.query(
          `select distinct on (route_id, metric) route_id, metric, source, ours, theirs, taken_at
           from source_readings order by route_id, metric, taken_at desc`,
        )
      ).rows;
    } catch {
      // tables not there yet
    }
  }
  return {
    model: current,
    features: FEATURES.map((f) => {
      const weight = current?.weights?.[f.key] ?? null;
      return { key: f.key, label: f.label, source: f.source, weight, odds: weight === null ? null : Math.exp(weight) };
    }),
    history: history.map((r) => ({
      trainedAt: new Date(r.trained_at).toISOString(),
      rows: r.model.rows,
      trouble: r.model.trouble,
      caught: r.model.heldOut?.caught ?? null,
      falseAlarms: r.model.heldOut?.falseAlarms ?? null,
    })),
    voices: voices.map((r) => ({
      routeId: r.route_id,
      metric: r.metric,
      source: r.source,
      ours: Number(r.ours),
      theirs: Number(r.theirs),
      at: new Date(r.taken_at).toISOString(),
    })),
  };
}

