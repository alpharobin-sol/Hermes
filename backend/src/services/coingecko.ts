import { http } from './rates';
import { logger } from '../utils/logger';
import { chainPools, symbolOf, usdOf } from './onchain-pools';
import { pythPrices } from './pyth';

/**
 * COINGECKO API
 * Market data for the peg check (services/peg.ts) and the market record (services/market-record.ts): what a staking token trades at, in SOL, now and over time, and the DEX
 * pools a holder would exit through. The key stays on the server (`COINGECKO_API_KEY` on Render) and never reaches an
 * app: the phone app and the site ask Hermes, and Hermes asks CoinGecko.
 *
 * - `COINGECKO_API_KEY`: a paid key (the Analyst plan, pro-api.coingecko.com) or a Demo key with
 *   `COINGECKO_API_PLAN=demo` (api.coingecko.com).
 * - Without a key Hermes uses CoinGecko's keyless API where it allows it (prices and their history, a few calls a minute).
 *   The DEX pool endpoints need a key, so pools are left out until one is set.
 */

// 'free' (the default since 29 Dec 2026, when the free Analyst key ended): prices and their 24-hour move from Jupiter,
// pools read on chain (volume from GeckoTerminal), candles and token facts from GeckoTerminal's free API (read slowly), top holders on chain.
// CoinGecko's own API only with MARKET_DATA=coingecko and a key.
export type CoinGeckoPlan = 'pro' | 'demo' | 'free';

const KEY = process.env.COINGECKO_API_KEY?.trim() || '';
const USE_COINGECKO = process.env.MARKET_DATA?.trim().toLowerCase() === 'coingecko';

export function coingeckoPlan(): CoinGeckoPlan {
  if (!KEY || !USE_COINGECKO) return 'free';
  return process.env.COINGECKO_API_PLAN?.trim().toLowerCase() === 'demo' ? 'demo' : 'pro';
}

const isFree = () => coingeckoPlan() === 'free';

function base(): string {
  return coingeckoPlan() === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
}

function headers(): Record<string, string> {
  const plan = coingeckoPlan();
  if (plan === 'pro') return { 'x-cg-pro-api-key': KEY, accept: 'application/json' };
  if (plan === 'demo') return { 'x-cg-demo-api-key': KEY, accept: 'application/json' };
  return { accept: 'application/json' };
}

// Calls since the API started, by endpoint family, for the admin's data health. Counts only.
const calls = new Map<string, { ok: number; failed: number }>();

export function coingeckoCalls(): { endpoint: string; ok: number; failed: number }[] {
  return [...calls.entries()].map(([endpoint, count]) => ({ endpoint, ...count }));
}

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    readonly status: number | null
  ) {
    super(message);
  }
}

/**
 * GET a CoinGecko endpoint. `family` names it for the call counts (the path without addresses).
 */
export async function coingecko<T>(
  path: string,
  params: Record<string, string | number | boolean>,
  family: string,
  lane: GtLane = 'user'
): Promise<T> {
  if (isFree()) {
    // CoinGecko's onchain endpoints are GeckoTerminal's, which answers the same paths free (about 30 calls a minute)
    if (path.startsWith('/onchain/')) return geckoTerminal<T>(path.slice('/onchain'.length), params, family, lane);
    throw new CoinGeckoError(`${family}: not available without CoinGecko`, 404);
  }
  const count = calls.get(family) ?? { ok: 0, failed: 0 };
  calls.set(family, count);
  try {
    const response = await http.get(`${base()}${path}`, { params, headers: headers(), timeout: 15_000 });
    count.ok++;
    return response.data as T;
  } catch (error: any) {
    count.failed++;
    const status: number | null = error?.response?.status ?? null;
    // CoinGecko's own message, never the key (it travels in a header, which this doesn't read)
    const said = error?.response?.data?.status?.error_message ?? error?.response?.data?.error ?? error?.message;
    throw new CoinGeckoError(`CoinGecko ${family}: ${status ?? 'no answer'}${said ? `, ${String(said).slice(0, 160)}` : ''}`, status);
  }
}

// ---- The free sources ----

const GT_BASE = 'https://api.geckoterminal.com/api/v2';
const GT_GAP_MS = 3000; // GeckoTerminal's free API allows about 30 calls a minute per address, and Render's address is shared
const GT_HOLDS_MS = [60_000, 2 * 60_000, 5 * 60_000, 10 * 60_000]; // after each 429 in a row, longer
/** What the route pages and the app read goes first; Solana activity's reads take what is left */
export type GtLane = 'user' | 'background';
const BACKGROUND_WAITING_MAX = 2; // a background call is refused while more than this many user calls wait
let gtLast = 0;
let gtHeldUntil = 0;
let gtRefusals = 0;
let gtBusy = false;
const gtWaiting: Record<GtLane, Array<() => void>> = { user: [], background: [] };

function gtPump(): void {
  if (gtBusy) return;
  const next = gtWaiting.user.shift() ?? gtWaiting.background.shift();
  if (!next) return;
  gtBusy = true;
  next();
}

async function geckoTerminal<T>(
  path: string,
  params: Record<string, string | number | boolean>,
  family: string,
  lane: GtLane = 'user'
): Promise<T> {
  const count = calls.get(`gt:${family}`) ?? { ok: 0, failed: 0 };
  calls.set(`gt:${family}`, count);
  if (Date.now() < gtHeldUntil) throw new CoinGeckoError(`GeckoTerminal ${family}: 429, waiting`, 429);
  if (lane === 'background' && gtWaiting.user.length > BACKGROUND_WAITING_MAX) {
    throw new CoinGeckoError(`GeckoTerminal ${family}: 429, busy with user reads`, 429);
  }
  await new Promise<void>((resolve) => {
    gtWaiting[lane].push(resolve);
    gtPump();
  });
  try {
    if (Date.now() < gtHeldUntil) throw new CoinGeckoError(`GeckoTerminal ${family}: 429, waiting`, 429);
    const wait = gtLast + GT_GAP_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    gtLast = Date.now();
    try {
      const response = await http.get(`${GT_BASE}${path}`, { params, headers: { accept: 'application/json' }, timeout: 15_000 });
      count.ok++;
      gtRefusals = 0;
      return response.data as T;
    } catch (error: any) {
      count.failed++;
      const status: number | null = error?.response?.status ?? null;
      if (status === 429) {
        gtHeldUntil = Date.now() + GT_HOLDS_MS[Math.min(gtRefusals, GT_HOLDS_MS.length - 1)];
        gtRefusals++;
      }
      throw new CoinGeckoError(`GeckoTerminal ${family}: ${status ?? 'no answer'}`, status);
    }
  } finally {
    gtBusy = false;
    gtPump();
  }
}

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
// The CoinGecko ids Hermes's code names, by mint. Without CoinGecko, an id is the token's mint
const MINT_OF_ID: Record<string, string> = {
  solana: 'So11111111111111111111111111111111111111112',
  'usd-coin': USDC,
  tether: USDT,
  jupusd: 'JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD',
};
const mintOf = (id: string): string => MINT_OF_ID[id] ?? id;

class MintIds extends Map<string, string> {
  override get(mint: string) {
    return mint;
  }
  override has() {
    return true;
  }
}

async function freePrices(ids: string[]): Promise<Map<string, CoinPrice>> {
  const { jupiterPrices } = await import('./jupiter-prices');
  const sol = MINT_OF_ID.solana;
  const mints = [...new Set([sol, ...ids.map(mintOf)])];
  // Pyth's price from its accounts on chain where it has a fresh one, else Jupiter's; the 24-hour move is Jupiter's
  const [answer, pyth] = await Promise.all([
    jupiterPrices(mints).catch(() => ({}) as Record<string, Record<string, unknown>>),
    pythPrices(mints).catch(() => new Map<string, { usd: number }>()),
  ]);
  const usdOfMint = (mint: string) => pyth.get(mint)?.usd ?? (Number(answer[mint]?.usdPrice) || null);
  const solUsd = usdOfMint(sol);
  const found = new Map<string, CoinPrice>();
  for (const id of ids) {
    const row = answer[mintOf(id)];
    const usd = Number(usdOfMint(mintOf(id)));
    if (!(usd > 0)) continue;
    const change = Number(row?.priceChange24h);
    found.set(id, {
      usd,
      sol: solUsd ? usd / solUsd : null,
      // Jupiter gives the move in percent
      change24h: Number.isFinite(change) && change > -100 ? change / 100 : null,
      updatedAt: Date.now(),
    });
  }
  return found;
}

const pairsCache = new Map<string, { at: number; pairs: Pair[] }>();
const PAIRS_MS = 30 * 60_000;

/** A pool as GeckoTerminal lists it, in the shape the rest of this file reads */
interface Pair {
  pairAddress: string;
  dexId: string;
  baseToken: { address: string; symbol: string };
  quoteToken: { address: string; symbol: string };
  priceNative: number; // one base token in quote tokens
  priceUsd: number; // one base token in USD
  liquidity: { usd: number };
  volume: { h24: number };
}

const gtMint = (id: unknown) => String(id ?? '').replace(/^solana_/, '');

/** A token's pools from GeckoTerminal's free API (its 20 deepest, with their tokens and 24-hour volume), kept 30 minutes */
async function tokenPairs(mint: string): Promise<Pair[]> {
  const hit = pairsCache.get(mint);
  if (hit && Date.now() - hit.at < PAIRS_MS) return hit.pairs;
  try {
    const data = await geckoTerminal<{ data?: any[]; included?: any[] }>(
      `/networks/solana/tokens/${mint}/pools`,
      { include: 'base_token,quote_token', page: 1 },
      'tokens/pools'
    );
    const symbols = new Map<string, string>();
    for (const item of data?.included ?? []) {
      if (item?.type === 'token') symbols.set(gtMint(item.id), String(item?.attributes?.symbol ?? '?'));
    }
    const pairs: Pair[] = (data?.data ?? []).map((pool) => {
      const at = pool?.attributes ?? {};
      const rel = pool?.relationships ?? {};
      const base = gtMint(rel?.base_token?.data?.id);
      const quote = gtMint(rel?.quote_token?.data?.id);
      return {
        pairAddress: String(at.address ?? ''),
        dexId: String(rel?.dex?.data?.id ?? ''),
        baseToken: { address: base, symbol: symbols.get(base) ?? '?' },
        quoteToken: { address: quote, symbol: symbols.get(quote) ?? '?' },
        priceNative: Number(at.base_token_price_quote_token) || 0,
        priceUsd: Number(at.base_token_price_usd) || 0,
        liquidity: { usd: Number(at.reserve_in_usd) || 0 },
        volume: { h24: Number(at?.volume_usd?.h24) || 0 },
      };
    });
    pairsCache.set(mint, { at: Date.now(), pairs });
    return pairs;
  } catch (error) {
    if (hit) return hit.pairs;
    throw error;
  }
}

const volumeCache = new Map<string, { at: number; volume: number }>();

/** 24-hour volume of pools by address, from GeckoTerminal (30 a call), kept 30 minutes */
async function poolVolumes(addresses: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const ask = addresses.filter((a) => {
    const hit = volumeCache.get(a);
    if (hit && Date.now() - hit.at < PAIRS_MS) out.set(a, hit.volume);
    return !out.has(a);
  });
  if (!ask.length) return out;
  const data = await geckoTerminal<{ data?: any[] }>(`/networks/solana/pools/multi/${ask.join(',')}`, {}, 'pools/multi');
  for (const pool of data?.data ?? []) {
    const address = String(pool?.attributes?.address ?? '');
    const volume = Number(pool?.attributes?.volume_usd?.h24) || 0;
    volumeCache.set(address, { at: Date.now(), volume });
    out.set(address, volume);
  }
  return out;
}

/**
 * A token's pools against SOL, USDC or USDT, read from the chain: liquidity from each pool's vaults at Jupiter's
 * prices, the price from the pool's own account. Only 24-hour volume comes from GeckoTerminal, which counts swaps
 * off chain. If the chain can't be read, GeckoTerminal's list stands in.
 */
async function freePools(mint: string): Promise<OnchainPool[]> {
  const chain = await chainPools(mint).catch((error) => {
    logger.warn(`Onchain pools for ${mint} failed, GeckoTerminal stands in: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  if (!chain?.length) return listedPools(mint);
  const pairs = await tokenPairs(mint).catch(() => [] as Pair[]);
  const byAddress = new Map(pairs.map((p) => [String(p?.pairAddress ?? ''), p]));
  // Pools past GeckoTerminal's first page: their volume by address, up to 30 in one call
  const missing = chain.map((p) => p.address).filter((a) => !byAddress.has(a)).slice(0, 30);
  for (const [address, volume] of await poolVolumes(missing).catch(() => new Map<string, number>())) {
    byAddress.set(address, { volume: { h24: volume } } as Pair);
  }
  const usd = await usdOf([...new Set([WSOL_MINT, ...chain.flatMap((p) => [p.mintA, p.mintB])])]);
  const solUsd = usd.get(WSOL_MINT) ?? null;
  const pools: OnchainPool[] = [];
  for (const p of chain) {
    const usdA = usd.get(p.mintA);
    const usdB = usd.get(p.mintB);
    if (!usdA || !usdB) continue;
    const liquidityUsd = p.amountA * usdA + p.amountB * usdB;
    if (liquidityUsd < 100) continue; // emptied pools
    const tokenIsA = p.mintA === mint;
    const other = tokenIsA ? p.mintB : p.mintA;
    // What one token trades at here, in the other token, then in SOL
    const inOther = p.priceBPerA === null ? null : tokenIsA ? p.priceBPerA : 1 / p.priceBPerA;
    const priceSol = inOther === null ? null : other === WSOL_MINT ? inOther : solUsd ? (inOther * (usd.get(other) ?? 0)) / solUsd : null;
    const listed = byAddress.get(p.address);
    const symbol = (m: string) => symbolOf(m) ?? (listed ? (listed.baseToken?.address === m ? listed.baseToken?.symbol : listed.quoteToken?.symbol) : null) ?? `${m.slice(0, 4)}…`;
    pools.push({
      address: p.address,
      name: `${symbol(p.mintA)} / ${symbol(p.mintB)}`,
      dex: dexName(p.dex),
      liquidityUsd,
      volume24hUsd: volumeOf(listed?.volume?.h24), // null when GeckoTerminal had no figure for the pool
      priceSol: priceSol && priceSol > 0 ? priceSol : null,
      pairedWith: other,
    });
  }
  if (!pools.length) return listedPools(mint);
  // A thin pool pricing the token far from the rest is stale: its depth still counts, its price doesn't lead
  const prices = pools.map((p) => p.priceSol).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const median = prices.length ? prices[Math.floor(prices.length / 2)] : null;
  return pools
    .filter((p) => median === null || p.priceSol === null || Math.abs(p.priceSol / median - 1) < 0.1)
    .sort((x, y) => y.liquidityUsd - x.liquidityUsd);
}

/** GeckoTerminal's list of a token's pools, when the chain can't be read */
async function listedPools(mint: string): Promise<OnchainPool[]> {
  const pairs = await tokenPairs(mint);
  const solUsd = (await freePrices(['solana']).catch(() => new Map())).get('solana')?.usd ?? null;
  const pools: OnchainPool[] = [];
  for (const p of pairs) {
    const base = String(p?.baseToken?.address ?? '');
    const quote = String(p?.quoteToken?.address ?? '');
    if (base !== mint && quote !== mint) continue;
    const other = base === mint ? quote : base;
    // Only pools against SOL or a dollar coin count (DEX Screener listed "JitoSOL / ONe" at $178M on 29 Dec 2026)
    if (mint !== WSOL_MINT && other !== WSOL_MINT && other !== USDC && other !== USDT) continue;
    const native = Number(p?.priceNative);
    let priceSol: number | null = null;
    if (other === WSOL_MINT && native > 0) priceSol = base === mint ? native : 1 / native;
    else if (base === mint && Number(p?.priceUsd) > 0 && solUsd) priceSol = Number(p.priceUsd) / solUsd;
    pools.push({
      address: String(p?.pairAddress ?? ''),
      name: `${p?.baseToken?.symbol ?? '?'} / ${p?.quoteToken?.symbol ?? '?'}`,
      dex: dexName(String(p?.dexId ?? '')),
      liquidityUsd: Number(p?.liquidity?.usd) || 0,
      volume24hUsd: volumeOf(p?.volume?.h24),
      priceSol,
      pairedWith: other,
    });
  }
  // A pool pricing the token far from the rest is broken or fake
  const prices = pools.map((p) => p.priceSol).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const median = prices.length ? prices[Math.floor(prices.length / 2)] : null;
  return pools
    .filter((p) => median === null || p.priceSol === null || Math.abs(p.priceSol / median - 1) < 0.1)
    .sort((x, y) => y.liquidityUsd - x.liquidityUsd);
}

/** A token's price over `days` days from its deepest pool's candles on GeckoTerminal, in SOL or USD */
async function freeHistory(mint: string, days: number, currency: 'sol' | 'usd'): Promise<{ at: number; price: number }[]> {
  const pools = await freePools(mint);
  const stable = (p: OnchainPool) => p.pairedWith === USDC || p.pairedWith === USDT;
  const pool = currency === 'sol' ? pools.find((p) => p.pairedWith === WSOL_MINT) : pools.find(stable) ?? pools[0];
  if (!pool) throw new CoinGeckoError(`No pool prices ${mint} in ${currency}`, 404);
  // Past 90 days, daily closes page by page (one page holds about 6 months), in the paired SOL or dollar coin
  if (days > 90 && (currency === 'sol' || stable(pool))) {
    return (await poolDailyCandles(pool.address, mint, days)).map((c) => ({ at: c.at, price: c.close }));
  }
  const [frame, aggregate, limit] = days > 90 ? ['day', 1, Math.min(1000, days)] : days > 31 ? ['hour', 4, days * 6] : ['hour', 1, days * 24];
  const data = await geckoTerminal<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(
    `/networks/solana/pools/${pool.address}/ohlcv/${frame}`,
    // In the pool's other token (SOL) or in USD
    currency === 'sol' ? { aggregate, limit, currency: 'token', token: mint } : { aggregate, limit, currency: 'usd', token: mint },
    'pools/ohlcv'
  );
  return (data?.data?.attributes?.ohlcv_list ?? [])
    .filter((row) => Array.isArray(row) && row[0] > 0 && row[4] > 0)
    .map((row) => ({ at: row[0] * 1000, price: Number(row[4]) }))
    .sort((a, b) => a.at - b.at);
}

async function freeTopHolders(mint: string, count: number): Promise<{ holders: TopHolder[]; updatedAt: string | null }> {
  const url = process.env.SOLANA_HISTORY_RPC_URL || process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const rpc = async (method: string) =>
    (await http.post(url, { jsonrpc: '2.0', id: 1, method, params: [mint] }, { timeout: 15_000 })).data?.result?.value;
  const [largest, supply] = await Promise.all([rpc('getTokenLargestAccounts'), rpc('getTokenSupply')]);
  const total = Number(supply?.uiAmount) || 0;
  const holders = (Array.isArray(largest) ? largest : []).slice(0, count).map(
    (row: any, i: number): TopHolder => ({
      rank: i + 1,
      address: String(row.address),
      label: null,
      share: total > 0 ? Number(row.uiAmount) / total : null,
      amount: Number(row.uiAmount) || null,
      valueUsd: null,
    })
  );
  return { holders, updatedAt: new Date().toISOString() };
}

// ---- Endpoints the peg check uses ----

export interface TokenPrice {
  sol: number;
  usd: number | null;
  updatedAt: number | null; // ms
}

// CoinGecko's coin ids by Solana mint, from its full coin list (one call, kept a day): /simple/price takes many ids in
// one call on every plan, while /simple/token_price takes one address a call without a key
let coinIds: { at: number; byMint: Map<string, string> } | null = null;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function coinIdsByMint(): Promise<Map<string, string>> {
  if (isFree()) return new MintIds();
  if (coinIds && Date.now() - coinIds.at < DAY_MS) return coinIds.byMint;
  try {
    const list = await coingecko<{ id: string; platforms?: Record<string, string> }[]>(
      '/coins/list',
      { include_platform: true },
      'coins/list'
    );
    const byMint = new Map<string, string>();
    for (const coin of list ?? []) {
      const mint = coin?.platforms?.solana;
      if (mint && coin.id && !byMint.has(mint)) byMint.set(mint, coin.id);
    }
    if (!byMint.size) throw new CoinGeckoError('CoinGecko coins/list: no Solana coins', null);
    coinIds = { at: Date.now(), byMint };
    return byMint;
  } catch (error) {
    if (coinIds) return coinIds.byMint; // a day-old list still names the same coins
    throw error;
  }
}

// ---- One price read for every caller ----
//
// The peg check, the market check, Portfolio and the stablecoin check each want prices a minute old. CoinGecko counts
// a credit a call whatever the number of coins in it, so one /simple/price call a minute answers all of them: every coin
// any caller has asked for, in SOL and USD, with the 24-hour move. Four callers on their own clocks made up to four
// calls a minute; this makes one.

export interface CoinPrice {
  sol: number | null;
  usd: number | null;
  change24h: number | null; // the move in USD over the last 24 hours, a share: -0.021 is 2.1% down
  updatedAt: number | null; // ms
}

const PRICE_BOOK_MS = 60_000;
const PRICE_BOOK_KEYLESS_MS = 5 * 60_000;
const PRICE_RETRY_MS = 30_000;
const askedIds = new Set<string>();
let priceBook: { at: number; ids: Set<string>; byId: Map<string, CoinPrice> } | null = null;
let priceRead: Promise<void> | null = null;
let priceFailure: { at: number; error: unknown } | null = null;

const percentShare = (value: unknown): number | null => {
  const n = Number(value);
  // CoinGecko gives it in percent
  return value !== undefined && value !== null && Number.isFinite(n) && n > -100 ? n / 100 : null;
};

async function readPriceBook(): Promise<void> {
  const ids = [...askedIds].sort();
  type Row = { sol?: number; usd?: number; usd_24h_change?: number; last_updated_at?: number };
  const data = await coingecko<Record<string, Row>>(
    '/simple/price',
    { ids: ids.join(','), vs_currencies: 'sol,usd', include_24hr_change: true, include_last_updated_at: true, precision: 'full' },
    'simple/price'
  );
  const byId = new Map<string, CoinPrice>();
  for (const id of ids) {
    const row = data?.[id];
    if (!row) continue;
    byId.set(id, {
      sol: Number(row.sol) > 0 ? Number(row.sol) : null,
      usd: Number(row.usd) > 0 ? Number(row.usd) : null,
      change24h: percentShare(row.usd_24h_change),
      updatedAt: row.last_updated_at ? row.last_updated_at * 1000 : null,
    });
  }
  if (!byId.size) throw new CoinGeckoError('CoinGecko simple/price: no prices', null);
  // A coin CoinGecko didn't answer for counts as asked, so it never sets off a read of its own each minute
  priceBook = { at: Date.now(), ids: new Set(ids), byId };
}

/**
 * Prices by CoinGecko coin id, from the shared read: at most one /simple/price call a minute (5 minutes keyless) for
 * every caller, plus one more when a caller asks for a coin the last read didn't include.
 */
export async function coinPrices(ids: string[]): Promise<Map<string, CoinPrice>> {
  if (isFree()) return freePrices(ids);
  for (const id of ids) askedIds.add(id);
  const ttl = coingeckoPlan() === 'demo' ? PRICE_BOOK_KEYLESS_MS : PRICE_BOOK_MS;
  const covered = () => !!priceBook && Date.now() - priceBook.at < ttl && ids.every((id) => priceBook!.ids.has(id));
  for (let attempt = 0; !covered() && attempt < 2; attempt++) {
    if (!priceRead) {
      if (priceFailure && Date.now() - priceFailure.at < PRICE_RETRY_MS) throw priceFailure.error;
      priceRead = readPriceBook()
        .then(() => {
          priceFailure = null;
        })
        .catch((error) => {
          priceFailure = { at: Date.now(), error };
          throw error;
        })
        .finally(() => {
          priceRead = null;
        });
    }
    // A read already under way may not include these ids: then the loop starts one that does
    await priceRead;
  }
  const found = new Map<string, CoinPrice>();
  for (const id of ids) {
    const price = priceBook?.byId.get(id);
    if (price) found.set(id, price);
  }
  return found;
}

/**
 * Prices in SOL and USD by mint, from the shared read
 */
export async function tokenPricesInSol(mints: string[]): Promise<Map<string, TokenPrice>> {
  const ids = await coinIdsByMint();
  const wanted = mints.filter((mint) => ids.has(mint));
  if (!wanted.length) return new Map();
  const prices = await coinPrices(wanted.map((mint) => ids.get(mint)!));
  const found = new Map<string, TokenPrice>();
  for (const mint of wanted) {
    const row = prices.get(ids.get(mint)!);
    if (!row?.sol) continue;
    found.set(mint, { sol: row.sol, usd: row.usd, updatedAt: row.updatedAt });
  }
  return found;
}

/**
 * A token's price in SOL over the last `days` days (hourly from 2 to 90 days), by mint
 */
export async function priceHistoryInSol(mint: string, days: number): Promise<{ at: number; price: number }[]> {
  if (isFree()) return freeHistory(mint, days, 'sol');
  const id = (await coinIdsByMint()).get(mint);
  if (!id) throw new CoinGeckoError(`CoinGecko has no coin for ${mint}`, 404);
  const data = await coingecko<{ prices?: [number, number][] }>(
    `/coins/${encodeURIComponent(id)}/market_chart`,
    { vs_currency: 'sol', days },
    'coins/market_chart'
  );
  return (data?.prices ?? []).filter(([at, price]) => at > 0 && price > 0).map(([at, price]) => ({ at, price }));
}

/** A 24-hour volume figure, or null when there is none */
function volumeOf(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export interface OnchainPool {
  address: string;
  name: string;
  dex: string;
  liquidityUsd: number;
  volume24hUsd: number | null; // null when no source gave a figure, never shown as $0
  priceSol: number | null; // what one of the token trades at in this pool, in SOL
  pairedWith: string; // the other token's mint
}

const SOLANA_PREFIX = 'solana_';

// GeckoTerminal names a DEX by an id ("orca", "raydium-clmm", "meteora-dlmm"): shown as "Orca", "Raydium CLMM"
const DEX_WORDS: Record<string, string> = { amm: 'AMM', clmm: 'CLMM', dlmm: 'DLMM', cpmm: 'CPMM', damm: 'DAMM', cp: 'CP' };
export function dexName(id: string): string {
  return id
    .split('-')
    .filter(Boolean)
    .map((word) => DEX_WORDS[word] ?? (/^v\d+$/.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
}

/**
 * The DEX pools that trade a token, most liquid first, from CoinGecko's onchain data (a key is required)
 */
export async function tokenPools(mint: string): Promise<OnchainPool[]> {
  if (isFree()) return freePools(mint);
  const data = await coingecko<{ data?: any[] }>(
    `/onchain/networks/solana/tokens/${mint}/pools`,
    { page: 1, sort: 'h24_volume_usd_liquidity_desc' },
    'onchain/tokens/pools'
  );
  const pools: OnchainPool[] = [];
  for (const row of data?.data ?? []) {
    const a = row?.attributes ?? {};
    const r = row?.relationships ?? {};
    const baseId: string = r.base_token?.data?.id ?? '';
    const quoteId: string = r.quote_token?.data?.id ?? '';
    const isBase = baseId === `${SOLANA_PREFIX}${mint}`;
    const isQuote = quoteId === `${SOLANA_PREFIX}${mint}`;
    if (!isBase && !isQuote) continue;
    // On Solana the "native currency" is SOL, so these are the token's price in SOL on this pool
    const native = Number(isBase ? a.base_token_price_native_currency : a.quote_token_price_native_currency);
    pools.push({
      address: String(a.address ?? ''),
      name: String(a.name ?? ''),
      dex: dexName(String(r.dex?.data?.id ?? '')),
      liquidityUsd: Number(a.reserve_in_usd) || 0,
      volume24hUsd: Number(a.volume_usd?.h24) || 0,
      priceSol: native > 0 ? native : null,
      pairedWith: (isBase ? quoteId : baseId).replace(SOLANA_PREFIX, ''),
    });
  }
  return pools.sort((x, y) => y.liquidityUsd - x.liquidityUsd);
}

// ---- Endpoints for Hermes's market record (services/market-record.ts) ----

export const WSOL_MINT = 'So11111111111111111111111111111111111111112';

export interface DailyCandle {
  at: number; // ms, the day's start (UTC)
  close: number; // the token's price at the day's close, in the paired token
  volume: number; // USD traded that day
}

/**
 * A pool's daily candles for one of its tokens, priced in the other token (currency=token): a staking token's price in
 * SOL as people actually traded it, returned oldest first. One call answers at most about 6 months (183 days on 10 Dec
 * 2026, whatever the limit), so older days are read page by page with `before_timestamp`, up to `limit` days.
 */
export async function poolDailyCandles(pool: string, mint: string, limit = 400): Promise<DailyCandle[]> {
  const byDay = new Map<number, DailyCandle>();
  let before: number | null = null;
  for (let page = 0; page < 4 && byDay.size < limit; page++) {
    const params: Record<string, string | number> = { aggregate: 1, limit: Math.min(1000, limit), currency: 'token', token: mint };
    if (before !== null) params.before_timestamp = before;
    let data: { data?: { attributes?: { ohlcv_list?: number[][] } } };
    try {
      data = await coingecko(`/onchain/networks/solana/pools/${pool}/ohlcv/day`, params, 'onchain/pools/ohlcv');
    } catch (error) {
      // The newest page is the record; an older page that fails (a plan's limit, a busy minute) only shortens it
      if (page === 0) throw error;
      break;
    }
    const rows = (data?.data?.attributes?.ohlcv_list ?? []).filter((row) => Array.isArray(row) && row[0] > 0 && row[4] > 0);
    let oldest = Infinity;
    let added = 0;
    for (const row of rows) {
      oldest = Math.min(oldest, row[0]);
      if (byDay.has(row[0])) continue;
      byDay.set(row[0], { at: row[0] * 1000, close: Number(row[4]), volume: Number(row[5]) || 0 });
      added++;
    }
    // No older day came back: the pool's history starts here
    if (!added || !Number.isFinite(oldest) || (before !== null && oldest >= before)) break;
    before = oldest;
  }
  return [...byDay.values()].sort((a, b) => a.at - b.at).slice(-limit);
}

export interface TokenHolders {
  count: number;
  top10: number | null; // share of the supply the 10 largest holders keep, 0.37 = 37%
  updatedAt: string | null;
}

// GeckoTerminal's answer for "can someone mint or freeze it": "yes", "no", or null when it doesn't know
export type AuthorityFlag = 'yes' | 'no' | null;

export interface TokenInfo {
  holders: TokenHolders | null;
  mintAuthority: AuthorityFlag;
  freezeAuthority: AuthorityFlag;
  honeypot: boolean | null; // true: GeckoTerminal flags it as a token that can't be sold. "unknown" reads as null
  developerShare: number | null; // share of the supply its creator holds, 0.02 = 2%
  coinId: string | null; // CoinGecko's coin id, when the token has one
}

const flag = (value: unknown): AuthorityFlag => (value === 'yes' || value === 'no' ? value : null);

/**
 * A token's onchain facts from CoinGecko (GeckoTerminal): who holds it, and whether an authority can mint more of it or
 * freeze holders' accounts. Hermes leaves out GeckoTerminal's trust score: it rates trading activity on new tokens and
 * reads mSOL at 35 and JitoSOL at 90 (9 Dec 2026), which would mislead next to the Safety Score.
 */
export async function tokenInfo(mint: string): Promise<TokenInfo> {
  const data = await coingecko<{ data?: { attributes?: any } }>(`/onchain/networks/solana/tokens/${mint}/info`, {}, 'onchain/tokens/info');
  const a = data?.data?.attributes ?? {};
  const holders = a.holders;
  const count = Number(holders?.count);
  const top10 = Number(holders?.distribution_percentage?.top_10);
  const developer = Number(a.developer_holding_percentage);
  return {
    holders:
      count > 0
        ? {
            count,
            top10: top10 > 0 ? top10 / 100 : null,
            updatedAt: typeof holders?.last_updated === 'string' ? holders.last_updated : null,
          }
        : null,
    mintAuthority: flag(a.mint_authority),
    freezeAuthority: flag(a.freeze_authority),
    honeypot: a.is_honeypot === true ? true : a.is_honeypot === false ? false : null,
    developerShare: a.developer_holding_percentage !== null && a.developer_holding_percentage !== undefined && Number.isFinite(developer) && developer >= 0 ? developer / 100 : null,
    coinId: typeof a.coingecko_coin_id === 'string' && a.coingecko_coin_id ? a.coingecko_coin_id : null,
  };
}

export interface TopHolder {
  rank: number;
  address: string; // as CoinGecko gives it: a wallet, or a token account (services/market-record.ts finds its owner)
  label: string | null; // CoinGecko's name for it, e.g. an exchange or a protocol
  share: number | null; // of the supply, 0.12 = 12%
  amount: number | null; // tokens
  valueUsd: number | null;
}

const num = (value: unknown): number | null => {
  const n = Number(value);
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? n : null;
};

/**
 * A token's largest holders, from CoinGecko's onchain data (Analyst plan and up; in beta at CoinGecko). Its percentage
 * is of the supply, in percent.
 */
export async function topHolders(mint: string, count = 10): Promise<{ holders: TopHolder[]; updatedAt: string | null }> {
  if (isFree()) return freeTopHolders(mint, count);
  const data = await coingecko<{ data?: { attributes?: { holders?: any[]; last_updated_at?: string } } }>(
    `/onchain/networks/solana/tokens/${mint}/top_holders`,
    { holders: count },
    'onchain/tokens/top_holders'
  );
  const rows = Array.isArray(data?.data?.attributes?.holders) ? data!.data!.attributes!.holders! : [];
  const holders = rows
    .filter((row) => typeof row?.address === 'string' && row.address)
    .map((row, i): TopHolder => {
      const percentage = num(row.percentage);
      return {
        rank: num(row.rank) ?? i + 1,
        address: row.address,
        label: typeof row.label === 'string' && row.label.trim() ? row.label.trim() : null,
        share: percentage !== null && percentage >= 0 && percentage <= 100 ? percentage / 100 : null,
        amount: num(row.amount),
        valueUsd: num(row.value),
      };
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, count);
  const at = data?.data?.attributes?.last_updated_at;
  return { holders, updatedAt: typeof at === 'string' ? at : null };
}

/**
 * How many wallets held a token each day over the last 30 days (CoinGecko onchain, Analyst plan and up, in beta)
 */
export async function holderCounts(mint: string): Promise<{ at: number; count: number }[]> {
  // Holders over time is a paid CoinGecko endpoint, with no free source
  if (isFree()) return [];
  const data = await coingecko<{ data?: { attributes?: { token_holders_list?: unknown[] } } }>(
    `/onchain/networks/solana/tokens/${mint}/holders_chart`,
    { days: 30 },
    'onchain/tokens/holders_chart'
  );
  const list = data?.data?.attributes?.token_holders_list;
  return (Array.isArray(list) ? list : [])
    .map((pair) => (Array.isArray(pair) ? { at: Date.parse(String(pair[0])), count: Number(pair[1]) } : null))
    .filter((p): p is { at: number; count: number } => !!p && Number.isFinite(p.at) && p.count > 0)
    .sort((a, b) => a.at - b.at);
}

/**
 * How many wallets hold a token and how much the largest ten keep, from CoinGecko's onchain token info
 */
export async function tokenHolders(mint: string): Promise<TokenHolders | null> {
  return (await tokenInfo(mint)).holders;
}

export interface Ticker {
  market: string; // the venue's name, e.g. "Binance", "Orca"
  marketId: string; // CoinGecko's id for it, e.g. "binance", "raydium-clmm"
  base: string;
  target: string;
  onchain: boolean; // a DEX pool or onchain order book (its pair is named by token addresses), else an exchange's book
  volume24hUsd: number;
  spread: number | null; // bid-ask spread, a share: 0.0012 = 0.12%
  sellTo2pctUsd: number | null; // what selling takes to move the price 2% down, in USD
  buyTo2pctUsd: number | null; // and buying, 2% up
  lastTradedAt: string | null;
}

/**
 * Where a coin trades, on exchanges and onchain, with each market's 24-hour volume, spread and the depth that moves its
 * price 2% (`depth=true`). Stale and anomalous markets are left out, as CoinGecko flags them.
 */
export async function coinTickers(id: string): Promise<Ticker[]> {
  if (isFree()) {
    // Exchanges' books need CoinGecko: without it, the token's onchain pools from GeckoTerminal
    const mint = mintOf(id);
    return (await tokenPairs(mint))
      .filter((p) => p?.baseToken?.address === mint || p?.quoteToken?.address === mint)
      .map(
        (p): Ticker => ({
          market: dexName(String(p?.dexId ?? '')),
          marketId: String(p?.dexId ?? ''),
          base: String(p?.baseToken?.address ?? ''),
          target: String(p?.quoteToken?.address ?? ''),
          onchain: true,
          volume24hUsd: Number(p?.volume?.h24) || 0,
          spread: null,
          sellTo2pctUsd: null,
          buyTo2pctUsd: null,
          lastTradedAt: null,
        })
      )
      .sort((a, b) => b.volume24hUsd - a.volume24hUsd);
  }
  const data = await coingecko<{ tickers?: any[] }>(
    `/coins/${encodeURIComponent(id)}/tickers`,
    { depth: true, order: 'volume_desc', include_exchange_logo: false },
    'coins/tickers'
  );
  const tickers: Ticker[] = [];
  for (const t of data?.tickers ?? []) {
    if (t?.is_stale || t?.is_anomaly) continue;
    const base = String(t?.base ?? '');
    const target = String(t?.target ?? '');
    const number = (value: unknown) => (Number(value) > 0 ? Number(value) : null);
    const spread = Number(t?.bid_ask_spread_percentage);
    tickers.push({
      market: String(t?.market?.name ?? ''),
      marketId: String(t?.market?.identifier ?? ''),
      base,
      target,
      // An onchain pool names its pair by token addresses; an exchange by symbols
      onchain: base.length >= 32 || target.length >= 32,
      volume24hUsd: Number(t?.converted_volume?.usd) || 0,
      spread: Number.isFinite(spread) && spread >= 0 ? spread / 100 : null,
      sellTo2pctUsd: number(t?.cost_to_move_down_usd),
      buyTo2pctUsd: number(t?.cost_to_move_up_usd),
      lastTradedAt: typeof t?.last_traded_at === 'string' ? t.last_traded_at : null,
    });
  }
  return tickers;
}

export interface UsdPrice {
  usd: number;
  change24h: number | null; // the move over the last 24 hours, a share: -0.021 is 2.1% down
  updatedAt: number | null; // ms
}

/**
 * Prices in USD by CoinGecko coin id, with their 24-hour move and when each was last updated, from the shared read
 */
export async function usdPrices(ids: string[]): Promise<Map<string, UsdPrice>> {
  const prices = await coinPrices(ids);
  const found = new Map<string, UsdPrice>();
  for (const id of ids) {
    const row = prices.get(id);
    if (!row?.usd) continue;
    found.set(id, { usd: row.usd, change24h: row.change24h, updatedAt: row.updatedAt });
  }
  return found;
}

/**
 * A coin's price in USD over the last `days` days (hourly from 2 to 90 days), by CoinGecko coin id
 */
export async function usdHistory(id: string, days: number): Promise<{ at: number; price: number }[]> {
  if (isFree()) return freeHistory(mintOf(id), days, 'usd');
  const data = await coingecko<{ prices?: [number, number][] }>(
    `/coins/${encodeURIComponent(id)}/market_chart`,
    { vs_currency: 'usd', days },
    'coins/market_chart'
  );
  return (data?.prices ?? []).filter(([at, price]) => at > 0 && price > 0).map(([at, price]) => ({ at, price }));
}
