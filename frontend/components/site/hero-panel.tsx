"use client"

import { AlertCircle } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, routePaused } from "@/lib/top-rated"
import { Mark } from "@/components/app/layout/mark"
import { ROUTE_GRID, RouteCells, RouteColumnHeads } from "@/components/app/compare/route-list"
import { projectedNet, useNow } from "@/components/app/compare/figures"
import { LiveDot } from "./live-dot"

// The product in the hero: Compare as the app draws it, in the dark theme, with today's top rated SOL routes for
// 10 SOL held a year. It's a picture of the app built from the app's own cells and live data, so nothing in it is a
// control: the land in front covers its lower rows, and a button you can't see should never take focus. The real,
// working comparison is the next section down.

const AMOUNT = 10
const SHOWN = 6

const bySafety = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy

export function HeroPanel({ routes, className }: { routes: YieldRoute[] | null; className?: string }) {
  const now = useNow()
  const shown = (routes ?? [])
    .filter((route) => route.token === "SOL" && isTopRated(route) && !routePaused(route))
    .sort(bySafety)
    .slice(0, SHOWN)
  const nets = shown.map((route) => projectedNet(route, AMOUNT, undefined, "1y"))
  const values = nets.map((net) => (net.kind === "amount" ? net.value : null))
  const best = Math.max(...values.map((value) => value ?? -Infinity))
  const bestIndex = Number.isFinite(best) ? values.indexOf(best) : -1

  return (
    <figure aria-label="Compare in the Hermes app, with today's top rated SOL routes" className={cn("dark m-0", className)}>
      <div className="hero-panel overflow-hidden rounded-panel border border-border bg-background text-foreground">
        {/* The app's bar: the wing, its three sections, and how fresh the rates are */}
        <div className="flex h-12 items-center justify-between gap-4 border-b border-hairline px-4 md:h-14 md:px-5">
          <div className="flex min-w-0 items-center gap-5 md:gap-7">
            <Mark className="h-5 md:h-6" cut="small" />
            <span className="flex items-center gap-5 text-small font-medium md:gap-6">
              <span className="text-foreground">Compare</span>
              <span className="hidden text-muted-foreground sm:inline">Portfolio</span>
              <span className="hidden text-muted-foreground sm:inline">Docs</span>
            </span>
          </div>
          <span className="flex shrink-0 items-center gap-2 text-small text-muted-foreground">
            <LiveDot />
            Live rates
          </span>
        </div>

        {/* What the list is for: the amount, the token and how long it's held */}
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b border-hairline px-4 py-4 md:px-5 md:py-5">
          <div className="flex flex-col gap-1">
            <span className="label-caps">Amount</span>
            <span className="figure text-heading font-semibold">
              {AMOUNT} <span className="text-muted-foreground">SOL</span>
            </span>
          </div>
          <div className="flex gap-8">
            <div className="hidden flex-col gap-1 sm:flex">
              <span className="label-caps">Routes</span>
              <span className="text-body font-medium">Top rated, staking and lending</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="label-caps">Held for</span>
              <span className="text-body font-medium">1 year</span>
            </div>
          </div>
        </div>

        {routes === null ? (
          <p className="m-0 flex items-start gap-2.5 px-4 py-5 text-body text-muted-foreground md:px-5">
            <AlertCircle className="mt-1 size-4 shrink-0 text-warning" aria-hidden="true" />
            Live rates are unavailable right now, so no figures are shown. No figure here is a zero.
          </p>
        ) : (
          <div className="@container">
            <RouteColumnHeads amount={AMOUNT} horizonLong="1 year" />
            {shown.map((route, index) => (
              <div key={route.id} className={cn(ROUTE_GRID, "border-b border-row-line px-4 py-3.5 md:px-5")}>
                <RouteCells
                  route={route}
                  tag={index === bestIndex ? "Best after costs" : null}
                  net={nets[index]}
                  horizon="1y"
                  now={now}
                  entryNote=", before entry quote"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </figure>
  )
}
