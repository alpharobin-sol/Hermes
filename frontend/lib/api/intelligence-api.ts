import { getFullUrl } from "./yield-api"

// The Solana activity page and a route's globe (backend/src/api/intelligence.ts). Every number is worked out by the API;
// the page only draws it. CoinGecko's figures come under `observed`, Hermes's own under `metrics`.

export type ActivityWindow = "24h" | "7d" | "30d"
export const ACTIVITY_WINDOWS: ActivityWindow[] = ["24h", "7d", "30d"]
export type DatasetStatus = "current" | "stale" | "partial" | "unavailable"

export interface Attribution {
  price: { text: string; url: string }
  onchain: { text: string; url: string }
}

export interface ActivityMeta {
  status: DatasetStatus
  reason: string | null
  dataset: string
  plan: string
  trackedPools: number
  observedPools: number
  lastObservedAt: number | null
  lastDiscoveryAt: number | null
  candlesThrough: number | null
  readingsSince: number | null
  now: number
  window: ActivityWindow
  filter: { dex?: string; asset?: string }
  growthFloorUsd: number
}

export interface TokenRef {
  mint: string
  symbol: string | null
  name: string | null
}

export interface PoolRow {
  address: string
  name: string | null
  dexId: string
  dex: string
  base: TokenRef
  quote: TokenRef
  sources: string[]
  firstSeenAt: number
  observed: {
    liquidityUsd: number
    volume24hUsd: number | null
    priceChange24hPct: number | null
    buys24h: number | null
    sells24h: number | null
    createdAt: number | null
    observedAt: number
  }
  metrics: {
    window: ActivityWindow
    volumeUsd: number | null
    volumeBasis: "rolling-24h" | "full-days"
    volumeChangePct: number | null
    volumeComplete: boolean
    liquidityChange24hPct: number | null
    dailyTurnover: number | null
    activityTrendPct: number | null
    buyShare24h: number | null
    liquidityShare: number | null
  }
  links: { geckoterminal: string; explorer: string }
}

export interface Overview {
  pools: number
  assets: number
  dexes: number
  liquidityUsd: number | null
  liquidityChange24hPct: number | null
  volumeUsd: number | null
  volumeChangePct: number | null
  transactions24h: number | null
  top5LiquidityShare: number | null
  dexConcentration: number | null
  coverage: {
    pools: number
    tracked: number
    observed: number
    withWindow: number
    withLiquidityChange: number
    confidence: "high" | "partial" | "low" | "none"
  }
}

export interface DexRow {
  dexId: string
  dex: string
  pools: number
  liquidityUsd: number
  liquidityShare: number | null
  volumeUsd: number | null
  volumeShare: number | null
  volumeChangePct: number | null
}

export interface AssetRow {
  mint: string
  symbol: string | null
  name: string | null
  coinId: string | null
  pools: number
  metrics: { liquidityInPoolsUsd: number; volumeInPoolsUsd: number | null }
  observed: {
    priceUsd: number | null
    marketCapUsd: number | null
    solanaVolume24hUsd: number | null
    solanaLiquidityUsd: number | null
    change24hPct: number | null
    change7dPct: number | null
    change30dPct: number | null
    observedAt: number | null
  }
  route: boolean
}

export interface GlobePool {
  address: string
  name: string | null
  dexId: string
  liquidityUsd: number
  volumeUsd: number | null
  volumeChangePct: number | null
}

export interface PoolLink {
  from: string
  to: string
  pair: string
  weightUsd: number
}

export interface Dashboard {
  meta: ActivityMeta
  overview: Overview
  series: {
    volume: { day: number; volumeUsd: number; pools: number }[]
    liquidity: { at: number; liquidityUsd: number; pools: number }[]
  }
  dexes: DexRow[]
  assets: AssetRow[]
  pools: { liquidity: PoolRow[]; volume: PoolRow[]; growth: PoolRow[]; new: PoolRow[] }
  globe: { pools: GlobePool[]; links: PoolLink[] }
  options: { dexes: { id: string; name: string; pools: number }[]; assets: { mint: string; symbol: string | null; pools: number }[] }
  attribution: Attribution
}

export interface CountryStake {
  code: string
  stakeSol: number
  share: number
  validators: number
  rank: number
}

export interface StakeGeography {
  scope: "solana" | "route"
  route: { id: string; name: string } | null
  epoch: number | null
  readAt: number
  totalStakeSol: number
  validators: number
  located: { stakeSol: number; share: number; validators: number }
  unlocated: { stakeSol: number; share: number; validators: number }
  countries: CountryStake[]
  concentration: { top1Share: number | null; top3Share: number | null; hhi: number | null }
  countryData: { name: string; month: string; license: string; url: string }
}

export interface StakeAnswer {
  solana: StakeGeography | null
  route: StakeGeography | null
  routeApplicable: boolean
  routes: { id: string; name: string; receipt: string | null }[]
}

export interface RouteActivity {
  route: { id: string; name: string; category: string; token: string }
  stake: StakeGeography | null
  stakeScope: "route" | "solana"
  solanaStake: StakeGeography | null
  markets: {
    meta: ActivityMeta
    token: TokenRef
    overview: Overview
    asset: AssetRow | null
    dexes: DexRow[]
    pools: PoolRow[]
    globe: { pools: GlobePool[]; links: PoolLink[] }
  }
  attribution: Attribution
}

export interface PoolDetail {
  meta: ActivityMeta
  pool: PoolRow
  candles: { day: number; closeUsd: number; volumeUsd: number }[]
  candlesReadAt: number | null
  liquidity: { at: number; usd: number }[]
  attribution: Attribution
}

export interface ActivityQuery {
  window: ActivityWindow
  dex?: string
  asset?: string
}

const query = (q: ActivityQuery) => {
  const params = new URLSearchParams({ window: q.window })
  if (q.dex) params.set("dex", q.dex)
  if (q.asset) params.set("asset", q.asset)
  return params.toString()
}

async function read<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(getFullUrl(path), init)
  const body = await response.json().catch(() => null)
  if (!response.ok || !body?.success) throw new Error(body?.error ?? `The API answered ${response.status}`)
  return body as T
}

export const ActivityAPI = {
  dashboard: (q: ActivityQuery, init?: RequestInit) => read<Dashboard>(`/api/intelligence?${query(q)}`, init),
  stake: (route?: string, init?: RequestInit) =>
    read<StakeAnswer>(`/api/intelligence/stake${route ? `?route=${encodeURIComponent(route)}` : ""}`, init),
  pool: (address: string, window: ActivityWindow, init?: RequestInit) => read<PoolDetail>(`/api/intelligence/pools/${address}?window=${window}`, init),
  route: (id: string, window: ActivityWindow = "7d", init?: RequestInit) =>
    read<RouteActivity>(`/api/intelligence/route/${encodeURIComponent(id)}?window=${window}`, init),
}
