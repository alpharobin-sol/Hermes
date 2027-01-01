import type { YieldRoute } from "@/lib/api/yield-api"
import { routeSlug } from "@/lib/route-copy"

// Comparison pages: one per pair of routes on the same token, at /compare/<a>-vs-<b>, the two slugs in alphabetical
// order so each pair has one address. Routes on different tokens aren't compared: they don't answer the same search.
export function comparePairs(routes: YieldRoute[]): [YieldRoute, YieldRoute][] {
  const pairs: [YieldRoute, YieldRoute][] = []
  const sorted = [...routes].sort((a, b) => routeSlug(a).localeCompare(routeSlug(b)))
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      if (sorted[i].token === sorted[j].token) pairs.push([sorted[i], sorted[j]])
    }
  }
  return pairs
}

export function compareSlug(a: YieldRoute, b: YieldRoute): string {
  const [x, y] = [routeSlug(a), routeSlug(b)].sort()
  return `${x}-vs-${y}`
}

export const comparePath = (a: YieldRoute, b: YieldRoute) => `/compare/${compareSlug(a, b)}`
