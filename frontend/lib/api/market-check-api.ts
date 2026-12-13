// lib/api/market-check-api.ts
// The Market check as Hermes serves it to its own apps (the API's services/market-check.ts): who controls a route's
// tokens, where a staking token trades and how deep, and CoinGecko's prices for checking every swap. CoinGecko's terms
// keep this data out of Hermes's public API: it shows only on Hermes's pages, credited wherever it shows.

import { getFullUrl } from "./yield-api"
import type { Attribution } from "./market-data-api"

export type AuthorityKind = "none" | "program" | "key"

export interface Authority {
  coingecko: "yes" | "no" | null // GeckoTerminal's flag
  chain: AuthorityKind | null // Hermes's read of the mint account, null when the chain couldn't be read
  address: string | null
  stakePool: boolean // the route's own stake pool program
}

export interface TokenControl {
  mint: string
  symbol: string
  role: "deposit" | "hold"
  issuer: string | null
  mintAuthority: Authority
  freezeAuthority: Authority
  honeypot: boolean | null
  developerShare: number | null
  holders: { count: number; top10: number | null } | null
}

export interface Venue {
  name: string
  onchain: boolean
  pairs: string[]
  volume24hUsd: number
  sellTo2pctUsd: number | null
  spread: number | null
}

export interface Venues {
  list: Venue[]
  more: number
  total: { volume24hUsd: number; sellTo2pctUsd: number; exchanges: number; onchain: number }
}

export interface ExitLiquidity {
  nowSol: number
  highSol: number
  pools: number
  trackedHours: number
  drain: { nowSol: number; highSol: number; highAt: string; drop: number } | null
}

export interface MarketCheck {
  routeId: string
  tokens: TokenControl[]
  venues: Venues | null
  venuesNote: string | null
  liquidity: ExitLiquidity | null
  attribution: Attribution
  onchainAttribution: Attribution
  checkedAt: string
}

export interface MarketPrice {
  symbol: string
  usd: number
  updatedAt: string | null
  stale: boolean
}

type FetchOptions = { signal?: AbortSignal; revalidate?: number }

async function get<T>(path: string, pick: (json: any) => T, opts?: FetchOptions): Promise<T> {
  const res = await fetch(getFullUrl(path), {
    ...(opts?.revalidate != null ? { next: { revalidate: opts.revalidate } } : { cache: "no-cache" as RequestCache }),
    signal: opts?.signal,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json?.success === false) throw new Error(json?.error || "The market check is unavailable right now")
  return pick(json)
}

export const MarketCheckAPI = {
  check: (id: string, opts?: FetchOptions) => get<MarketCheck>(`/api/market-check/${encodeURIComponent(id)}`, (json) => json.check, opts),
  prices: (mints: string[], opts?: FetchOptions) =>
    get<{ prices: Record<string, MarketPrice>; attribution: Attribution }>(
      `/api/market-check/prices?mints=${mints.map(encodeURIComponent).join(",")}`,
      (json) => ({ prices: json.prices ?? {}, attribution: json.attribution }),
      opts
    ),
}
