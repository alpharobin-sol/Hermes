// lib/api/token-api.ts
// $HERMES as the API reads it for the /token page (backend/src/services/hermes-token.ts): the mint on chain, the market
// from Jupiter, where it trades from DEX Screener, who holds it on chain and burns from the burn wallet. Each part is
// null when its source fails, and the page leaves it out.

import { getFullUrl } from "./yield-api"

export interface TokenChainFacts {
  program: "token" | "token-2022"
  decimals: number
  supply: number
  supplyRaw: string
  mintAuthority: string | null
  freezeAuthority: string | null
  readAt: string
}

export interface TokenMarket {
  source: "Jupiter"
  name: string
  symbol: string
  priceUsd: number | null
  marketCapUsd: number | null
  liquidityUsd: number | null
  holders: number | null
  change24h: number | null // a share: 0.138 is 13.8% up
  volume24hUsd: number | null
  buys24h: number | null
  sells24h: number | null
  launchpad: string | null
  launchedAt: string | null
  graduatedAt: string | null
  readAt: string
}

export interface TokenPool {
  dex: string
  address: string
  url: string
  quote: string
  priceUsd: number | null
  liquidityUsd: number | null
  volume24hUsd: number | null
  openedAt: string | null
}

export type TokenHolderKind = "launch-pool" | "pool" | "program" | "burn" | "wallet"

export interface TokenHolder {
  rank: number
  owner: string
  kind: TokenHolderKind
  name: string | null
  amount: number
  share: number
}

export interface TokenHolders {
  count: number
  inPools: number
  top: TokenHolder[]
  readAt: string
}

export interface TokenBurns {
  wallet: string
  total: number
  records: { signature: string; at: string | null; amount: number }[]
}

export interface HermesToken {
  mint: string
  chain: TokenChainFacts | null
  market: TokenMarket | null
  pools: TokenPool[] | null
  holders: TokenHolders | null
  burns: TokenBurns | null
}

// On the server, kept 5 minutes like the page. Null when the API doesn't answer.
export async function getHermesToken(): Promise<HermesToken | null> {
  try {
    const res = await fetch(getFullUrl("/api/token"), { next: { revalidate: 300 }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return null
    const body = (await res.json()) as { success?: boolean; token?: HermesToken }
    return body.success && body.token ? body.token : null
  } catch {
    return null
  }
}
