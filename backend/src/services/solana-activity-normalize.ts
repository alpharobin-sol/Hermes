/**
 * SOLANA ACTIVITY: turning CoinGecko's answers into Hermes's observations.
 *
 * Pure functions, no network. CoinGecko's onchain data (GeckoTerminal) is treated as untrusted input: every address is
 * checked as base58, every number parsed and checked finite, a pool with no positive liquidity is rejected, and a missing
 * value stays null, never zero. Each rejection is counted by reason for the ingestion run that read it.
 */

export const NETWORK = 'solana';
const PREFIX = `${NETWORK}_`;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const isAddress = (value: unknown): value is string => typeof value === 'string' && BASE58.test(value);

/** A number CoinGecko sent as a string or a number, or null when it is missing or not finite */
export function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** A count: a finite whole number of zero or more, else null */
function count(value: unknown): number | null {
  const parsed = num(value);
  return parsed !== null && parsed >= 0 ? Math.round(parsed) : null;
}

/** An amount in USD that can't be negative: null when missing, negative or not finite */
function usd(value: unknown): number | null {
  const parsed = num(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
}

const mintOf = (id: unknown): string | null => {
  if (typeof id !== 'string' || !id.startsWith(PREFIX)) return null;
  const mint = id.slice(PREFIX.length);
  return isAddress(mint) ? mint : null;
};

const dexIdOf = (id: unknown): string | null => (typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) ? id : null);

const text = (value: unknown, max = 80): string | null => {
  if (typeof value !== 'string') return null;
  // Names come from token creators: control characters out, length capped
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return clean ? clean.slice(0, max) : null;
};

export type Rejection = 'not-solana' | 'bad-address' | 'bad-token' | 'no-liquidity' | 'bad-number' | 'bad-row';

export class Rejections {
  readonly counts = new Map<Rejection, number>();
  add(reason: Rejection): void {
    this.counts.set(reason, (this.counts.get(reason) ?? 0) + 1);
  }
  get total(): number {
    let sum = 0;
    for (const value of this.counts.values()) sum += value;
    return sum;
  }
  toJSON(): Record<string, number> {
    return Object.fromEntries(this.counts);
  }
}

// ---- Tokens ----

export interface TokenMeta {
  mint: string;
  symbol: string | null;
  name: string | null;
  coinId: string | null; // CoinGecko's coin id: the token is listed on CoinGecko
  decimals: number | null;
}

function tokenMeta(row: any): TokenMeta | null {
  const a = row?.attributes ?? {};
  const mint = isAddress(a.address) ? a.address : mintOf(row?.id);
  if (!mint) return null;
  const coinId = typeof a.coingecko_coin_id === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(a.coingecko_coin_id) ? a.coingecko_coin_id : null;
  const decimals = count(a.decimals);
  return { mint, symbol: text(a.symbol, 24), name: text(a.name), coinId, decimals: decimals !== null && decimals <= 30 ? decimals : null };
}

// ---- Pools ----

export interface TxCounts {
  buys: number;
  sells: number;
  buyers: number | null;
  sellers: number | null;
  traders: number | null; // unique wallets, as CoinGecko counts them in this pool
}

export interface PoolObservation {
  address: string;
  name: string | null;
  dexId: string;
  baseMint: string;
  quoteMint: string;
  liquidityUsd: number; // reserve_in_usd: both sides of the pool at CoinGecko's prices
  volumeUsd: { h1: number | null; h6: number | null; h24: number | null };
  priceChangePct: { h1: number | null; h6: number | null; h24: number | null }; // the base token's price in this pool
  basePriceUsd: number | null;
  quotePriceUsd: number | null;
  tx6h: TxCounts | null;
  tx24h: TxCounts | null;
  createdAt: number | null; // CoinGecko's pool_created_at, ms
  observedAt: number; // when Hermes read it, ms
}

function txCounts(value: any): TxCounts | null {
  const buys = count(value?.buys);
  const sells = count(value?.sells);
  if (buys === null || sells === null) return null;
  return { buys, sells, buyers: count(value?.buyers), sellers: count(value?.sellers), traders: count(value?.unique_traders) };
}

const time = (value: unknown): number | null => {
  if (typeof value !== 'string') return null;
  const at = Date.parse(value);
  return Number.isFinite(at) && at > Date.UTC(2020, 0, 1) ? at : null;
};

export interface ParsedPools {
  pools: PoolObservation[];
  tokens: Map<string, TokenMeta>; // from `included`, by mint
  dexes: Map<string, string>; // DEX id to its name, from `included`
  received: number;
  rejected: Rejections;
}

/**
 * A page of pools (top pools, a token's pools, new pools or pools by address), with `include=base_token,quote_token,dex`.
 * A pool needs a Solana address, a DEX, both token mints and positive liquidity.
 */
export function parsePools(body: unknown, observedAt: number, rejected = new Rejections()): ParsedPools {
  const data: any[] = Array.isArray((body as any)?.data) ? (body as any).data : [];
  const included: any[] = Array.isArray((body as any)?.included) ? (body as any).included : [];
  const tokens = new Map<string, TokenMeta>();
  const dexes = new Map<string, string>();
  for (const row of included) {
    if (row?.type === 'token') {
      const meta = tokenMeta(row);
      if (meta) tokens.set(meta.mint, meta);
    } else if (row?.type === 'dex') {
      const id = dexIdOf(row?.id);
      const name = text(row?.attributes?.name, 40);
      if (id && name) dexes.set(id, name);
    }
  }

  const pools: PoolObservation[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object' || row.type !== 'pool') {
      rejected.add('bad-row');
      continue;
    }
    if (typeof row.id !== 'string' || !row.id.startsWith(PREFIX)) {
      rejected.add('not-solana');
      continue;
    }
    const a = row.attributes ?? {};
    const r = row.relationships ?? {};
    const address = isAddress(a.address) ? a.address : null;
    if (!address || row.id !== `${PREFIX}${address}`) {
      rejected.add('bad-address');
      continue;
    }
    const baseMint = mintOf(r.base_token?.data?.id);
    const quoteMint = mintOf(r.quote_token?.data?.id);
    const dexId = dexIdOf(r.dex?.data?.id);
    if (!baseMint || !quoteMint || !dexId || baseMint === quoteMint) {
      rejected.add('bad-token');
      continue;
    }
    const liquidity = num(a.reserve_in_usd);
    if (liquidity === null) {
      rejected.add('bad-number');
      continue;
    }
    if (liquidity <= 0) {
      rejected.add('no-liquidity');
      continue;
    }
    const volume = a.volume_usd ?? {};
    const change = a.price_change_percentage ?? {};
    const tx = a.transactions ?? {};
    pools.push({
      address,
      name: text(a.name),
      dexId,
      baseMint,
      quoteMint,
      liquidityUsd: liquidity,
      volumeUsd: { h1: usd(volume.h1), h6: usd(volume.h6), h24: usd(volume.h24) },
      priceChangePct: { h1: num(change.h1), h6: num(change.h6), h24: num(change.h24) },
      basePriceUsd: usd(a.base_token_price_usd),
      quotePriceUsd: usd(a.quote_token_price_usd),
      tx6h: txCounts(tx.h6),
      tx24h: txCounts(tx.h24),
      createdAt: time(a.pool_created_at),
      observedAt,
    });
  }
  return { pools, tokens, dexes, received: data.length, rejected };
}

// ---- Assets (tokens/multi) ----

export interface AssetObservation {
  mint: string;
  symbol: string | null;
  name: string | null;
  coinId: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null; // CoinGecko's verified market cap, null when unverified
  fdvUsd: number | null;
  volume24hUsd: number | null; // across all the token's Solana pools
  liquidityUsd: number | null; // total_reserve_in_usd: this token's side of all its Solana pools
  observedAt: number;
}

export function parseTokens(body: unknown, observedAt: number, rejected = new Rejections()): { assets: AssetObservation[]; received: number; rejected: Rejections } {
  const data: any[] = Array.isArray((body as any)?.data) ? (body as any).data : [];
  const assets: AssetObservation[] = [];
  for (const row of data) {
    const meta = row?.type === 'token' ? tokenMeta(row) : null;
    if (!meta) {
      rejected.add('bad-address');
      continue;
    }
    const a = row.attributes ?? {};
    assets.push({
      mint: meta.mint,
      symbol: meta.symbol,
      name: meta.name,
      coinId: meta.coinId,
      priceUsd: usd(a.price_usd),
      marketCapUsd: usd(a.market_cap_usd),
      fdvUsd: usd(a.fdv_usd),
      volume24hUsd: usd(a.volume_usd?.h24),
      liquidityUsd: usd(a.total_reserve_in_usd),
      observedAt,
    });
  }
  return { assets, received: data.length, rejected };
}

// ---- Price changes (coins/markets) ----

export interface CoinMarket {
  coinId: string;
  priceUsd: number | null;
  changePct: { h1: number | null; h24: number | null; d7: number | null; d30: number | null };
  updatedAt: number | null;
}

export function parseCoinMarkets(body: unknown, rejected = new Rejections()): CoinMarket[] {
  const rows: any[] = Array.isArray(body) ? body : [];
  const out: CoinMarket[] = [];
  for (const row of rows) {
    const coinId = typeof row?.id === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(row.id) ? row.id : null;
    if (!coinId) {
      rejected.add('bad-row');
      continue;
    }
    out.push({
      coinId,
      priceUsd: usd(row.current_price),
      changePct: {
        h1: num(row.price_change_percentage_1h_in_currency),
        h24: num(row.price_change_percentage_24h_in_currency),
        d7: num(row.price_change_percentage_7d_in_currency),
        d30: num(row.price_change_percentage_30d_in_currency),
      },
      updatedAt: time(row.last_updated),
    });
  }
  return out;
}

// ---- Daily candles (pools/{address}/ohlcv/day, currency=usd) ----

export interface DayCandle {
  day: number; // ms, the UTC day's start
  closeUsd: number;
  volumeUsd: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Oldest first, one per UTC day. A row needs a day-aligned time, a positive close and a volume of zero or more. */
export function parseDailyCandles(body: unknown, rejected = new Rejections()): DayCandle[] {
  const list: unknown[] = (body as any)?.data?.attributes?.ohlcv_list;
  const byDay = new Map<number, DayCandle>();
  for (const row of Array.isArray(list) ? list : []) {
    if (!Array.isArray(row) || row.length < 6) {
      rejected.add('bad-row');
      continue;
    }
    const seconds = num(row[0]);
    const close = num(row[4]);
    const volume = num(row[5]);
    if (seconds === null || close === null || volume === null || seconds <= 0 || close <= 0 || volume < 0) {
      rejected.add('bad-number');
      continue;
    }
    const day = Math.floor((seconds * 1000) / DAY_MS) * DAY_MS;
    byDay.set(day, { day, closeUsd: close, volumeUsd: volume });
  }
  return [...byDay.values()].sort((a, b) => a.day - b.day);
}
