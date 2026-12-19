// lib/api/claim-api.ts: claim links (backend/src/api/claim.ts). Only the link wallet's public address is ever sent.

import { getFullUrl } from "./yield-api"

export interface ClaimTerms {
  capUsd: number
  routes: { routeId: string; symbol: string; mint: string }[]
}

export interface GiftBuild {
  transaction: string
  routeId: string
  symbol: string
  amount: string
  value: string
  valueToken: string
  usd: number | null
  fundingSol: string
  lastValidBlockHeight: number
  usageId: string | null
}

export interface LinkHolding {
  routeId: string
  routeName: string
  symbol: string
  amount: string
  value: string
  valueToken: string
  usd: number | null
  apy: number | null
}

export interface LinkContents {
  status: "ready" | "empty" | "unknown"
  holdings: LinkHolding[]
}

export interface ClaimBuild {
  transaction: string
  routeId: string
  symbol: string
  amount: string
  value: string
  valueToken: string
  reclaim: boolean
  lastValidBlockHeight: number
  usageId: string | null
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(getFullUrl(path), {
    ...init,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  })
  const body = await res.json().catch(() => null)
  if (!res.ok || !body?.success) throw new Error(body?.error || `Hermes couldn't answer (${res.status}). Try again shortly.`)
  return body.data as T
}

export const ClaimAPI = {
  terms: () => call<ClaimTerms>("/api/claim/terms"),
  gift: (body: { sender: string; link: string; routeId: string; amount?: string; all?: boolean }) =>
    call<GiftBuild>("/api/claim/gift", { method: "POST", body: JSON.stringify(body) }),
  contents: (link: string) => call<LinkContents>(`/api/claim/${link}`),
  claim: (body: { link: string; recipient: string; reclaim?: boolean }) =>
    call<ClaimBuild>("/api/claim/build", { method: "POST", body: JSON.stringify(body) }),
}
