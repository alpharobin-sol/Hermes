"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { formatTokenAmount, type Token } from "./tokens"
import { radioKeys, radioTab } from "./spoken"
import type { BalanceIssue } from "./deposit-panel"

// Pay with (Engine III, capital routing, part one): deposit into a route with another token than its own, SOL into a
// USDC route or USDC into a SOL route. The amount stays in the route's token, so the live quotes, caps and earnings read
// as before; Hermes works out what to pay. A route that puts a token in the wallet (staking tokens, Jupiter Lend) is one
// Jupiter swap straight into it. A position (Kamino Lend, Kamino vaults, Project 0) is a swap, then the deposit of what
// landed: two signatures. The estimate here is an exact-out quote this browser takes from Jupiter itself (Jupiter limits
// requests per IP, and the API's key is kept for builds); the review shows the API's own quote, the one it builds.

const JUPITER_QUOTE = "https://lite-api.jup.ag/swap/v1/quote"
export const PAY_MINTS: Record<string, { mint: string; decimals: number }> = {
  SOL: { mint: "So11111111111111111111111111111111111111112", decimals: 9 },
  USDC: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
  JupUSD: { mint: "JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD", decimals: 6 },
}
const DEBOUNCE_MS = 400
const MAX_RESET_WAIT_MS = 3000
// The share buttons ask for a little less than the balance buys, so the API's own quote a moment later still fits
const QUICK_MARGIN = 0.995

async function jupiterQuote(input: string, output: string, raw: bigint, mode: "ExactIn" | "ExactOut", signal?: AbortSignal) {
  const from = PAY_MINTS[input]
  const to = PAY_MINTS[output]
  if (!from || !to || raw <= BigInt(0)) return null
  const params = new URLSearchParams({ inputMint: from.mint, outputMint: to.mint, amount: raw.toString(), swapMode: mode, slippageBps: "50" })
  let res = await fetch(`${JUPITER_QUOTE}?${params}`, { signal })
  // Over the limit: wait for Jupiter's reset (at most 3 seconds) and try once more
  if (res.status === 429) {
    const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000
    const wait = Number.isFinite(reset) && reset > Date.now() ? Math.min(MAX_RESET_WAIT_MS, reset - Date.now()) : 1500
    await new Promise((resolve) => setTimeout(resolve, wait))
    res = await fetch(`${JUPITER_QUOTE}?${params}`, { signal })
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.inAmount || !json?.outAmount) throw new Error("No price right now")
  return { inAmount: Number(json.inAmount) / 10 ** from.decimals, outAmount: Number(json.outAmount) / 10 ** to.decimals }
}

const toRaw = (amount: number, symbol: string) => BigInt(Math.floor(amount * 10 ** (PAY_MINTS[symbol]?.decimals ?? 0)))
const floorTo = (value: number, places: number) => Math.floor(value * 10 ** places) / 10 ** places

export interface PayEstimate {
  amount: number | null // what the deposit costs in the token paid with, about
  status: "idle" | "loading" | "ready" | "error"
}

const IDLE: PayEstimate = { amount: null, status: "idle" }

// About what `amount` of the route's token costs in the token paid with, a moment after typing stops
export function usePayEstimate(pay: string | null, token: string, amount: number): PayEstimate {
  const [estimate, setEstimate] = useState<PayEstimate>(IDLE)
  useEffect(() => {
    if (!pay || amount <= 0) {
      setEstimate(IDLE)
      return
    }
    const controller = new AbortController()
    setEstimate((current) => ({ amount: current.amount, status: "loading" }))
    const timer = setTimeout(() => {
      jupiterQuote(pay, token, toRaw(amount, token), "ExactOut", controller.signal)
        .then((quote) => setEstimate(quote ? { amount: quote.inAmount, status: "ready" } : IDLE))
        .catch(() => {
          if (!controller.signal.aborted) setEstimate({ amount: null, status: "error" })
        })
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [pay, token, amount])
  return estimate
}

// A share of what can be paid, in the route's token: what it buys on Jupiter, a little under. Null without a price.
export async function payQuickAmount(pay: string, token: string, spendable: number, share: number): Promise<number | null> {
  if (spendable <= 0) return 0
  try {
    const quote = await jupiterQuote(pay, token, toRaw(spendable * share, pay), "ExactIn")
    return quote ? floorTo(quote.outAmount * QUICK_MARGIN, token === "SOL" ? 4 : 2) : null
  } catch {
    return null
  }
}

export interface PayWithState {
  options: Token[] // the route's own token first, then the others, with balances
  pay: Token | null // null: the route's own token
  onPay: (symbol: string | null) => void
  estimate: PayEstimate
  steps: 1 | 2 | null // from the route: one swap, or a swap then the deposit
  reserve: number // SOL kept back when paying in SOL, or needed beside another token
  spendable: number // in the token paid with
}

// "Pay with": the route's own token, or another the wallet holds. A row like the amount's label, a toggle of pills.
export function PayWithPicker({ state, token, route }: { state: PayWithState; token: string; route: YieldRoute }) {
  const paying = state.pay !== null
  // A route whose token sits in the wallet (staking, Jupiter Lend) is one swap into it. A position takes a swap and a
  // deposit, in one signature when they fit together
  const held = !!route.receipt
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span id="pay-with-label" className="label-caps">
          Pay with
        </span>
        <div role="radiogroup" onKeyDown={radioKeys} aria-labelledby="pay-with-label" className="segmented pill-32">
          {state.options.map((option) => {
            const own = option.symbol === token
            const active = own ? !paying : state.pay?.symbol === option.symbol
            return (
              <button
                key={option.symbol}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={radioTab(active, 0)}
                onClick={() => state.onPay(own ? null : option.symbol)}
                className={cn(
                  "pill text-small font-medium transition-colors",
                  active ? "bg-card text-foreground dark:bg-secondary" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Image src={option.icon} alt="" width={20} height={20} className="pill-icon" />
                <span>{option.symbol}</span>
              </button>
            )
          })}
        </div>
      </div>
      {paying && (
        <p className="m-0 text-small text-muted-foreground" aria-live="polite">
          {state.estimate.status === "ready" && state.estimate.amount !== null && (
            <>
              You pay about{" "}
              <span className="font-medium text-foreground">
                {formatTokenAmount(state.estimate.amount, state.pay!.symbol)} {state.pay!.symbol}
              </span>
              .{" "}
            </>
          )}
          {state.estimate.status === "loading" && `Pricing it in ${state.pay!.symbol}... `}
          {state.estimate.status === "error" && `No ${state.pay!.symbol} price right now. The review shows it. `}
          {held
            ? `Swapped into ${route.receipt} on Jupiter: one signature. `
            : state.steps === 2
              ? `Swapped to ${token} on Jupiter, then deposited: two signatures. `
              : `Swapped to ${token} on Jupiter and deposited: one signature. `}
          <Link
            href="/docs/pay-with"
            className="whitespace-nowrap underline underline-offset-2 transition-colors duration-150 hover:text-foreground"
          >
            How it works
          </Link>
        </p>
      )}
    </div>
  )
}

// Why the wallet can't pay: more than it holds, or into the SOL kept for fees. Like AmountMessages, in the token paid.
export function PayMessages({
  state,
  balanceIssue,
  solShort,
}: {
  state: PayWithState
  balanceIssue: BalanceIssue
  solShort: number | null
}) {
  const pay = state.pay!
  return (
    <div role="status" className="contents">
      {balanceIssue && (
        <p className="text-small text-destructive">
          {balanceIssue === "insufficient"
            ? `Not enough ${pay.symbol}. You have ${formatTokenAmount(pay.balance, pay.symbol)} ${pay.symbol}.`
            : `Keep ${state.reserve} SOL for fees and the accounts this deposit opens. You can pay up to ${formatTokenAmount(state.spendable, "SOL")} SOL.`}
        </p>
      )}
      {solShort !== null && (
        <p className="text-small text-warning">
          Paying with {pay.symbol} needs about {state.reserve} SOL for fees and accounts. You have {formatTokenAmount(solShort, "SOL")} SOL.
        </p>
      )}
    </div>
  )
}
