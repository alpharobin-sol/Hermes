"use client"

import type { YieldRoute } from "@/lib/api/yield-api"
import { routePath } from "@/lib/route-copy"
import { RouteColumnHeads, RouteLinkRow } from "@/components/app/compare/route-list"
import { projectedNet, useNow } from "@/components/app/compare/figures"

// Compare's rows as links to each route's page, for /routes and a route page's neighbours. With no amount, the net
// column is a share of one token over a year, before any entry swap. currentId marks the page's own route.
export function RoutesTable({ routes, currentId, label }: { routes: YieldRoute[]; currentId?: string; label: string }) {
  const now = useNow()
  return (
    <nav aria-label={label} className="@container panel overflow-hidden">
      <RouteColumnHeads amount={0} horizonLong="1 year" className="pe-9 md:pe-10" />
      {routes.map((route) => (
        <RouteLinkRow
          key={route.id}
          route={route}
          href={routePath(route)}
          tag={route.id === currentId ? "This route" : null}
          net={projectedNet(route, 0, undefined, "1y")}
          horizon="1y"
          now={now}
        />
      ))}
    </nav>
  )
}
