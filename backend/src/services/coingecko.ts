import { http } from './rates';

/**
 * COINGECKO API
 * Market data for Peg watch (services/peg.ts): what a staking token trades at, in SOL, now and over time, and the DEX
 * pools a holder would exit through. The key stays on the server (`COINGECKO_API_KEY` on Render) and never reaches an
 * app: the phone app and the site ask Hermes, and Hermes asks CoinGecko.
 *
 * - `COINGECKO_API_KEY`: a paid key (the Analyst plan, pro-api.coingecko.com) or a Demo key with
 *   `COINGECKO_API_PLAN=demo` (api.coingecko.com).
 * - Without a key Hermes uses CoinGecko's keyless API where it allows it (prices and their history, a few calls a minute).
 *   The DEX pool endpoints need a key, so pools are left out until one is set.
 */

export type CoinGeckoPlan = 'pro' | 'demo' | 'keyless';

const KEY = process.env.COINGECKO_API_KEY?.trim() || '';

export function coingeckoPlan(): CoinGeckoPlan {
  if (!KEY) return 'keyless';
  return process.env.COINGECKO_API_PLAN?.trim().toLowerCase() === 'demo' ? 'demo' : 'pro';
}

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
export async function coingecko<T>(path: string, params: Record<string, string | number | boolean>, family: string): Promise<T> {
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

// ---- Endpoints Peg watch uses ----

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

/**
 * Prices in SOL and USD by mint, in one call
 */
export async function tokenPricesInSol(mints: string[]): Promise<Map<string, TokenPrice>> {
  const ids = await coinIdsByMint();
  const wanted = mints.filter((mint) => ids.has(mint));
  if (!wanted.length) return new Map();
  const data = await coingecko<Record<string, { sol?: number; usd?: number; last_updated_at?: number }>>(
    '/simple/price',
    { ids: wanted.map((mint) => ids.get(mint)).join(','), vs_currencies: 'sol,usd', include_last_updated_at: true },
    'simple/price'
  );
  const found = new Map<string, TokenPrice>();
  for (const mint of wanted) {
    const row = data?.[ids.get(mint)!];
    if (!(Number(row?.sol) > 0)) continue;
    found.set(mint, {
      sol: Number(row!.sol),
      usd: Number(row!.usd) > 0 ? Number(row!.usd) : null,
      updatedAt: row!.last_updated_at ? row!.last_updated_at * 1000 : null,
    });
  }
  return found;
}

/**
 * A token's price in SOL over the last `days` days (hourly from 2 to 90 days), by mint
 */
export async function priceHistoryInSol(mint: string, days: number): Promise<{ at: number; price: number }[]> {
  const id = (await coinIdsByMint()).get(mint);
  if (!id) throw new CoinGeckoError(`CoinGecko has no coin for ${mint}`, 404);
  const data = await coingecko<{ prices?: [number, number][] }>(
    `/coins/${encodeURIComponent(id)}/market_chart`,
    { vs_currency: 'sol', days },
    'coins/market_chart'
  );
  return (data?.prices ?? []).filter(([at, price]) => at > 0 && price > 0).map(([at, price]) => ({ at, price }));
}

export interface OnchainPool {
  address: string;
  name: string;
  dex: string;
  liquidityUsd: number;
  volume24hUsd: number;
  priceSol: number | null; // what one of the token trades at in this pool, in SOL
  pairedWith: string; // the other token's mint
}

const SOLANA_PREFIX = 'solana_';

/**
 * The DEX pools that trade a token, most liquid first, from CoinGecko's onchain data (a key is required)
 */
export async function tokenPools(mint: string): Promise<OnchainPool[]> {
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
      dex: String(r.dex?.data?.id ?? ''),
      liquidityUsd: Number(a.reserve_in_usd) || 0,
      volume24hUsd: Number(a.volume_usd?.h24) || 0,
      priceSol: native > 0 ? native : null,
      pairedWith: (isBase ? quoteId : baseId).replace(SOLANA_PREFIX, ''),
    });
  }
  return pools.sort((x, y) => y.liquidityUsd - x.liquidityUsd);
}
