import type { YieldRoute } from "@/lib/api/yield-api"
import { routePaused } from "@/lib/top-rated"

// Which live routes the landing page's worked examples show. Plain functions, so the server page can pick them.

const bySafety = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy

// The best scored route with every part read, staking first: its parts all carry sources
export function scoreExampleRoute(routes: YieldRoute[]): YieldRoute | null {
  const scored = routes.filter((route) => route.safety && route.safety.parts.length > 0 && !routePaused(route)).sort(bySafety)
  return scored.find((route) => route.category === "liquid-staking") ?? scored[0] ?? null
}
