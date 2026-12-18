import { ROUTES } from '../registry/routes';
import { cached, Cached } from './cache';
import {
  CoinGeckoError,
  coingeckoPlan,
  DailyCandle,
  holderCounts,
  poolDailyCandles,
  tokenHolders,
  TokenHolders,
  TopHolder,
  topHolders,
  usdHistory,
  usdPrices,
  WSOL_MINT,
} from './coingecko';
import { PEG_ATTRIBUTION, PEG_BELOW_AT, PEG_WATCH_AT, PegState, poolsOf } from './peg';
import { AccountInfo, PublicKey } from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { connection } from './rates';
import { solDailyUsd } from './sol-history';

/**
 * MARKET RECORD
 * What CoinGecko's market data adds to Hermes's judgement of a route, in plain statistics with their source. Shown in
 * Hermes's own apps only: CoinGecko's terms bar passing its data on, so none of this goes into /v1, the MCP server
 * or webhooks. Kept in memory and read again at least daily (CoinGecko's terms ask for a refresh within 24
 * hours), never stored.
 *
 * - A staking token's record on the market over the last year, from the daily candles of its deepest pool against SOL
 *   (GeckoTerminal's onchain data through CoinGecko). A staking token's value in SOL only rises (barring slashing), so
 *   the furthest a close fell under the token's own earlier high is a floor on how far it traded under its value. The
 *   same candles say what holding it actually earned in SOL over the year, beside today's APY.
 * - Who holds a staking token: how many wallets and how that changed in 30 days, the largest ten with CoinGecko's names
 *   for them, and how much of the supply sits in accounts no key controls (pools, vaults, lending reserves), read on
 *   chain by Hermes.
 * - USDC and USDT against $1, now and their worst hour in 90 days: Hermes's USDC routes pay in the stablecoin, so a
 *   stablecoin trading under $1 is a loss no APY makes up.
 *
 * Coin-level price history in SOL swung ±22% in a day on CoinGecko from Dec 2025 to Jun 2026 (a feed artefact, not
 * trades), so the record reads a real pool's trades, never the coin chart.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// A pool trading less than this a day prices the token from few trades, so its record is shown with that caveat
export const THIN_POOL_USD = 25_000;
// The candles read: a year and a day, so the record spans a full year
const RECORD_DAYS = 367;

export interface RecordPoint {
  at: string; // the day (UTC)
  close: number; // price in SOL at the day's close
  dip: number; // close against the highest close before it, minus one: 0 at a new high, negative under it
}

export interface StakingRecord {
  routeId: string;
  symbol: string;
  pool: { address: string; name: string; dex: string; liquidityUsd: number; volume24hUsd: number; thin: boolean };
  from: string; // the first day read
  days: number; // daily closes read
  worstDip: number; // the furthest a close fell under the token's own earlier high (negative)
  worstAt: string | null;
  daysUnder1pct: number; // closes 1% or more under the earlier high
  dipNow: number; // today's close against the highest before it
  earned: { days: number; change: number; yearly: number } | null; // what holding it earned in SOL over the span, and that a year
  points: RecordPoint[]; // a close a day, for the chart
  // SOL's price in USD at the first and last close read, from CoinGecko's daily prices: what the year's SOL was worth
  // in dollars then and now, so the app can show what holding the token did in dollars beside holding SOL
  solUsd: { then: { at: string; usd: number }; now: { at: string; usd: number } } | null;
}

export interface StablePeg {
  symbol: 'USDC' | 'USDT' | 'JupUSD';
  price: number | null; // USD
  gap: number | null; // price - 1
  state: PegState;
  updatedAt: string | null;
  worst90d: { gap: number; at: string } | null; // the furthest an hourly price strayed from $1 in 90 days
}

export interface Reading<T> {
  data: T | null;
  note: string | null; // why it is missing
}

function why(error: unknown, what: string): string {
  if (coingeckoPlan() === 'keyless' || (error instanceof CoinGeckoError && (error.status === 401 || error.status === 403))) {
    return `${what} needs Hermes's CoinGecko key, which isn't set yet.`;
  }
  if (error instanceof CoinGeckoError && error.status === 429) return `CoinGecko is limiting requests. ${what} will be back shortly.`;
  return `${what} didn't load from CoinGecko. Try again shortly.`;
}

// A cache that also remembers why its last read failed, so the app can say so
function reading<T>(name: string, fetcher: () => Promise<T>, ttlMs: number): { cache: Cached<T>; lastError: () => unknown } {
  let lastError: unknown = null;
  const cache = cached(
    name,
    async () => {
      try {
        const value = await fetcher();
        lastError = null;
        return value;
      } catch (error) {
        lastError = error;
        throw error;
      }
    },
    // Read again within the day, as CoinGecko's terms ask; a failed read is tried again after 10 minutes
    { ttlMs, maxStaleMs: 20 * HOUR, retryAfterMs: 10 * MINUTE }
  );
  return { cache, lastError: () => lastError };
}

async function read<T>(entry: { cache: Cached<T>; lastError: () => unknown }, what: string): Promise<Reading<T>> {
  const data = (await entry.cache.get()) ?? entry.cache.peek() ?? null;
  return { data, note: data === null ? why(entry.lastError(), what) : null };
}

function stakingConfig(routeId: string) {
  return ROUTES.find((route) => route.id === routeId && route.category === 'liquid-staking' && route.receipt);
}

/**
 * The statistics from a token's daily closes in SOL, oldest first
 */
export function recordFromCandles(candles: DailyCandle[], now = Date.now()): Omit<StakingRecord, 'routeId' | 'symbol' | 'pool' | 'solUsd'> | null {
  const closes = candles.filter((c) => c.close > 0 && c.at <= now).slice(-366);
  if (closes.length < 30) return null;
  let high = 0;
  let worstDip = 0;
  let worstAt: string | null = null;
  let daysUnder1pct = 0;
  const points: RecordPoint[] = closes.map((candle) => {
    // The first close sets the high: the token's value before it is unknown, so its dip is 0
    const dip = high > 0 ? Math.min(0, candle.close / high - 1) : 0;
    high = Math.max(high, candle.close);
    const at = new Date(candle.at).toISOString().slice(0, 10);
    if (dip < worstDip) {
      worstDip = dip;
      worstAt = at;
    }
    if (dip <= PEG_BELOW_AT) daysUnder1pct++;
    return { at, close: candle.close, dip };
  });
  const first = closes[0];
  const last = closes[closes.length - 1];
  const spanDays = Math.round((last.at - first.at) / DAY);
  const change = last.close / first.close - 1;
  return {
    from: points[0].at,
    days: closes.length,
    worstDip,
    worstAt,
    daysUnder1pct,
    dipNow: points[points.length - 1].dip,
    earned: spanDays >= 30 ? { days: spanDays, change, yearly: Math.pow(1 + change, 365 / spanDays) - 1 } : null,
    points,
  };
}

/**
 * SOL's price at the close of a record's day (the day's start plus a day, or now for today's candle), from the daily
 * prices nearest it: null when none falls within two days
 */
export function solUsdAtClose(history: { at: number; price: number }[], day: string, now = Date.now()): { at: string; usd: number } | null {
  const close = Math.min(Date.parse(`${day}T00:00:00Z`) + DAY, now);
  let best: { at: number; price: number } | null = null;
  for (const point of history) {
    if (!best || Math.abs(point.at - close) < Math.abs(best.at - close)) best = point;
  }
  if (!best || Math.abs(best.at - close) > 2 * DAY) return null;
  return { at: new Date(best.at).toISOString(), usd: best.price };
}

const records = new Map<string, ReturnType<typeof reading<Omit<StakingRecord, 'solUsd'> | null>>>();
export interface HolderRow {
  rank: number;
  name: string | null; // CoinGecko's name for it, e.g. an exchange or a protocol
  owner: string; // the wallet or program account that owns the tokens
  kind: 'program' | 'wallet' | null; // program: no private key; wallet: has one; null: the chain didn't answer
  share: number | null; // of the supply
  amount: number | null;
}

export interface HolderTrend {
  days: number;
  from: { at: string; count: number };
  to: { at: string; count: number };
  change: number; // to / from - 1
  points: { at: string; count: number }[];
}

export interface WhoHolds extends TokenHolders {
  top: HolderRow[] | null; // the largest 10; null when CoinGecko's top holders aren't available
  topUpdatedAt: string | null;
  programShare: number | null; // the supply the largest 10 keep in accounts no key controls
  trend: HolderTrend | null; // holder count over the last 30 days
}

const holders = new Map<string, ReturnType<typeof reading<WhoHolds | null>>>();

function recordEntry(routeId: string) {
  let entry = records.get(routeId);
  if (!entry) {
    entry = reading(
      `Market record from CoinGecko (${routeId})`,
      async () => {
        const config = stakingConfig(routeId);
        if (!config) return null;
        const mint = config.receipt!.mint;
        // The deepest pool that pairs the token with SOL: the price people pay in SOL, with no USD in between
        // The shared pools cache, kept 30 minutes. No answer at all is a failed read, so the last record stays.
        const pools = await poolsOf(mint).get();
        if (!pools) throw new Error(`no pools for ${config.receipt!.symbol}`);
        const pool = pools.find((p) => p.pairedWith === WSOL_MINT);
        if (!pool) return null;
        const record = recordFromCandles(await poolDailyCandles(pool.address, mint, RECORD_DAYS));
        if (!record) return null;
        return {
          routeId,
          symbol: config.receipt!.symbol,
          pool: {
            address: pool.address,
            name: pool.name,
            dex: pool.dex,
            liquidityUsd: pool.liquidityUsd,
            volume24hUsd: pool.volume24hUsd,
            thin: pool.volume24hUsd < THIN_POOL_USD,
          },
          ...record,
        };
      },
      6 * HOUR
    );
    records.set(routeId, entry);
  }
  return entry;
}

// A token account's layout: the mint in bytes 0 to 32, its owner in 32 to 64 (the same for Token-2022)
const TOKEN_PROGRAMS = new Set([TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58()]);

/**
 * Who each of the largest holders is. CoinGecko may give the wallet or its token account, so Hermes reads the accounts
 * on chain and takes a token account's owner. An owner off the ed25519 curve has no private key: only a program can move
 * its tokens (a pool, a vault, a lending reserve, a bridge), so it is not a person. One on the curve is a wallet with a
 * key: a person, a fund or an exchange.
 */
export async function holderRows(mint: string, top: TopHolder[]): Promise<HolderRow[]> {
  let infos: (AccountInfo<Buffer> | null)[] = [];
  try {
    infos = await connection.getMultipleAccountsInfo(top.map((h) => new PublicKey(h.address)));
  } catch {
    infos = [];
  }
  return top.map((holder, i) => {
    let owner = holder.address;
    const info = infos[i];
    if (info && TOKEN_PROGRAMS.has(info.owner.toBase58()) && info.data.length >= 64) {
      const accountMint = new PublicKey(info.data.subarray(0, 32)).toBase58();
      if (accountMint === mint) owner = new PublicKey(info.data.subarray(32, 64)).toBase58();
    }
    let kind: HolderRow['kind'] = null;
    // Without the chain's answer Hermes can't tell a token account from its owner, so it judges nothing
    if (infos.length) {
      try {
        kind = PublicKey.isOnCurve(new PublicKey(owner).toBytes()) ? 'wallet' : 'program';
      } catch {
        kind = null;
      }
    }
    return { rank: holder.rank, name: holder.label, owner, kind, share: holder.share, amount: holder.amount };
  });
}

export function holderTrend(points: { at: number; count: number }[]): HolderTrend | null {
  if (points.length < 2) return null;
  const from = points[0];
  const to = points[points.length - 1];
  const days = Math.round((to.at - from.at) / DAY);
  if (days < 1) return null;
  return {
    days,
    from: { at: new Date(from.at).toISOString(), count: from.count },
    to: { at: new Date(to.at).toISOString(), count: to.count },
    change: to.count / from.count - 1,
    points: points.map((p) => ({ at: new Date(p.at).toISOString(), count: p.count })),
  };
}

function holdersEntry(routeId: string) {
  let entry = holders.get(routeId);
  if (!entry) {
    entry = reading(
      `Token holders from CoinGecko (${routeId})`,
      async (): Promise<WhoHolds | null> => {
        const config = stakingConfig(routeId);
        if (!config) return null;
        const mint = config.receipt!.mint;
        // The count comes from the token's info; the largest holders and the 30 days need CoinGecko's Analyst plan,
        // so each is left out on its own when CoinGecko refuses it
        const [info, top, counts] = await Promise.all([
          tokenHolders(mint),
          topHolders(mint, 10).catch(() => null),
          holderCounts(mint).catch(() => null),
        ]);
        if (!info) return null;
        const rows = top?.holders.length ? await holderRows(mint, top.holders) : null;
        const programShare =
          rows && rows.every((r) => r.kind !== null && r.share !== null)
            ? rows.filter((r) => r.kind === 'program').reduce((sum, r) => sum + (r.share ?? 0), 0)
            : null;
        return {
          ...info,
          top: rows,
          topUpdatedAt: top?.updatedAt ?? null,
          programShare,
          trend: counts ? holderTrend(counts) : null,
        };
      },
      6 * HOUR
    );
    holders.set(routeId, entry);
  }
  return entry;
}

export interface MarketRecord {
  routeId: string;
  record: StakingRecord | null;
  recordNote: string | null;
  holders: WhoHolds | null;
  holdersNote: string | null;
  attribution: typeof PEG_ATTRIBUTION;
  onchainAttribution: { text: string; url: string };
}

export const ONCHAIN_ATTRIBUTION = {
  text: 'On-chain data provided by GeckoTerminal',
  url: 'https://www.geckoterminal.com/?utm_source=hermes&utm_medium=referral',
} as const;

/**
 * A staking token's year on the market and who holds it. Null for a route that isn't a staking token.
 */
export async function marketRecord(routeId: string): Promise<MarketRecord | null> {
  const id = routeId.toLowerCase();
  if (!stakingConfig(id)) return null;
  const [record, held, sol] = await Promise.all([
    read(recordEntry(id), 'The market record'),
    read(holdersEntry(id), 'The holder count'),
    solDailyUsd(),
  ]);
  let solUsd: StakingRecord['solUsd'] = null;
  if (record.data && sol?.length) {
    const points = record.data.points;
    const then = solUsdAtClose(sol, points[0].at);
    const now = solUsdAtClose(sol, points[points.length - 1].at);
    solUsd = then && now ? { then, now } : null;
  }
  return {
    routeId: id,
    record: record.data ? { ...record.data, solUsd } : null,
    recordNote: record.data ? null : (record.note ?? 'No pool trades this token against SOL deeply enough to read a record.'),
    holders: held.data,
    holdersNote: held.data ? null : held.note,
    attribution: PEG_ATTRIBUTION,
    onchainAttribution: ONCHAIN_ATTRIBUTION,
  };
}

// ---- Stablecoins ----

// USDC and JupUSD: Hermes offers no USDT route (registry/routes.ts, owner's call, 12 Dec 2026). JupUSD's peg is the
// main risk of its Jupiter Lend route, so it is read the same way.
const STABLES: { symbol: StablePeg['symbol']; id: string }[] = [
  { symbol: 'USDC', id: 'usd-coin' },
  { symbol: 'JupUSD', id: 'jupusd' },
];

export function stableState(gap: number | null): PegState {
  if (gap === null || !Number.isFinite(gap)) return 'unknown';
  if (gap <= PEG_BELOW_AT) return 'below';
  if (gap <= PEG_WATCH_AT) return 'watch';
  if (gap >= -PEG_WATCH_AT) return 'above';
  return 'at-value';
}

const stableNow = reading('Stablecoin prices from CoinGecko', () => usdPrices(STABLES.map((s) => s.id)), MINUTE);
const stableHistory = new Map(
  STABLES.map((s) => [s.id, reading(`Stablecoin history from CoinGecko (${s.symbol})`, () => usdHistory(s.id, 90), 6 * HOUR)])
);

export interface StableList {
  stables: StablePeg[];
  note: string | null;
  thresholds: { watch: number; below: number };
  attribution: typeof PEG_ATTRIBUTION;
  checkedAt: string;
}

/**
 * Each stablecoin a route takes in, against $1: now, and the furthest an hourly price strayed in 90 days
 */
export async function stablePegs(): Promise<StableList> {
  const now = await read(stableNow, 'Stablecoin prices');
  const stables = await Promise.all(
    STABLES.map(async ({ symbol, id }) => {
      const price = now.data?.get(id) ?? null;
      const history = await read(stableHistory.get(id)!, 'Stablecoin history');
      let worst: StablePeg['worst90d'] = null;
      for (const point of history.data ?? []) {
        const gap = point.price - 1;
        if (!worst || Math.abs(gap) > Math.abs(worst.gap)) worst = { gap, at: new Date(point.at).toISOString() };
      }
      const gap = price ? price.usd - 1 : null;
      return {
        symbol,
        price: price?.usd ?? null,
        gap,
        state: stableState(gap),
        updatedAt: price?.updatedAt ? new Date(price.updatedAt).toISOString() : null,
        worst90d: worst,
      };
    })
  );
  return {
    stables,
    note: now.note,
    thresholds: { watch: PEG_WATCH_AT, below: PEG_BELOW_AT },
    attribution: PEG_ATTRIBUTION,
    checkedAt: new Date().toISOString(),
  };
}
