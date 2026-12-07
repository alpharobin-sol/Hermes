import type { YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, routePaused } from "@/lib/top-rated"

// Which live routes the landing page's worked examples show. Plain functions, so the server page can pick them.

const bySafety = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy

// The best scored route with every part read, staking first: its parts all carry sources
export function scoreExampleRoute(routes: YieldRoute[]): YieldRoute | null {
  const scored = routes.filter((route) => route.safety && route.safety.parts.length > 0 && !routePaused(route)).sort(bySafety)
  return scored.find((route) => route.category === "liquid-staking") ?? scored[0] ?? null
}

// Staking against lending for the same token: the trade the comparison is for. The best scored top rated route of
// each kind, or the two best scored when one kind is missing.
export function proofRoutes(routes: YieldRoute[], token = "SOL"): [YieldRoute, YieldRoute] | null {
  const pool = routes.filter((route) => route.token === token && isTopRated(route) && !routePaused(route)).sort(bySafety)
  const staking = pool.find((route) => route.category === "liquid-staking")
  const lending = pool.find((route) => route.category === "lending")
  if (staking && lending) return [staking, lending]
  return pool.length >= 2 ? [pool[0], pool[1]] : null
}
