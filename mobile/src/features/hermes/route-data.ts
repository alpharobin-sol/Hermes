import { useQuery } from '@tanstack/react-query'

import { get, type Attribution, type PegState, type Route, type StakingRecord } from './api'

// What a route's page reads beyond GET /api/yields' basics, typed as the website reads it (frontend/lib/api/yield-api.ts
// and market-data-api.ts): the hold-back part by part, swap depth, the record of term changes, CoinGecko's year and
// holders for a staking token, and its live price. Kept apart from api.ts so the route page owns its own reads.

// ---- The route, with the fields the site's route details use ----

export type SolReservePartKind = 'token-account' | 'protocol-accounts' | 'swap-account' | 'fees' | 'wallet-minimum'

export interface SolReservePart {
  kind: SolReservePartKind
  sol: number
  opened?: boolean // the wallet already holds this account, so a deposit pays nothing for it
}

export interface SolReserveDetail {
  total: number
  parts: SolReservePart[]
}

// What a Jupiter swap of each size costs against the token's value in its pool, both ways. Sizes are SOL to buy and
// tokens to sell. cost: a share, below zero when the market pays more than the pool; null when no route was found.
export interface DepthPoint {
  size: number
  cost: number | null
  impact: number | null
}

export interface RouteDepth {
  at: string
  in: DepthPoint[]
  out: DepthPoint[]
}

export type RouteFull = Route & {
  solReserveParts?: SolReservePart[] | null // counted for a first deposit
  solReserveOpen?: number | null // the hold-back once the accounts are open
  depth?: RouteDepth | null // liquid staking: read every 30 minutes
}

export const full = (route: Route) => route as RouteFull

// ---- Changes to a route's terms ----

export interface MarketChange {
  at: string
  label: string
  before: string
  after: string
}

export interface RouteChanges {
  routeId: string
  since: string | null // when Hermes began keeping the route's parameters
  changes: MarketChange[] // the last 90 days, newest first
}

export function useChanges(routeId: string) {
  return useQuery({
    queryKey: ['changes', routeId],
    queryFn: () => get<RouteChanges>(`/api/yields/${encodeURIComponent(routeId)}/changes`, (json) => json.data),
    staleTime: 5 * 60_000,
  })
}

// ---- What a deposit keeps back for one wallet ----

// None for an account the wallet already holds. The address goes to Hermes for this read only, never stored.
export function useHoldBacks(address: string | undefined) {
  return useQuery({
    queryKey: ['hold-backs', address],
    queryFn: () =>
      get<Record<string, SolReserveDetail>>(`/api/deposit/hold-backs/${encodeURIComponent(address!)}`, (json) =>
        json?.data && typeof json.data === 'object' ? json.data : {},
      ),
    enabled: Boolean(address),
    staleTime: 15_000,
  })
}

// ---- CoinGecko's year and holders for a staking token ----

export interface HolderRow {
  rank: number
  name: string | null
  owner: string
  kind: 'program' | 'wallet' | null
  share: number | null
  amount: number | null
}

export interface WhoHolds {
  count: number
  top10: number | null
  updatedAt: string | null
  top?: HolderRow[] | null
  topUpdatedAt?: string | null
  programShare?: number | null // of the supply, in accounts no key controls
  trend?: {
    days: number
    from: { at: string; count: number }
    to: { at: string; count: number }
    change: number
    points: { at: string; count: number }[]
  } | null
}

export type YearRecord = StakingRecord & {
  // SOL's price in USD at the first and last close, from CoinGecko's daily prices
  solUsd?: { then: { at: string; usd: number }; now: { at: string; usd: number } } | null
}

export interface FullRecord {
  routeId: string
  record: YearRecord | null
  recordNote: string | null
  holders: WhoHolds | null
  holdersNote: string | null
  attribution: Attribution
  onchainAttribution: Attribution
}

// One read for every card that shows it: the API keeps the record 6 hours
export function useRecord(routeId: string, enabled = true) {
  return useQuery({
    queryKey: ['record', routeId],
    queryFn: () => get<FullRecord>(`/api/peg/${encodeURIComponent(routeId)}/record`, (json) => json.record),
    enabled,
    staleTime: 10 * 60_000,
  })
}

// ---- A staking token's live price ----

// From CoinGecko's price stream while someone watches it (about every 10 seconds), else its minute price. source says which.
export interface LivePeg {
  id: string
  symbol: string
  value: number | null
  market: number | null
  marketUsd: number | null
  marketAt: string | null
  marketStale: boolean
  gap: number | null
  state: PegState
  source: 'stream' | 'minute'
}

export function fetchLivePeg(routeId: string) {
  return get<LivePeg>(`/api/peg/${encodeURIComponent(routeId)}/live`, (json) => json.peg)
}
