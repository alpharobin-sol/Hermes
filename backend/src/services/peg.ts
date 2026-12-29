import { HERMES_ROUTES, RouteConfig } from '../registry/routes';
import { cached, Cached } from './cache';
import { CoinGeckoError, coingeckoPlan, OnchainPool, priceHistoryInSol, tokenPools, tokenPricesInSol, TokenPrice } from './coingecko';
import { HISTORY_BINS, HistoryRange, tokenValueSeries } from './history';
import { livePrice } from './peg-stream';
import { getRate } from './rates';
import { getYieldRoutes, YieldRoute } from './yields';

/**
 * THE PEG CHECK
 * Does a staking token trade at what it is worth? Each token has a value Hermes reads on chain (SOL per token in its
 * stake pool) and a market price (what people pay for it, from CoinGecko). The gap between them is what a holder
 * loses, or gains, selling instead of waiting out an unstake. A token trading well below its value is the first sign
 * of a depeg, a run on the pool or thin liquidity, so Hermes puts the two side by side, now and over time, with the
 * DEX pools a holder would exit through.
 *
 * - Value: Hermes's own read of each stake pool (services/rates.ts), and its history from Hermes's database.
 * - Market price, its history and the pools: CoinGecko (services/coingecko.ts), credited wherever they show.
 * - The exit cost beside them is Hermes's own Jupiter quote for selling 10 tokens (services/exit-cost.ts).
 */

export const PEG_WATCH_AT = -0.005; // 0.5% under value: worth a look (staking tokens usually sit within 0.3%)
export const PEG_BELOW_AT = -0.01; // 1% under: the line Hermes's alerts call a depeg
export const PEG_ABOVE_AT = 0.005; // 0.5% over: buying costs more than the token is worth
// A market price CoinGecko hasn't updated in this long says no one trades the token, not what it is worth (on 8 Dec
// 2026 dSOL's last price was 50 days old, 74% over its value), so Hermes shows its age and judges no gap from it
export const PEG_STALE_AFTER_MS = 6 * 60 * 60 * 1000;

export type PegState = 'at-value' | 'watch' | 'below' | 'above' | 'stale' | 'unknown';

// CoinGecko's attribution guide: a linked credit close to the data
// The credit follows the source in use: CoinGecko's with a key and MARKET_DATA=coingecko, else the free ones
export const PEG_ATTRIBUTION = {
  get text(): string {
    return coingeckoPlan() === 'free' ? 'Market data from Pyth, Jupiter and GeckoTerminal' : 'Powered by CoinGecko API';
  },
  get url(): string {
    return coingeckoPlan() === 'free'
      ? 'https://www.geckoterminal.com'
      : 'https://www.coingecko.com/en/api/?utm_source=hermes&utm_medium=referral';
  },
};

export interface PegToken {
  id: string; // the Hermes route
  name: string; // the protocol's route name, e.g. Jito
  symbol: string; // e.g. JitoSOL
  mint: string;
  value: number | null; // SOL per token in its stake pool, read on chain by Hermes
  market: number | null; // what one token trades at, in SOL (CoinGecko)
  marketUsd: number | null;
  marketAt: string | null; // when CoinGecko last updated the price
  marketStale: boolean; // not updated in PEG_STALE_AFTER_MS: almost no one trades it
  gap: number | null; // market / value - 1: negative trades under value. Null while the price is stale.
  state: PegState;
  exitCost: number | null; // Hermes's Jupiter sale of 10 tokens against their value
  apy: number;
  safety: number | null;
  topRated: boolean;
}

export interface PegPool {
  address: string;
  name: string;
  dex: string;
  liquidityUsd: number;
  volume24hUsd: number | null; // null: no figure
  priceSol: number | null;
  gap: number | null; // this pool's price against the token's value
  traded: boolean | null; // any volume in the last 24 hours (null: no figure): without it the price is the last trade's, however old
  pairedWith: string; // mint of the other token
}

export interface PegPoint {
  at: string; // the bin's start
  market: number | null;
  value: number | null;
  gap: number | null;
}

export interface PegDetail extends PegToken {
  pools: PegPool[] | null;
  poolsNote: string | null; // why pools are missing
  history: { days: HistoryRange; bin: string; points: PegPoint[]; note: string | null };
}

export interface PegList {
  tokens: PegToken[];
  thresholds: { watch: number; below: number; above: number; staleAfterHours: number };
  marketNote: string | null; // why market prices are missing
  attribution: typeof PEG_ATTRIBUTION;
  checkedAt: string;
}

const MINUTE = 60_000;

export function stakingRoutes(): RouteConfig[] {
  return HERMES_ROUTES.filter((route) => route.category === 'liquid-staking' && route.receipt);
}

const prices: Cached<Map<string, TokenPrice>> = cached(
  'Staking token prices from CoinGecko',
  () => tokenPricesInSol(stakingRoutes().map((route) => route.receipt!.mint)),
  // Keyless, CoinGecko allows a few calls a minute from a shared address, so ask less often
  { ttlMs: coingeckoPlan() === 'demo' ? 5 * MINUTE : MINUTE, maxStaleMs: 30 * MINUTE, retryAfterMs: MINUTE }
);

const poolCaches = new Map<string, Cached<OnchainPool[]>>();
// Shared with the market check's exit liquidity watch (services/market-check.ts), so a token's pools are read once
export function poolsOf(mint: string): Cached<OnchainPool[]> {
  let entry = poolCaches.get(mint);
  if (!entry) {
    entry = cached(`DEX pools from CoinGecko (${mint.slice(0, 4)})`, () => tokenPools(mint), {
      ttlMs: 30 * MINUTE,
      maxStaleMs: 2 * 60 * MINUTE,
      retryAfterMs: 2 * MINUTE,
    });
    poolCaches.set(mint, entry);
  }
  return entry;
}

const historyCaches = new Map<string, Cached<{ at: number; price: number }[]>>();
function priceHistoryOf(mint: string, days: HistoryRange): Cached<{ at: number; price: number }[]> {
  const key = `${mint}:${days}`;
  let entry = historyCaches.get(key);
  if (!entry) {
    entry = cached(`Price history from CoinGecko (${mint.slice(0, 4)}, ${days}d)`, () => priceHistoryInSol(mint, days), {
      ttlMs: 60 * MINUTE,
      maxStaleMs: 6 * 60 * MINUTE,
      retryAfterMs: 2 * MINUTE,
    });
    historyCaches.set(key, entry);
  }
  return entry;
}

export function pegState(gap: number | null): PegState {
  if (gap === null || !Number.isFinite(gap)) return 'unknown';
  if (gap <= PEG_BELOW_AT) return 'below';
  if (gap <= PEG_WATCH_AT) return 'watch';
  if (gap >= PEG_ABOVE_AT) return 'above';
  return 'at-value';
}

const gapOf = (market: number | null, value: number | null) => (market && value ? market / value - 1 : null);

async function tokenRow(config: RouteConfig, row: YieldRoute | undefined, price: TokenPrice | undefined): Promise<PegToken> {
  const value = (await getRate(config.source))?.tokenValue ?? null;
  const market = price?.sol ?? null;
  const marketStale = !!price?.updatedAt && Date.now() - price.updatedAt > PEG_STALE_AFTER_MS;
  const gap = marketStale ? null : gapOf(market, value);
  return {
    id: config.id,
    name: config.name,
    symbol: config.receipt!.symbol,
    mint: config.receipt!.mint,
    value,
    market,
    marketUsd: price?.usd ?? null,
    marketAt: price?.updatedAt ? new Date(price.updatedAt).toISOString() : null,
    marketStale,
    gap,
    state: marketStale ? 'stale' : pegState(gap),
    exitCost: row?.exitCost ?? null,
    apy: row?.apy ?? 0,
    safety: row?.safety?.score ?? null,
    topRated: row?.topRated ?? false,
  };
}

async function listedStaking(): Promise<{ config: RouteConfig; row: YieldRoute }[]> {
  // The routes the site lists today (live rate, not delisted, not hidden as an outlier), in the app's order
  const rows = await getYieldRoutes('SOL');
  const byId = new Map(stakingRoutes().map((config) => [config.id, config]));
  return rows
    .filter((row) => byId.has(row.id))
    .sort((a, b) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy)
    .map((row) => ({ config: byId.get(row.id)!, row }));
}

function why(error: unknown, what: string): string {
  if (error instanceof CoinGeckoError && (error.status === 401 || error.status === 403)) {
    return `${what} isn't available right now.`;
  }
  if (error instanceof CoinGeckoError && error.status === 429) return `The market data source is limiting requests. ${what} will be back shortly.`;
  return `${what} didn't load. Try again shortly.`;
}

/**
 * Every listed staking token: its value, its market price and the gap between them
 */
export async function pegList(): Promise<PegList> {
  const listed = await listedStaking();
  let priceMap = new Map<string, TokenPrice>();
  let marketNote: string | null = null;
  try {
    priceMap = (await prices.get()) ?? prices.peek() ?? new Map();
    if (!priceMap.size) marketNote = 'Market prices didn\'t load. Try again shortly.';
  } catch (error) {
    marketNote = why(error, 'Market prices');
  }
  const tokens = await Promise.all(listed.map(({ config, row }) => tokenRow(config, row, priceMap.get(config.receipt!.mint))));
  return {
    tokens,
    thresholds: { watch: PEG_WATCH_AT, below: PEG_BELOW_AT, above: PEG_ABOVE_AT, staleAfterHours: PEG_STALE_AFTER_MS / 3_600_000 },
    marketNote,
    attribution: PEG_ATTRIBUTION,
    checkedAt: new Date().toISOString(),
  };
}

export interface LivePeg {
  id: string;
  symbol: string;
  value: number | null;
  market: number | null;
  marketUsd: number | null;
  marketAt: string | null;
  marketStale: boolean;
  gap: number | null;
  state: PegState;
  // stream: CoinGecko's price stream, about every 10 seconds while someone watches (services/peg-stream.ts);
  // minute: CoinGecko's REST price, every minute, while the stream is off, starting or paused
  source: 'stream' | 'minute';
}

/**
 * One staking token's market price against its value, live where CoinGecko's stream has it. Asking keeps the token on
 * the stream for 90 seconds; until its first price arrives, the minute price answers.
 */
export async function livePeg(routeId: string): Promise<LivePeg | null> {
  const listed = await listedStaking();
  const found = listed.find(({ config }) => config.id === routeId.toLowerCase());
  if (!found) return null;
  const { config } = found;
  const mint = config.receipt!.mint;
  const live = await livePrice(mint);
  if (live && Date.now() - live.at <= PEG_STALE_AFTER_MS) {
    const value = (await getRate(config.source))?.tokenValue ?? null;
    const gap = gapOf(live.sol, value);
    return {
      id: config.id,
      symbol: config.receipt!.symbol,
      value,
      market: live.sol,
      marketUsd: live.usd,
      marketAt: new Date(live.at).toISOString(),
      marketStale: false,
      gap,
      state: pegState(gap),
      source: 'stream',
    };
  }
  let price: TokenPrice | undefined;
  try {
    price = ((await prices.get()) ?? prices.peek())?.get(mint);
  } catch {
    price = prices.peek()?.get(mint);
  }
  const row = await tokenRow(config, undefined, price);
  const { id, symbol, value, market, marketUsd, marketAt, marketStale, gap, state } = row;
  return { id, symbol, value, market, marketUsd, marketAt, marketStale, gap, state, source: 'minute' };
}

const binStart = (at: number, binMs: number) => Math.floor(at / binMs) * binMs;
const BIN_MS: Record<HistoryRange, number> = { 7: 60 * MINUTE, 30: 6 * 60 * MINUTE, 90: 24 * 60 * MINUTE };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * One staking token in full: value, market price, the gap, the DEX pools it trades in, and both over time
 */
export async function pegDetail(routeId: string, days: HistoryRange): Promise<PegDetail | null> {
  const listed = await listedStaking();
  const found = listed.find(({ config }) => config.id === routeId.toLowerCase());
  if (!found) return null;
  const { config, row } = found;
  const mint = config.receipt!.mint;

  const [list, poolsRead, marketHistory, valueHistory] = await Promise.all([
    pegList(),
    (async () => {
      try {
        return { pools: (await poolsOf(mint).get()) ?? poolsOf(mint).peek() ?? [], note: null };
      } catch (error) {
        const stale = poolsOf(mint).peek();
        return stale ? { pools: stale, note: null } : { pools: null, note: why(error, 'DEX pools') };
      }
    })(),
    (async () => {
      try {
        return { points: (await priceHistoryOf(mint, days).get()) ?? priceHistoryOf(mint, days).peek() ?? [], note: null };
      } catch (error) {
        const stale = priceHistoryOf(mint, days).peek();
        return stale ? { points: stale, note: null } : { points: [], note: why(error, 'Price history') };
      }
    })(),
    tokenValueSeries(config.id, days),
  ]);

  const token = list.tokens.find((t) => t.id === config.id) ?? (await tokenRow(config, row, undefined));
  const value = token.value;

  // Both series into the same bins (an hour, 6 hours or a day), the median of each
  const binMs = BIN_MS[days];
  const markets = new Map<number, number[]>();
  for (const point of marketHistory.points) {
    const at = binStart(point.at, binMs);
    markets.set(at, [...(markets.get(at) ?? []), point.price]);
  }
  const values = new Map<number, number>();
  for (const point of valueHistory ?? []) values.set(binStart(point.at, binMs), point.value);
  const bins = [...new Set([...markets.keys(), ...values.keys()])].sort((a, b) => a - b);
  const points: PegPoint[] = bins.map((at) => {
    const market = markets.has(at) ? median(markets.get(at)!) : null;
    const binValue = values.get(at) ?? null;
    return { at: new Date(at).toISOString(), market, value: binValue, gap: gapOf(market, binValue) };
  });
  const notes = [
    marketHistory.note,
    valueHistory === null ? "Hermes's own record of the token's value isn't reachable right now." : null,
  ].filter(Boolean);

  return {
    ...token,
    pools: poolsRead.pools
      ? poolsRead.pools
          .slice(0, 6)
          .map((pool) => ({ ...pool, gap: gapOf(pool.priceSol, value), traded: pool.volume24hUsd === null ? null : pool.volume24hUsd > 0 }))
      : null,
    poolsNote: poolsRead.note,
    history: { days, bin: HISTORY_BINS[days], points, note: notes.length ? notes.join(' ') : null },
  };
}
