"use client"

import { useEffect, useState } from "react"
import { AlertCircle, Clock, Loader2, RotateCw } from "lucide-react"

import { cn } from "@/lib/utils"
import { IS_DEVNET } from "@/lib/network"
import type { YieldRoute } from "@/lib/api/yield-api"
import { exitStat } from "@/lib/route-copy"
import { SCORE_EXCLUDES, riskLevel } from "./safety"

// The parts every review shares, so a single deposit, a deposit paid with another token and a split read the same:
// how fresh the quote is, then the route's terms. Kept free of wallet hooks so the fixtures page renders them as they
// are (app/(app)/app/review-fixtures).

// A swap's price moves within seconds; a direct deposit mints at the protocol's rate, which moves far slower
export const STALE_SWAP_QUOTE_MS = 30_000
export const STALE_DIRECT_QUOTE_MS = 120_000

export type QuoteState =
  | { kind: "quoting" }
  | { kind: "ready"; at: number; staleAfter: number }
  | { kind: "failed"; reason: string }

export function useQuoteAge(state: QuoteState) {
  const at = state.kind === "ready" ? state.at : null
  const staleAfter = state.kind === "ready" ? state.staleAfter : 0
  const [now, setNow] = useState(() => Date.now())
  // Ticks once a second while a quote is on screen; keyed on the quote's time, so a render doesn't restart it
  useEffect(() => {
    if (at === null) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [at])
  if (at === null) return { seconds: null, stale: false }
  const age = Math.max(0, now - at)
  return { seconds: Math.floor(age / 1000), stale: age > staleAfter }
}

// One line under the amounts: quoting, how old the quote is, stale, or failed. A failed or stale quote says so in
// words and offers a new one; it never reads as a zero or as done.
export function QuoteStatus({
  state,
  stale,
  seconds,
  onRefresh,
  disabled,
}: {
  state: QuoteState
  stale: boolean
  seconds: number | null
  onRefresh: () => void
  disabled?: boolean
}) {
  if (state.kind === "quoting") {
    return (
      <p className="m-0 flex items-center gap-2 text-small text-muted-foreground" aria-live="polite">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        Getting a live quote
      </p>
    )
  }
  if (state.kind === "failed") {
    return (
      <div role="alert" className="flex items-start gap-2.5 rounded-row border border-destructive-line bg-destructive-surface px-3.5 py-3 text-small text-destructive">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 select-text">
          <span className="font-semibold">Quote failed.</span> {state.reason}
        </span>
        <button type="button" onClick={onRefresh} disabled={disabled} className="shrink-0 font-semibold underline underline-offset-2">
          Try again
        </button>
      </div>
    )
  }
  return (
    <p
      className={cn("m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-small", stale ? "text-warning" : "text-muted-foreground")}
      aria-live="polite"
    >
      <Clock className="size-3.5" aria-hidden="true" />
      {stale ? (
        <span>
          <span className="font-semibold">Stale quote.</span> It is {seconds} seconds old; get a new one before you confirm.
        </span>
      ) : (
        <span>Live quote, {seconds === 0 ? "just now" : `${seconds} s ago`}.</span>
      )}
      <button
        type="button"
        onClick={onRefresh}
        disabled={disabled}
        className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-2 hover:underline disabled:opacity-50"
      >
        <RotateCw className="size-3" aria-hidden="true" />
        Refresh
      </button>
    </p>
  )
}

function Term({ label, value, note, tone }: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: "warning" }) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex justify-between gap-4">
        <dt className="shrink-0 text-muted-foreground">{label}</dt>
        <dd className={cn("m-0 text-right font-medium", tone === "warning" && "text-warning")}>{value}</dd>
      </div>
      {note && <dd className="m-0 text-micro text-muted-foreground">{note}</dd>}
    </div>
  )
}

// The route's terms in the review: its score with what it leaves out, the exit, the beta limit, the fees with Hermes's
// own apart from the network's, and how many times the wallet will ask. A review that lists its signatures
// (approval-steps.tsx) leaves `approvals` out: the list carries the count, the build's once there is one.
export function ReviewTerms({
  route,
  approvals,
  approvalsNote,
  networkNote,
  className,
}: {
  route: YieldRoute
  approvals?: number
  approvalsNote?: string
  networkNote?: string // rent, a Jito tip: what this deposit adds to the network's fee
  className?: string
}) {
  const exit = exitStat(route)
  const level = riskLevel(route)
  return (
    <dl className={cn("m-0 flex flex-col gap-2.5 border-t border-hairline pt-4 text-small", className)}>
      <Term
        label="Route score"
        value={route.safety ? `${route.safety.score}/100 · ${level.label} risk` : "Not scored right now"}
        note={`${SCORE_EXCLUDES}.`}
      />
      <Term label="Exit" value={exit?.value ?? "Not read yet"} note={exit?.label} />
      {route.deposit === "beta" && !IS_DEVNET && route.depositCap != null && (
        <Term label="Limit while in beta" value={`${route.depositCap.toLocaleString()} ${route.token} per deposit`} />
      )}
      <Term label="Hermes fee" value="None" note="No Hermes fee today. If that changes, Docs and the route will say so." />
      <Term label="Network costs" value="Paid in SOL" note={networkNote ?? "Solana's fee and a priority fee, shown in your wallet before you approve."} />
      {approvals !== undefined && <Term label="Wallet approvals" value={approvals} note={approvalsNote} />}
    </dl>
  )
}
