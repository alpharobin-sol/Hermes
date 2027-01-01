"use client"

import { useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import type { RouteQuote } from "@/lib/api/deposit-api"
import { estimatedReturn, formatEarned, type Horizon } from "../live-quotes"
import { riskLevel } from "../safety"

// The figures Compare shows for a route, kept apart on purpose: today's APY is what the protocol pays now, the
// projected net is what the deposit would leave over the horizon at that APY once entry and exit costs are taken off.
// A figure Hermes can't work out says why in words; it never reads as zero.

export type NetFigure =
  | { kind: "pending" } // a staking token's exit cost hasn't loaded, so the horizon can't be counted honestly
  | { kind: "no-quote"; reason: string | null } // this amount can't go in right now (over a cap, price impact)
  | { kind: "rate"; share: number } // no amount yet: the share over the horizon, exit cost off, entry cost unknown
  | { kind: "amount"; value: number; share: number; entryKnown: boolean }

export function projectedNet(route: YieldRoute, amount: number, quote: RouteQuote | undefined, horizon: Horizon): NetFigure {
  if (!(amount > 0)) {
    const share = estimatedReturn(route, 1, undefined, horizon)
    return share === null ? { kind: "pending" } : { kind: "rate", share }
  }
  if (quote && !quote.quote) return { kind: "no-quote", reason: quote.error }
  const value = estimatedReturn(route, amount, quote, horizon)
  if (value === null) return { kind: "pending" }
  return { kind: "amount", value, share: value / amount, entryKnown: !!quote?.quote }
}

export const formatShare = (share: number) => `${share < 0 ? "−" : "+"}${Math.abs(share * 100).toFixed(2)}%`

// "Just now", "6 min ago", "2 h ago". Hermes reads every route every 10 minutes, so past 30 the figure is stale.
export const STALE_MS = 30 * 60 * 1000

export function dataAge(updatedAt: string, now: number): { text: string; stale: boolean } | null {
  const at = Date.parse(updatedAt)
  if (Number.isNaN(at)) return null
  const minutes = Math.max(0, Math.floor((now - at) / 60_000))
  const text = minutes < 1 ? "Just now" : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`
  return { text, stale: now - at > STALE_MS }
}

// The clock the ages count from, ticking every 30 seconds
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

// The Safety Score with its risk level in words beside the colour, never colour alone
export function ScoreFigure({ route, className }: { route: YieldRoute; className?: string }) {
  if (!route.safety) return <span className={cn("text-small text-muted-foreground", className)}>Not scored</span>
  const level = riskLevel(route)
  return (
    <span className={cn("inline-flex items-baseline gap-2", className)}>
      <span className="figure text-body font-semibold text-foreground">{route.safety.score}</span>
      <span className="inline-flex items-center gap-1.5 text-small text-muted-foreground">
        <span aria-hidden="true" className={cn("size-1.5 translate-y-[-1px] rounded-full", level.color)} />
        {level.label} risk
      </span>
    </span>
  )
}

// A projected net figure as text, with the unit words a screen reader and a phone need
export function NetText({ figure, token, className }: { figure: NetFigure; token: string; className?: string }) {
  switch (figure.kind) {
    case "pending":
      return <span className={cn("text-small text-muted-foreground", className)}>Pending</span>
    case "no-quote":
      return (
        <span className={cn("text-small font-medium text-warning", className)} title={figure.reason ?? undefined}>
          No quote
        </span>
      )
    case "rate":
      return <span className={cn("figure", className)}>{formatShare(figure.share)}</span>
    case "amount":
      return (
        <span className={cn("figure", className)}>
          {formatEarned(figure.value, token)} {token}
        </span>
      )
  }
}
