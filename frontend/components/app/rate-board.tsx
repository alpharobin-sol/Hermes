"use client"

import { useState } from "react"

import type { RiskTier, YieldRoute } from "@/lib/api/yield-api"
import { HIGH_UTILIZATION, borrowedPercent, exitTight, typeLabel, withdrawablePercent } from "@/lib/route-copy"
import { RouteLogo } from "@/components/route-logo"
import { bestQuoteRoute, estimatedReturn, formatEarned, horizonSuffix, type Horizon, type LiveQuotes } from "./live-quotes"
import { Spoken } from "./spoken"
import { bestApyRoute } from "./safety"
import type { MatchPrefs } from "./match"

export const RISK_LEVELS: { value: RiskTier; label: string; color: string; text: string }[] = [
  { value: "low", label: "Low", color: "bg-success", text: "text-success" },
  { value: "moderate", label: "Moderate", color: "bg-warning", text: "text-warning" },
  { value: "high", label: "High", color: "bg-destructive", text: "text-destructive" },
]

// The route type as shown, from the shared route words
export { typeLabel }

// Borrowed share, what can leave now and when the exit is tight, from the shared route words
export { HIGH_UTILIZATION, borrowedPercent, exitTight, withdrawablePercent }

export function formatApy(route: YieldRoute): string {
  return `${(route.apy * 100).toFixed(2)}%`
}

// The route's protocol logo in a circle (its two letters while a protocol has no logo file)
export function Medallion({ route, className }: { route: YieldRoute; className?: string }) {
  return <RouteLogo routeId={route.id} name={route.name} className={className} />
}

// The route the list marks best: the best quote for the amount once quotes are in. Until then the best APY, or under
// Help me choose the top match. Shared by the route list (compare/route-list.tsx) and the onboarding.
export function boardBest(routes: YieldRoute[], amount: number, live: LiveQuotes, horizon: Horizon, match: MatchPrefs | null) {
  const quoted = amount > 0 ? bestQuoteRoute(routes, amount, live, horizon) : null
  return { quoted, best: quoted ?? (match ? (routes[0] ?? null) : bestApyRoute(routes)) }
}

// The best quote, said once for each amount and time, not again at every refresh
export function BestQuoteSpoken({ token, amount, horizon, best, live }: { token: string; amount: number; horizon: Horizon; best: YieldRoute | null; live: LiveQuotes }) {
  const key = `${token}:${amount}:${horizon}`
  const [said, setSaid] = useState({ key: "", text: "" })
  const earned = best && amount > 0 && live.status === "ready" ? estimatedReturn(best, amount, live.byRoute[best.id], horizon) : null
  if (said.key !== key && best && earned !== null && earned > 0) {
    setSaid({ key, text: `Best quote: ${best.name}, ${formatEarned(earned, token)} ${token} ${horizonSuffix(horizon)}.` })
  }
  return <Spoken>{said.key === key ? said.text : ""}</Spoken>
}
