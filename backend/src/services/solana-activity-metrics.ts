import type { AssetObservation, CoinMarket, DayCandle, PoolObservation, TokenMeta } from './solana-activity-normalize';

/**
 * SOLANA ACTIVITY: what Hermes calculates from CoinGecko's observations.
 *
 * Pure functions over Hermes's tracked dataset. CoinGecko supplies the observations (liquidity, volume, prices,
 * transaction counts, daily candles); every number here is Hermes's own, with its formula beside it, and none of it is
 * passed off as CoinGecko's. A value Hermes can't work out is null with a reason, never zero. No ratio divides by zero.
 */

export type Window = '24h' | '7d' | '30d';
export const WINDOWS: Window[] = ['24h', '7d', '30d'];
export const WINDOW_DAYS: Record<Window, number> = { '24h': 1, '7d': 7, '30d': 30 };

export const DAY_MS = 24 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
export const startOfDay = (at: number) => Math.floor(at / DAY_MS) * DAY_MS;

// A change is shown only when the earlier period traded at least this much, so a pool that went from $50 to $5,000
// doesn't top the list at +9,900%
export const GROWTH_FLOOR_USD: Record<Window, number> = { '24h': 25_000, '7d': 100_000, '30d': 250_000 };

export interface Reading {
  at: number;
  round: number; // the observation round that took it
  usd: number;
}

export interface CandleSet {
  candles: DayCandle[]; // oldest first
  fetchedAt: number;
}

/** One tracked pool as the metrics see it */
export interface PoolView {
  obs: PoolObservation;
  firstSeenAt: number; // when Hermes first saw the pool
  sources: string[]; // why it is tracked
  candles: CandleSet | null;
  readings: Reading[]; // Hermes's own liquidity readings, oldest first, the last 25 hours
}

export const ratio = (part: number | null, whole: number | null): number | null =>
  part === null || whole === null || !Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0 ? null : part / whole;

/** Percent change from `before` to `now`, null when either is missing or `before` isn't positive */
export const changePct = (now: number | null, before: number | null): number | null => {
  const r = ratio(now, before);
  return r === null ? null : (r - 1) * 100;
};

// ---- Volume over a window ----

export interface WindowVolume {
  usd: number | null;
  previousUsd: number | null; // the period before, the same length
  changePct: number | null;
  basis: 'rolling-24h' | 'full-days';
  asOf: number | null; // for full days: the UTC day the window ends before (the candles' read day)
  complete: boolean; // every day of both periods is covered
}

/**
 * Sum of `days` full UTC days ending the day before `endDay`. A day with no candle counts as zero when the pool already
 * existed (CoinGecko leaves out a day with no trades), and as unknown before it existed.
 */
function sumDays(candles: DayCandle[], endDay: number, days: number, createdAt: number | null): { usd: number; known: boolean } {
  const byDay = new Map(candles.map((candle) => [candle.day, candle.volumeUsd]));
  const firstCandle = candles.length ? candles[0].day : Infinity;
  const existedFrom = Math.min(createdAt === null ? Infinity : startOfDay(createdAt), firstCandle);
  let usd = 0;
  let known = true;
  for (let i = 1; i <= days; i++) {
    const day = endDay - i * DAY_MS;
    const value = byDay.get(day);
    if (value !== undefined) usd += value;
    else if (day < existedFrom) known = false;
  }
  return { usd, known };
}

/**
 * Volume over a window.
 * - 24h: CoinGecko's rolling 24-hour volume. Its change compares the last full UTC day with the day before it, from the
 *   daily candles, since CoinGecko gives no earlier rolling figure.
 * - 7d and 30d: the sum of the last 7 or 30 full UTC days of daily candles, against the 7 or 30 days before.
 * The change needs both periods covered and the earlier one above the growth floor.
 */
export function windowVolume(view: Pick<PoolView, 'obs' | 'candles'>, window: Window): WindowVolume {
  const days = WINDOW_DAYS[window];
  const set = view.candles;
  const endDay = set ? startOfDay(set.fetchedAt) : null;
  let current: { usd: number; known: boolean } | null = null;
  let previous: { usd: number; known: boolean } | null = null;
  if (set && endDay !== null) {
    current = sumDays(set.candles, endDay, days, view.obs.createdAt);
    previous = sumDays(set.candles, endDay - days * DAY_MS, days, view.obs.createdAt);
  }
  const complete = Boolean(current?.known && previous?.known);
  const change = complete && previous!.usd >= GROWTH_FLOOR_USD[window] ? changePct(current!.usd, previous!.usd) : null;
  if (window === '24h') {
    return { usd: view.obs.volumeUsd.h24, previousUsd: complete ? previous!.usd : null, changePct: change, basis: 'rolling-24h', asOf: endDay, complete };
  }
  return {
    usd: current?.known ? current.usd : null,
    previousUsd: previous?.known ? previous.usd : null,
    changePct: change,
    basis: 'full-days',
    asOf: endDay,
    complete,
  };
}

// ---- Liquidity change ----

/**
 * Liquidity now against Hermes's own reading closest to 24 hours earlier (within 90 minutes of it). CoinGecko gives no
 * liquidity history, and Hermes keeps its readings in memory for 25 hours, so this needs the API to have run that long.
 */
export function liquidityThen(readings: Reading[], now: number, ago = DAY_MS, tolerance = 90 * 60 * 1000): Reading | null {
  const target = now - ago;
  let best: Reading | null = null;
  for (const reading of readings) {
    const gap = Math.abs(reading.at - target);
    if (gap <= tolerance && (!best || gap < Math.abs(best.at - target))) best = reading;
  }
  return best;
}

// ---- Pool metrics ----

export interface PoolMetrics {
  volume: WindowVolume;
  liquidityChange24hPct: number | null;
  dailyTurnover: number | null; // average daily volume over the window ÷ liquidity now
  activityTrendPct: number | null; // transactions in the last 6 hours × 4 against the last 24 hours
  buyShare24h: number | null; // buys ÷ (buys + sells), last 24 hours
  transactions24h: number | null;
  ageDays: number | null; // since CoinGecko's pool_created_at
}

export function poolMetrics(view: PoolView, window: Window, now: number): PoolMetrics {
  const volume = windowVolume(view, window);
  const then = liquidityThen(view.readings, now);
  const tx24 = view.obs.tx24h ? view.obs.tx24h.buys + view.obs.tx24h.sells : null;
  const tx6 = view.obs.tx6h ? view.obs.tx6h.buys + view.obs.tx6h.sells : null;
  const trend = tx6 !== null && tx24 !== null ? ratio(tx6 * 4, tx24) : null;
  return {
    volume,
    liquidityChange24hPct: then ? changePct(view.obs.liquidityUsd, then.usd) : null,
    dailyTurnover: ratio(volume.usd === null ? null : volume.usd / WINDOW_DAYS[window], view.obs.liquidityUsd),
    activityTrendPct: trend === null ? null : (trend - 1) * 100,
    buyShare24h: view.obs.tx24h ? ratio(view.obs.tx24h.buys, tx24) : null,
    transactions24h: tx24,
    ageDays: view.obs.createdAt === null ? null : Math.max(0, (now - view.obs.createdAt) / DAY_MS),
  };
}

// ---- The dataset ----

export interface Filter {
  dex?: string;
  asset?: string; // a mint: pools with this token on either side
}

export const matches = (view: PoolView, filter: Filter) =>
  (!filter.dex || view.obs.dexId === filter.dex) && (!filter.asset || view.obs.baseMint === filter.asset || view.obs.quoteMint === filter.asset);

// The share of pools a dataset-wide change needs behind it
export const MIN_CHANGE_COVERAGE = 0.5;

export interface Coverage {
  pools: number;
  observed: number; // pools with an observation inside the freshness limit
  withWindow: number; // pools whose window volume is fully covered
  withLiquidityChange: number; // pools with a reading from 24 hours earlier
  confidence: 'high' | 'partial' | 'low' | 'none';
}

export const confidenceOf = (part: number, whole: number): Coverage['confidence'] =>
  whole <= 0 ? 'none' : part / whole >= 0.9 ? 'high' : part / whole >= 0.5 ? 'partial' : 'low';

export interface Overview {
  pools: number;
  assets: number; // distinct tokens in the tracked pools
  dexes: number;
  liquidityUsd: number | null; // sum of every tracked pool's liquidity
  liquidityChange24hPct: number | null; // over the pools with a reading from 24 hours earlier, when half or more have one
  volumeUsd: number | null; // sum of the window volume, pools with one
  volumeChangePct: number | null; // over the pools whose window is fully covered, when they are half the pools or more
  transactions24h: number | null;
  top5LiquidityShare: number | null; // share of tracked liquidity in the 5 largest pools
  dexConcentration: number | null; // Herfindahl index of liquidity by DEX, 0 to 10,000
  coverage: Coverage;
}

const sumOf = (values: (number | null)[]): number | null => {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
};

/** Aggregate change over the items that have both values: Σ now ÷ Σ before − 1 */
function aggregateChange(pairs: { now: number | null; before: number | null }[]): number | null {
  let now = 0;
  let before = 0;
  let any = false;
  for (const pair of pairs) {
    if (pair.now === null || pair.before === null) continue;
    now += pair.now;
    before += pair.before;
    any = true;
  }
  return any ? changePct(now, before) : null;
}

export function herfindahl(shares: number[]): number | null {
  const total = shares.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return null;
  return Math.round(shares.reduce((sum, value) => sum + (value / total) ** 2, 0) * 10_000);
}

export function overview(views: PoolView[], window: Window, now: number): Overview {
  const metrics = views.map((view) => ({ view, m: poolMetrics(view, window, now) }));
  const assets = new Set<string>();
  const byDex = new Map<string, number>();
  for (const { view } of metrics) {
    assets.add(view.obs.baseMint);
    assets.add(view.obs.quoteMint);
    byDex.set(view.obs.dexId, (byDex.get(view.obs.dexId) ?? 0) + view.obs.liquidityUsd);
  }
  const liquidity = sumOf(views.map((view) => view.obs.liquidityUsd));
  const sorted = views.map((view) => view.obs.liquidityUsd).sort((a, b) => b - a);
  const top5 = sorted.slice(0, 5).reduce((sum, value) => sum + value, 0);
  const withThen = metrics.map(({ view }) => ({ now: view.obs.liquidityUsd, before: liquidityThen(view.readings, now)?.usd ?? null }));
  const covered = metrics.filter(({ m }) => m.volume.complete);
  const withLiquidity = withThen.filter((pair) => pair.before !== null).length;
  // A change over too few pools would speak for the dataset without covering it: shown from half the pools
  const enough = (part: number) => views.length > 0 && part / views.length >= MIN_CHANGE_COVERAGE;
  return {
    pools: views.length,
    assets: assets.size,
    dexes: byDex.size,
    liquidityUsd: liquidity,
    liquidityChange24hPct: enough(withLiquidity) ? aggregateChange(withThen) : null,
    volumeUsd: sumOf(metrics.map(({ m }) => m.volume.usd)),
    volumeChangePct: !enough(covered.length)
      ? null
      : window === '24h'
        ? aggregateChange(covered.map(({ view }) => {
            const days = view.candles ? sumFullDays(view.candles, 1) : null;
            return { now: days?.[0] ?? null, before: days?.[1] ?? null };
          }))
        : aggregateChange(covered.map(({ m }) => ({ now: m.volume.usd, before: m.volume.previousUsd }))),
    transactions24h: sumOf(metrics.map(({ m }) => m.transactions24h)),
    top5LiquidityShare: ratio(top5, liquidity),
    dexConcentration: herfindahl([...byDex.values()]),
    coverage: {
      pools: views.length,
      observed: views.length,
      withWindow: covered.length,
      withLiquidityChange: withLiquidity,
      confidence: confidenceOf(covered.length, views.length),
    },
  };
}

/** The last full day and the day before it, for the 24h change: [last, before] */
function sumFullDays(set: CandleSet, days: number): [number, number] | null {
  const endDay = startOfDay(set.fetchedAt);
  const byDay = new Map(set.candles.map((candle) => [candle.day, candle.volumeUsd]));
  let last = 0;
  let before = 0;
  for (let i = 1; i <= days; i++) last += byDay.get(endDay - i * DAY_MS) ?? 0;
  for (let i = days + 1; i <= 2 * days; i++) before += byDay.get(endDay - i * DAY_MS) ?? 0;
  return [last, before];
}

// ---- Breakdowns ----

export interface DexRow {
  dexId: string;
  pools: number;
  liquidityUsd: number;
  liquidityShare: number | null;
  volumeUsd: number | null;
  volumeShare: number | null;
  volumeChangePct: number | null;
}

export function byDex(views: PoolView[], window: Window, now: number): DexRow[] {
  const groups = new Map<string, PoolView[]>();
  for (const view of views) groups.set(view.obs.dexId, [...(groups.get(view.obs.dexId) ?? []), view]);
  const totalLiquidity = views.reduce((sum, view) => sum + view.obs.liquidityUsd, 0);
  const rows = [...groups].map(([dexId, group]) => {
    const o = overview(group, window, now);
    return { dexId, pools: group.length, liquidityUsd: o.liquidityUsd ?? 0, volumeUsd: o.volumeUsd, volumeChangePct: o.volumeChangePct };
  });
  const totalVolume = sumOf(rows.map((row) => row.volumeUsd));
  return rows
    .map((row) => ({ ...row, liquidityShare: ratio(row.liquidityUsd, totalLiquidity), volumeShare: ratio(row.volumeUsd, totalVolume) }))
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}

export interface AssetRow {
  mint: string;
  symbol: string | null;
  name: string | null;
  coinId: string | null;
  pools: number; // tracked pools with this token on either side
  liquidityInPoolsUsd: number; // the whole liquidity of those pools, both sides
  volumeInPoolsUsd: number | null; // the window volume of those pools
  observed: AssetObservation | null; // CoinGecko's token figures, across all its Solana pools
  market: CoinMarket | null; // CoinGecko's price changes, when the token is listed
}

export function byAsset(
  views: PoolView[],
  window: Window,
  tokens: Map<string, TokenMeta>,
  assets: Map<string, AssetObservation>,
  markets: Map<string, CoinMarket>
): AssetRow[] {
  const groups = new Map<string, PoolView[]>();
  for (const view of views) {
    for (const mint of [view.obs.baseMint, view.obs.quoteMint]) groups.set(mint, [...(groups.get(mint) ?? []), view]);
  }
  return [...groups]
    .map(([mint, group]) => {
      const meta = tokens.get(mint);
      const observed = assets.get(mint) ?? null;
      const coinId = meta?.coinId ?? observed?.coinId ?? null;
      return {
        mint,
        symbol: meta?.symbol ?? observed?.symbol ?? null,
        name: meta?.name ?? observed?.name ?? null,
        coinId,
        pools: group.length,
        liquidityInPoolsUsd: group.reduce((sum, view) => sum + view.obs.liquidityUsd, 0),
        volumeInPoolsUsd: sumOf(group.map((view) => windowVolume(view, window).usd)),
        observed,
        market: coinId ? markets.get(coinId) ?? null : null,
      };
    })
    .sort((a, b) => b.liquidityInPoolsUsd - a.liquidityInPoolsUsd);
}

// ---- Series ----

export interface VolumeDay {
  day: number;
  volumeUsd: number;
  pools: number; // pools with a candle that day
}

/** Daily volume across the pools for the last `days` full UTC days before `now`, oldest first */
export function volumeSeries(views: PoolView[], days: number, now: number): VolumeDay[] {
  const end = startOfDay(now);
  const out: VolumeDay[] = [];
  for (let i = days; i >= 1; i--) {
    const day = end - i * DAY_MS;
    let volume = 0;
    let pools = 0;
    for (const view of views) {
      const candle = view.candles?.candles.find((c) => c.day === day);
      if (candle) {
        volume += candle.volumeUsd;
        pools++;
      }
    }
    out.push({ day, volumeUsd: volume, pools });
  }
  return out;
}

export interface LiquidityPoint {
  at: number;
  liquidityUsd: number;
  pools: number; // pools read in that round
}

/** The tracked pools' liquidity at each of Hermes's observation rounds in the last 24 hours, oldest first */
export function liquiditySeries(views: PoolView[], now: number): LiquidityPoint[] {
  const rounds = new Map<number, LiquidityPoint>();
  for (const view of views) {
    for (const reading of view.readings) {
      if (reading.at < now - DAY_MS) continue;
      const point = rounds.get(reading.round) ?? { at: reading.at, liquidityUsd: 0, pools: 0 };
      point.liquidityUsd += reading.usd;
      point.pools++;
      point.at = Math.max(point.at, reading.at);
      rounds.set(reading.round, point);
    }
  }
  const points = [...rounds.values()].sort((a, b) => a.at - b.at);
  // A round that read fewer than 90% of the pools would show as a fall: left out
  const most = Math.max(0, ...points.map((point) => point.pools));
  return points.filter((point) => point.pools >= most * 0.9);
}

// ---- Links: the same pair in more than one pool (most often on different DEXs) ----

export interface Link {
  from: string; // pool address: the pair's deepest pool
  to: string;
  pair: string; // "SOL / USDC"
  weightUsd: number; // the smaller pool's liquidity
}

export function pairLinks(views: PoolView[], tokens: Map<string, TokenMeta>, max = 60): Link[] {
  const pairs = new Map<string, PoolView[]>();
  for (const view of views) {
    const key = [view.obs.baseMint, view.obs.quoteMint].sort().join(':');
    pairs.set(key, [...(pairs.get(key) ?? []), view]);
  }
  const links: Link[] = [];
  for (const group of pairs.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => b.obs.liquidityUsd - a.obs.liquidityUsd);
    const head = sorted[0];
    const label = `${tokens.get(head.obs.baseMint)?.symbol ?? '?'} / ${tokens.get(head.obs.quoteMint)?.symbol ?? '?'}`;
    for (const other of sorted.slice(1)) {
      links.push({ from: head.obs.address, to: other.obs.address, pair: label, weightUsd: other.obs.liquidityUsd });
    }
  }
  return links.sort((a, b) => b.weightUsd - a.weightUsd).slice(0, max);
}
