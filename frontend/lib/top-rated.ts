import type { YieldRoute } from "@/lib/api/yield-api"

// Top rated: routes that score 80 or more and whose reserve isn't nearly all borrowed or held back (risk level low).
// The app opens on them, and the landing page shows them. Kept outside client components so the server can use it.
export const TOP_RATED_MIN_SCORE = 80

// The API decides, since the line can move in the admin and a route can be kept out after an exploit. Older API
// answers without the field fall back to the rule.
export function isTopRated(route: YieldRoute): boolean {
  if (typeof route.topRated === "boolean") return route.topRated
  return !!route.safety && route.safety.score >= TOP_RATED_MIN_SCORE && route.risk === "low"
}

// Paused in the admin: no new deposits, Withdraw still works
export function routePaused(route: YieldRoute): boolean {
  return route.status === "paused" || route.status === "delisted"
}
