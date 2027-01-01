// lib/api/market-data-api.ts
// CoinGecko's market data as Hermes serves it to its own apps (the API's services/peg.ts and market-record.ts). The key
// stays on the API, and CoinGecko's terms keep this data out of Hermes's public API: it shows only on Hermes's pages,
// credited wherever it shows.

import { getFullUrl } from "./yield-api"

export type PegState = "at-value" | "watch" | "below" | "above" | "stale" | "unknown"

export interface Attribution {
  text: string
  url: string
}

// A staking token's market price against its value in its pool
export interface PegToken {
  id: string
  symbol: string
  value: number | null // SOL per token in its stake pool, read on chain by Hermes
  market: number | null // CoinGecko's price in SOL
  marketUsd: number | null
  marketAt: string | null
  marketStale: boolean
  gap: number | null // market / value - 1
  state: PegState
}

export interface PegList {
  tokens: PegToken[]
  marketNote: string | null
  attribution: Attribution
  checkedAt: string
}

// A staking token's year on the market, from its deepest SOL pool's daily trades (GeckoTerminal through CoinGecko)
export interface StakingRecord {
  routeId: string
  symbol: string
  pool: { address: string; name: string; dex: string; liquidityUsd: number; volume24hUsd: number | null; thin: boolean }
  from: string
  days: number
  worstDip: number // the furthest a close fell under the token's own earlier high (negative)
  worstAt: string | null
  daysUnder1pct: number
  dipNow: number
  earned: { days: number; change: number; yearly: number } | null // what holding it earned in SOL over the span, and that a year
  points: { at: string; close: number; dip: number }[]
  // SOL's price in USD at the first and last close, from CoinGecko's daily prices
  solUsd: { then: { at: string; usd: number }; now: { at: string; usd: number } } | null
}

// Who holds a staking token: the count and its last 30 days, the largest 10 with CoinGecko's names for them, and which
// of those no key controls (a pool, a vault, a lending reserve), read on chain by Hermes
export interface HolderRow {
  rank: number
  name: string | null
  owner: string
  kind: "program" | "wallet" | null
  share: number | null
  amount: number | null
}

export interface WhoHolds {
  count: number
  top10: number | null
  updatedAt: string | null
  top?: HolderRow[] | null
  topUpdatedAt?: string | null
  programShare?: number | null
  trend?: {
    days: number
    from: { at: string; count: number }
    to: { at: string; count: number }
    change: number
    points: { at: string; count: number }[]
  } | null
}

export interface MarketRecord {
  routeId: string
  record: StakingRecord | null
  recordNote: string | null
  holders: WhoHolds | null
  holdersNote: string | null
  attribution: Attribution
  onchainAttribution: Attribution
}

export interface StablePeg {
  symbol: "USDC" | "USDT" | "JupUSD"
  price: number | null
  gap: number | null // price - 1
  state: PegState
  updatedAt: string | null
  worst90d: { gap: number; at: string } | null
}

export interface StableList {
  stables: StablePeg[]
  note: string | null
  attribution: Attribution
  checkedAt: string
}

type FetchOptions = { signal?: AbortSignal; revalidate?: number }

async function get<T>(path: string, pick: (json: any) => T, opts?: FetchOptions): Promise<T> {
  const res = await fetch(getFullUrl(path), {
    ...(opts?.revalidate != null ? { next: { revalidate: opts.revalidate } } : { cache: "no-cache" as RequestCache }),
    signal: opts?.signal,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json?.success === false) throw new Error(json?.error || "Market data is unavailable right now")
  return pick(json)
}

// One staking token's price against its value, from CoinGecko's price stream while someone watches it (about every 10
// seconds), else its minute price. `source` says which.
export interface LivePeg extends PegToken {
  source: "stream" | "minute"
}

export const MarketDataAPI = {
  pegList: (opts?: FetchOptions) => get<PegList>("/api/peg", (json) => json.peg, opts),
  live: (id: string, opts?: FetchOptions) => get<LivePeg>(`/api/peg/${encodeURIComponent(id)}/live`, (json) => json.peg, opts),
  record: (id: string, opts?: FetchOptions) => get<MarketRecord>(`/api/peg/${encodeURIComponent(id)}/record`, (json) => json.record, opts),
  stable: (opts?: FetchOptions) => get<StableList>("/api/peg/stable", (json) => json.stable, opts),
}

// What the API answers for one route: a staking token's price and record, or its stablecoin against $1
export interface RouteMarketData {
  peg: PegToken | null
  record: MarketRecord | null
  stable: StablePeg | null
  attribution: Attribution | null
}

export async function routeMarketData(
  route: { id: string; category: string; token: string },
  opts?: FetchOptions
): Promise<RouteMarketData | null> {
  try {
    if (route.category === "liquid-staking") {
      const [list, record] = await Promise.all([
        MarketDataAPI.pegList(opts).catch(() => null),
        MarketDataAPI.record(route.id, opts).catch(() => null),
      ])
      const peg = list?.tokens.find((token) => token.id === route.id) ?? null
      if (!peg && !record) return null
      return { peg, record, stable: null, attribution: list?.attribution ?? record?.attribution ?? null }
    }
    const list = await MarketDataAPI.stable(opts)
    const stable = list.stables.find((s) => s.symbol === route.token) ?? null
    return stable ? { peg: null, record: null, stable, attribution: list.attribution } : null
  } catch {
    return null
  }
}
