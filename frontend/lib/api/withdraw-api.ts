// lib/api/withdraw-api.ts

import { getFullUrl } from "./yield-api"
import type { DepositToken } from "./deposit-api"

// What a withdrawal from a position returns. The API reads the wallet's position and the reserve's liquidity.
export interface WithdrawQuote {
  routeId: string
  // jupiter-swap: one swap out of a token in the wallet. direct: the protocol's own withdrawal. withdraw-swap: the
  // protocol's withdrawal, then a swap of what it paid out into another token: one transaction when both fit (steps 1),
  // else two signatures. A quote's steps are expected, a build's are what was built.
  method: "jupiter-swap" | "direct" | "withdraw-swap"
  steps: 1 | 2
  inputToken: DepositToken // what leaves the position: the staking token, or the lent token
  outputToken: DepositToken // what lands in the wallet
  inAmount: string
  outAmount: string
  minOutAmount: string
  priceImpactPct: number
  slippageBps: number
  routeLabels: string[]
  beat?: { label: string; bps: number } // the next best route Hermes checked, and how much less it pays
  value: string | null // a token in the wallet: what it is worth in the route's token (a staking token in its pool)
  held: string // the whole position, in inputToken
  available: string | null // lending: what can leave right now
  position: string | null // lending: "Kamino Lend" or "Jupiter Lend"
  rentBackSol: string | null // a full exit closes the account and returns its rent
  withdrawn: string | null // withdraw-swap: what step 1 pays out, in the route's token
  cost: number | null // into another token: the share of the value lost at market prices (negative: worth more)
  jitoTipSol?: number | null // a swap's Jito tip, in SOL
  leftover?: string | null // withdraw-swap in one transaction: the hair of the route's token left in the wallet
}

export interface WithdrawTransaction {
  quote: WithdrawQuote
  transaction: string // base64, unsigned
  lastValidBlockHeight: number
  usageId?: string | null
}

// Step 2 of a withdrawal into another token: the swap of what step 1 paid into the wallet
export interface WithdrawFinish {
  transaction: string // base64, unsigned
  lastValidBlockHeight: number
  received: string // what step 1 paid in, in the route's token
  swapped: string // what the swap sells of it
  kept: string | null // SOL left in the wallet for fees, when it held little else
  outputToken: DepositToken
  outAmount: string
  minOutAmount: string
  cost: number
  routeLabels: string[]
  beat?: { label: string; bps: number } // the next best route Hermes checked, and how much less it pays
  jitoTipSol?: number | null
  usageId?: string | null
}

export interface WithdrawParams {
  routeId: string
  amount?: string
  all?: boolean // the whole position
  receive?: string // the token to land, when not the route's own
  userPublicKey: string
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(getFullUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.success) throw new Error(json?.error || "Withdrawal request failed")
  return json.data as T
}

export const WithdrawAPI = {
  quote: (params: WithdrawParams, signal?: AbortSignal) => post<WithdrawQuote>("/api/withdraw/quote", params, signal),
  build: (params: WithdrawParams) => post<WithdrawTransaction>("/api/withdraw/build", params),
  // Step 2 of a withdrawal into another token: the swap of what the confirmed step 1 paid into the wallet
  finish: (params: WithdrawParams & { signature: string }) => post<WithdrawFinish>("/api/withdraw/finish", params),
}
