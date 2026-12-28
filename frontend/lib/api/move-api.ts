// lib/api/move-api.ts

import { getFullUrl } from "./yield-api"
import type { DepositToken, DepositTransaction } from "./deposit-api"

// Moving a position into another route. For the same token: a staking token to a staking token is one swap, anything
// with lending in it is a withdrawal and a deposit. Across tokens: a withdrawal first out of a position, one swap, a
// deposit last into a position. Legs share a signature when they fit one transaction: `groups` says which.
export type MoveLeg = "withdraw" | "swap" | "deposit"

export interface MoveQuote {
  from: string
  to: string
  kind: "swap" | "two-step" | "cross"
  steps: 1 | 2 | 3 // signatures: groups.length
  legs: MoveLeg[]
  groups?: MoveLeg[][] // the legs each signature carries, in order. Left out by an older API: one leg a signature
  token: string // the old route's token, what values and costs are counted in
  toToken: string // the new route's token
  inputToken: DepositToken // what leaves the position
  inAmount: string
  outputToken: DepositToken // what the new route holds
  outAmount: string
  minOutAmount: string
  held: string // the whole position, in inputToken
  valueIn: string // in `token`
  valueOut: string // in `toToken`
  cost: string // valueIn - valueOut, in `token`. At or below zero: the move costs nothing
  fromApy: number
  toApy: number
  extraPerYear: string // in `token`, at today's APYs. Negative: the new route earns less
  breakEvenDays: number | null // 0: no cost to make back. null: the new route earns less, or the token changes
  priceImpactPct: number
  routeLabels: string[]
  beat?: { label: string; bps: number } // the next best route Hermes checked, and how much less it pays
  rentBackSol: string | null // a full exit closes the account and returns its rent
  available: string | null // lending: what can leave the old route right now
  firstKaminoDeposit: boolean // step 2 into Kamino Lend may pay one-time account rent
  jitoTipSol?: number | null // Jito tips across the move's swaps, in SOL
  setupCostSol?: string | null // a first signature that deposits: one-time rent of the accounts it opens, in SOL
}

export interface MoveTransaction {
  quote: MoveQuote
  step: 1
  steps: 1 | 2 | 3
  through?: number // legs done once this step lands, passed back to finish as `done`
  transaction: string // base64, unsigned
  lastValidBlockHeight: number
  usageId?: string | null
}

export interface MoveFinish extends Omit<DepositTransaction, "steps"> {
  step: 2 | 3
  steps: 2 | 3 // signatures in all: this step as built, the rest as expected
  leg: "swap" | "deposit"
  legs?: MoveLeg[] // every leg this step carries: a swap and the deposit after it, when they fit together
  through?: number
  final: boolean // the step that lands in the new route
  received: string // what the step before paid into the wallet, in the token it paid
  kept: string | null // SOL left in the wallet for fees and rent
  value: string // what lands in the new route is worth, in its token
}

export interface MoveParams {
  from: string
  to: string
  amount?: string
  all?: boolean // the whole position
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
  if (!res.ok || !json?.success) throw new Error(json?.error || "Move request failed")
  return json.data as T
}

export const MoveAPI = {
  quote: (params: MoveParams, signal?: AbortSignal) => post<MoveQuote>("/api/move/quote", params, signal),
  build: (params: MoveParams) => post<MoveTransaction>("/api/move/build", params),
  // The next step, built from what the confirmed step before paid into the wallet: a swap, or the deposit
  finish: (params: MoveParams & { signature: string; step?: number; done?: number }) => post<MoveFinish>("/api/move/finish", params),
}
