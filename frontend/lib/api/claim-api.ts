// lib/api/claim-api.ts: claim links (backend/src/api/claim.ts). Only the link wallet's public address is ever sent.

import { ClaimError } from "../claim-links"
import { getFullUrl } from "./yield-api"

export interface ClaimTerms {
  capUsd: number | null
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
  sponsored?: boolean // the sender covered the claim's fee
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
  sponsored?: boolean
  lastValidBlockHeight: number
  usageId: string | null
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(getFullUrl(path), {
    ...init,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    })
  } catch {
    throw new ClaimError("Hermes couldn't be reached. Check your connection and try again. Nothing has moved.")
  }
  const body = await res.json().catch(() => null)
  // Hermes's own refusals are written for people; a failure on its side reads the same, in plain words
  if (!res.ok || !body?.success) {
    const message = typeof body?.error === "string" ? body.error : ""
    throw new ClaimError(
      message && res.status < 500 && !/^Failed to /.test(message)
        ? message
        : "Hermes couldn't get this ready just now. Nothing has moved. Try again in a minute."
    )
  }
  return body.data as T
}

export const ClaimAPI = {
  terms: () => call<ClaimTerms>("/api/claim/terms"),
  gift: (body: { sender: string; link: string; routeId: string; amount?: string; all?: boolean; sponsor?: boolean }) =>
    call<GiftBuild>("/api/claim/gift", { method: "POST", body: JSON.stringify(body) }),
  contents: (link: string) => call<LinkContents>(`/api/claim/${link}`),
  claim: (body: { link: string; recipient: string; reclaim?: boolean }) =>
    call<ClaimBuild>("/api/claim/build", { method: "POST", body: JSON.stringify(body) }),
}
