import { PublicKey } from '@solana/web3.js';
import { getRoute, RouteConfig, HERMES_ROUTES, TOKENS, TokenInfo as RegistryToken } from '../registry/routes';
import { cached, Cached } from './cache';
import {
  AuthorityFlag,
  coinIdsByMint,
  coinTickers,
  CoinGeckoError,
  coingeckoPlan,
  Ticker,
  tokenInfo,
  TokenInfo,
  usdPrices,
  WSOL_MINT,
} from './coingecko';
import { ONCHAIN_ATTRIBUTION } from './market-record';
import { PEG_ATTRIBUTION, PEG_STALE_AFTER_MS, poolsOf, stakingRoutes } from './peg';
import { connection } from './rates';

/**
 * THE MARKET CHECK
 * Three questions before a deposit, answered from CoinGecko's market data beside Hermes's own reads of the chain:
 *
 * - Is the price fair? Every swap Hermes builds is valued at CoinGecko's prices: what leaves the wallet against what
 *   lands. The apps work the gap out from the quote they show and the prices here (`marketPrices`).
 * - Who controls the token? Whether anyone can mint more of it or freeze a holder's account: GeckoTerminal's flags,
 *   and Hermes's own read of the mint account, which says whether that authority is a program address (no private key
 *   can sign for it) or a key, and for a stake pool whether it is the pool's own program.
 * - Can you get out? Where a staking token trades, on exchanges and onchain, with the selling that moves each market's
 *   price 2% (CoinGecko's tickers with depth), beside Hermes's own Jupiter quotes for the same exit.
 *
 * CoinGecko's terms keep this data on Hermes's own pages and apps: it never goes into /v1, MCP, webhooks or
 * the Safety Score (which /v1 serves). It is kept in memory and refreshed within the day.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const MARKET_CHECK_ATTRIBUTION = PEG_ATTRIBUTION;

// ---- Prices for the swap check ----

// The tokens Hermes's swaps touch: the routes' own tokens and the tokens they hold, by mint
function priceableMints(): RegistryToken[] {
  const tokens = new Map<string, RegistryToken>();
  for (const token of Object.values(TOKENS)) tokens.set(token.mint, token);
  for (const route of HERMES_ROUTES) if (route.receipt) tokens.set(route.receipt.mint, route.receipt);
  return [...tokens.values()];
}

export interface MarketPrice {
  symbol: string;
  usd: number;
  updatedAt: string | null;
  stale: boolean; // CoinGecko hasn't updated it in 6 hours: almost no one trades it, so Hermes judges nothing by it
}

const prices: Cached<Map<string, MarketPrice>> = cached(
  'Market check prices from CoinGecko',
  async () => {
    const ids = await coinIdsByMint();
    const tokens = priceableMints();
    // SOL is the native coin: CoinGecko's "solana", not the wrapped token's own listing
    const idOf = (mint: string) => (mint === WSOL_MINT ? 'solana' : ids.get(mint));
    const wanted = tokens.filter((token) => idOf(token.mint));
    const found = await usdPrices([...new Set(wanted.map((token) => idOf(token.mint)!))]);
    const byMint = new Map<string, MarketPrice>();
    for (const token of wanted) {
      const price = found.get(idOf(token.mint)!);
      if (!price) continue;
      byMint.set(token.mint, {
        symbol: token.symbol,
        usd: price.usd,
        updatedAt: price.updatedAt ? new Date(price.updatedAt).toISOString() : null,
        stale: !!price.updatedAt && Date.now() - price.updatedAt > PEG_STALE_AFTER_MS,
      });
    }
    if (!byMint.size) throw new CoinGeckoError('CoinGecko simple/price: no prices for the market check', null);
    return byMint;
  },
  { ttlMs: coingeckoPlan() === 'keyless' ? 5 * MINUTE : MINUTE, maxStaleMs: 15 * MINUTE, retryAfterMs: MINUTE }
);

/**
 * CoinGecko's USD prices for the tokens Hermes's swaps touch. Only registry tokens: nothing else is looked up.
 */
export async function marketPrices(mints: string[]): Promise<Record<string, MarketPrice>> {
  const all = (await prices.get()) ?? prices.peek() ?? new Map<string, MarketPrice>();
  const out: Record<string, MarketPrice> = {};
  for (const mint of mints) {
    const price = all.get(mint);
    if (price) out[mint] = price;
  }
  return out;
}

// ---- Who controls the token ----

export type AuthorityKind = 'none' | 'program' | 'key';

export interface Authority {
  coingecko: AuthorityFlag; // GeckoTerminal's flag
  chain: AuthorityKind | null; // Hermes's read of the mint account: null when the chain couldn't be read
  address: string | null;
  stakePool: boolean; // the authority is the route's own stake pool program (it mints only when SOL comes in)
}

export interface TokenControl {
  mint: string;
  symbol: string;
  role: 'deposit' | 'hold'; // what you put in, or what lands in your wallet
  issuer: string | null; // for a stablecoin, who issues it
  mintAuthority: Authority;
  freezeAuthority: Authority;
  honeypot: boolean | null;
  developerShare: number | null;
  holders: { count: number; top10: number | null } | null;
}

const ISSUERS: Record<string, string> = { [TOKENS.USDC.mint]: 'Circle', [TOKENS.USDT.mint]: 'Tether', [TOKENS.JupUSD.mint]: 'Jupiter' };

interface MintRead {
  mintAuthority: string | null;
  freezeAuthority: string | null;
}

const kindOf = (address: string | null): AuthorityKind => {
  if (!address) return 'none';
  // A program address sits off the ed25519 curve, so no private key can sign for it: only its program can
  return PublicKey.isOnCurve(new PublicKey(address).toBytes()) ? 'key' : 'program';
};

const mintReads = new Map<string, Cached<MintRead>>();
function mintRead(mint: string): Cached<MintRead> {
  let entry = mintReads.get(mint);
  if (!entry) {
    entry = cached(
      `Mint authorities on chain (${mint.slice(0, 4)})`,
      async () => {
        const account = await connection.getParsedAccountInfo(new PublicKey(mint));
        const info = (account.value?.data as any)?.parsed?.info;
        if (!info) throw new Error(`No mint account for ${mint}`);
        return { mintAuthority: info.mintAuthority ?? null, freezeAuthority: info.freezeAuthority ?? null };
      },
      { ttlMs: HOUR, maxStaleMs: 24 * HOUR, retryAfterMs: 5 * MINUTE }
    );
    mintReads.set(mint, entry);
  }
  return entry;
}

// A stake pool mints its token through its withdraw authority, the program address [pool, "withdraw"] under the
// pool's own program (SPL stake pool and Sanctum's forks alike)
const poolAuthorities = new Map<string, Cached<string>>();
function stakePoolAuthority(pool: string): Cached<string> {
  let entry = poolAuthorities.get(pool);
  if (!entry) {
    entry = cached(
      `Stake pool authority (${pool.slice(0, 4)})`,
      async () => {
        const key = new PublicKey(pool);
        const account = await connection.getAccountInfo(key);
        if (!account) throw new Error(`No stake pool account ${pool}`);
        return PublicKey.findProgramAddressSync([key.toBuffer(), Buffer.from('withdraw')], account.owner)[0].toBase58();
      },
      { ttlMs: 24 * HOUR, maxStaleMs: 7 * 24 * HOUR, retryAfterMs: 5 * MINUTE }
    );
    poolAuthorities.set(pool, entry);
  }
  return entry;
}

function stakePoolOf(route: RouteConfig): string | null {
  if (route.source.kind === 'stake-pool') return route.source.pool;
  if (route.direct?.kind === 'spl-stake-pool') return route.direct.pool;
  return null;
}

const infoCaches = new Map<string, Cached<TokenInfo>>();
function infoOf(mint: string): Cached<TokenInfo> {
  let entry = infoCaches.get(mint);
  if (!entry) {
    entry = cached(`Token info from CoinGecko (${mint.slice(0, 4)})`, () => tokenInfo(mint), {
      ttlMs: 6 * HOUR,
      maxStaleMs: 24 * HOUR,
      retryAfterMs: 10 * MINUTE,
    });
    infoCaches.set(mint, entry);
  }
  return entry;
}

const quiet = async <T>(entry: Cached<T>): Promise<T | undefined> => {
  try {
    return (await entry.get()) ?? entry.peek();
  } catch {
    return entry.peek();
  }
};

// The tokens a route's check covers: what you deposit (SOL itself needs no check) and what lands in the wallet
function checkedTokens(route: RouteConfig): { token: RegistryToken; role: 'deposit' | 'hold' }[] {
  const list: { token: RegistryToken; role: 'deposit' | 'hold' }[] = [];
  if (route.token !== 'SOL') list.push({ token: TOKENS[route.token], role: 'deposit' });
  if (route.receipt) list.push({ token: route.receipt, role: 'hold' });
  return list;
}

async function tokenControl(route: RouteConfig, token: RegistryToken, role: 'deposit' | 'hold'): Promise<TokenControl> {
  const pool = role === 'hold' ? stakePoolOf(route) : null;
  const [info, read, poolAuthority] = await Promise.all([
    coingeckoPlan() === 'keyless' ? Promise.resolve(undefined) : quiet(infoOf(token.mint)),
    quiet(mintRead(token.mint)),
    pool ? quiet(stakePoolAuthority(pool)) : Promise.resolve(undefined),
  ]);
  const authority = (flagged: AuthorityFlag | undefined, address: string | null | undefined): Authority => ({
    coingecko: flagged ?? null,
    chain: read ? kindOf(address ?? null) : null,
    address: read ? (address ?? null) : null,
    stakePool: !!read && !!address && !!poolAuthority && address === poolAuthority,
  });
  return {
    mint: token.mint,
    symbol: token.symbol,
    role,
    issuer: ISSUERS[token.mint] ?? null,
    mintAuthority: authority(info?.mintAuthority, read?.mintAuthority),
    freezeAuthority: authority(info?.freezeAuthority, read?.freezeAuthority),
    honeypot: info?.honeypot ?? null,
    developerShare: info?.developerShare ?? null,
    holders: info?.holders ? { count: info.holders.count, top10: info.holders.top10 } : null,
  };
}

// ---- Can you get out ----

export interface Venue {
  name: string;
  onchain: boolean;
  pairs: string[]; // e.g. "JITOSOL/USDC", or "JitoSOL/SOL" for an onchain pool
  volume24hUsd: number;
  sellTo2pctUsd: number | null; // the selling that moves its price 2% down, summed over its pairs
  spread: number | null; // an exchange's tightest bid-ask spread. Onchain pools have no book, so none
}

export interface Venues {
  list: Venue[]; // most traded first
  more: number; // venues left out of the list
  total: { volume24hUsd: number; sellTo2pctUsd: number; exchanges: number; onchain: number };
}

const tickerCaches = new Map<string, Cached<Ticker[]>>();
function tickersOf(id: string): Cached<Ticker[]> {
  let entry = tickerCaches.get(id);
  if (!entry) {
    entry = cached(`Markets from CoinGecko (${id})`, () => coinTickers(id), {
      ttlMs: 2 * HOUR,
      maxStaleMs: 6 * HOUR,
      retryAfterMs: 5 * MINUTE,
    });
    tickerCaches.set(id, entry);
  }
  return entry;
}

const symbolOf = (address: string, mint: string, symbol: string): string => {
  if (address.toLowerCase() === mint.toLowerCase()) return symbol;
  const known = priceableMints().find((token) => token.mint.toLowerCase() === address.toLowerCase());
  return known?.symbol ?? `${address.slice(0, 4)}…`;
};

// Onchain, a way out sells into SOL or a dollar: a pool against another staking token or a small token is not one
const EXITS = new Set([TOKENS.SOL.mint, TOKENS.USDC.mint, TOKENS.USDT.mint].map((mint) => mint.toLowerCase()));

export function venuesFrom(tickers: Ticker[], mint: string, symbol: string, shown = 6): Venues | null {
  const byName = new Map<string, Venue>();
  const self = mint.toLowerCase();
  for (const t of tickers) {
    // Onchain, only Solana's own pools of this token against SOL or a dollar: a bridged copy on another chain is not a
    // way out for this token
    if (t.onchain) {
      const base = t.base.toLowerCase();
      const target = t.target.toLowerCase();
      if (!((base === self && EXITS.has(target)) || (target === self && EXITS.has(base)))) continue;
    }
    const name = t.market || t.marketId;
    if (!name) continue;
    const venue = byName.get(name) ?? { name, onchain: t.onchain, pairs: [], volume24hUsd: 0, sellTo2pctUsd: null, spread: null };
    const pair = t.onchain ? `${symbolOf(t.base, mint, symbol)}/${symbolOf(t.target, mint, symbol)}` : `${t.base}/${t.target}`;
    if (!venue.pairs.includes(pair)) venue.pairs.push(pair);
    venue.volume24hUsd += t.volume24hUsd;
    if (t.sellTo2pctUsd !== null) venue.sellTo2pctUsd = (venue.sellTo2pctUsd ?? 0) + t.sellTo2pctUsd;
    if (!t.onchain && t.spread !== null) venue.spread = venue.spread === null ? t.spread : Math.min(venue.spread, t.spread);
    byName.set(name, venue);
  }
  const all = [...byName.values()].filter((venue) => venue.volume24hUsd > 0).sort((a, b) => b.volume24hUsd - a.volume24hUsd);
  if (!all.length) return null;
  return {
    list: all.slice(0, shown),
    more: Math.max(0, all.length - shown),
    total: {
      volume24hUsd: all.reduce((sum, venue) => sum + venue.volume24hUsd, 0),
      sellTo2pctUsd: all.reduce((sum, venue) => sum + (venue.sellTo2pctUsd ?? 0), 0),
      exchanges: all.filter((venue) => !venue.onchain).length,
      onchain: all.filter((venue) => venue.onchain).length,
    },
  };
}

// ---- Exit liquidity over a day: the drain alert ----

// What a staking token's DEX pools against SOL and dollars hold, in SOL (so SOL's own price moves don't read as a
// drain), read every 30 minutes from CoinGecko's pools and kept in memory for a day: CoinGecko's terms keep its data
// out of Hermes's database. A restart starts the record again, so the alert waits for 6 hours of readings.
export const DRAIN_SHARE = 0.35; // a fall of 35% or more from the day's high
export const DRAIN_MIN_SOL = 1_000; // pools that held less than this at their high are too thin to judge
const DRAIN_BASELINE_MS = 6 * HOUR;
const READ_EVERY_MS = 30 * MINUTE;
const KEEP_MS = 26 * HOUR;

interface LiquidityReading {
  at: number;
  sol: number;
  pools: number;
}

const liquidityLog = new Map<string, LiquidityReading[]>();
let lastLiquidityRead = 0;
let readingLiquidity = false;

export async function readExitLiquidity(): Promise<void> {
  if (coingeckoPlan() === 'keyless' || readingLiquidity || Date.now() - lastLiquidityRead < READ_EVERY_MS) return;
  readingLiquidity = true;
  lastLiquidityRead = Date.now();
  try {
    const sol = (await marketPrices([TOKENS.SOL.mint]))[TOKENS.SOL.mint];
    if (!sol || sol.stale) return;
    const exits = new Set([TOKENS.SOL.mint, TOKENS.USDC.mint, TOKENS.USDT.mint]);
    for (const route of stakingRoutes()) {
      const mint = route.receipt!.mint;
      const pools = await quiet(poolsOf(mint));
      if (!pools) continue;
      const counted = pools.filter((pool) => exits.has(pool.pairedWith));
      const usd = counted.reduce((sum, pool) => sum + pool.liquidityUsd, 0);
      const now = Date.now();
      const log = (liquidityLog.get(mint) ?? []).filter((reading) => now - reading.at < KEEP_MS);
      log.push({ at: now, sol: usd / sol.usd, pools: counted.length });
      liquidityLog.set(mint, log);
    }
    // Keep every route's check warm, so a route page rendered on the server never waits on a cold read. Each part
    // keeps its own clock (token facts 6 hours, markets 2 hours, the chain an hour): most rounds fetch nothing.
    for (const route of HERMES_ROUTES) await marketCheck(route.id).catch(() => null);
  } catch {
    // Prices or pools didn't load: the next round tries again, and the record keeps what it has
  } finally {
    readingLiquidity = false;
  }
}

export interface LiquidityDrain {
  nowSol: number;
  highSol: number;
  highAt: string;
  drop: number; // 0.4 = 40% less than the day's high
}

export interface ExitLiquidity {
  nowSol: number;
  highSol: number;
  pools: number;
  trackedHours: number; // how long the record in memory goes back
  drain: LiquidityDrain | null;
}

/**
 * A staking token's DEX liquidity now against its high in the last day, and the drain when it fell 35% or more.
 * Null before there is a reading.
 */
export function exitLiquidity(mint: string): ExitLiquidity | null {
  const log = liquidityLog.get(mint);
  const latest = log?.[log.length - 1];
  // A read every 30 minutes: a reading up to 45 minutes old still counts, so a slow round never blanks it
  if (!log || !latest || Date.now() - latest.at > 45 * MINUTE) return null;
  const now = Date.now();
  const window = log.filter((reading) => now - reading.at <= 24 * HOUR);
  const high = window.reduce((best, reading) => (reading.sol > best.sol ? reading : best), window[0]);
  const trackedMs = now - window[0].at;
  const drop = high.sol > 0 ? 1 - latest.sol / high.sol : 0;
  const drain =
    trackedMs >= DRAIN_BASELINE_MS && high.sol >= DRAIN_MIN_SOL && drop >= DRAIN_SHARE
      ? { nowSol: latest.sol, highSol: high.sol, highAt: new Date(high.at).toISOString(), drop }
      : null;
  return { nowSol: latest.sol, highSol: high.sol, pools: latest.pools, trackedHours: Math.floor(trackedMs / HOUR), drain };
}

// For tests: a reading as if taken at `at`
export function recordLiquidityForTest(mint: string, at: number, sol: number, pools = 1): void {
  liquidityLog.set(mint, [...(liquidityLog.get(mint) ?? []), { at, sol, pools }].sort((a, b) => a.at - b.at));
}

// ---- The check for one route ----

export interface MarketCheck {
  routeId: string;
  tokens: TokenControl[];
  venues: Venues | null; // staking tokens only: lending pays back through its protocol, not a market
  venuesNote: string | null;
  liquidity: ExitLiquidity | null; // staking tokens: DEX liquidity now against the day's high, from Hermes's record in memory
  attribution: typeof PEG_ATTRIBUTION;
  onchainAttribution: typeof ONCHAIN_ATTRIBUTION;
  checkedAt: string;
}

function why(error: unknown): string {
  if (error instanceof CoinGeckoError && (error.status === 401 || error.status === 403)) return "Markets need Hermes's CoinGecko key.";
  if (error instanceof CoinGeckoError && error.status === 429) return 'CoinGecko is limiting requests. Markets will be back shortly.';
  return "Markets didn't load from CoinGecko. Try again shortly.";
}

export async function marketCheck(routeId: string): Promise<MarketCheck | null> {
  const route = getRoute(routeId.toLowerCase());
  if (!route) return null;
  const tokens = await Promise.all(checkedTokens(route).map(({ token, role }) => tokenControl(route, token, role)));

  let venues: Venues | null = null;
  let venuesNote: string | null = null;
  if (route.category === 'liquid-staking' && route.receipt) {
    try {
      const id = (await coinIdsByMint()).get(route.receipt.mint);
      if (!id) {
        venuesNote = `CoinGecko doesn't list ${route.receipt.symbol}'s markets yet.`;
      } else {
        const entry = tickersOf(id);
        let tickers: Ticker[] | undefined;
        try {
          tickers = (await entry.get()) ?? entry.peek();
        } catch (error) {
          tickers = entry.peek();
          if (!tickers) venuesNote = why(error);
        }
        if (tickers) {
          venues = venuesFrom(tickers, route.receipt.mint, route.receipt.symbol);
          if (!venues) venuesNote = `No market traded ${route.receipt.symbol} in the last 24 hours, on CoinGecko's list.`;
        }
      }
    } catch (error) {
      venuesNote = why(error);
    }
  }

  return {
    routeId: route.id,
    tokens,
    venues,
    venuesNote,
    liquidity: route.category === 'liquid-staking' && route.receipt ? exitLiquidity(route.receipt.mint) : null,
    attribution: MARKET_CHECK_ATTRIBUTION,
    onchainAttribution: ONCHAIN_ATTRIBUTION,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Every listed staking token whose DEX liquidity fell 35% or more from its high in the last day: what the Android
 * app's background check reads for its drain alert, the way the API's own alerts read exitLiquidity
 */
export function liquidityDrains(): { routeId: string; symbol: string; drain: LiquidityDrain }[] {
  const found: { routeId: string; symbol: string; drain: LiquidityDrain }[] = [];
  for (const route of stakingRoutes()) {
    const drain = exitLiquidity(route.receipt!.mint)?.drain;
    if (drain) found.push({ routeId: route.id, symbol: route.receipt!.symbol, drain });
  }
  return found;
}
