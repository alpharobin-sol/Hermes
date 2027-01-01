"use client"

import { AlertCircle } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, routePaused } from "@/lib/top-rated"
import { typeLabel } from "@/lib/route-copy"
import { Mark } from "@/components/app/layout/mark"
import { Medallion, formatApy } from "@/components/app/rate-board"
import { LiveDot } from "./live-dot"

// The product in the hero, cut to what the headline promises: today's top rated SOL routes, what each pays and its
// Safety Score, in the dark theme. A picture built from live data, so nothing in it is a control: its lower part fades
// into the horizon behind the land, and a button you can't see should never take focus. The working comparison, with
// amounts and what you'd keep after costs, is a section further down.
// On load it rises from below the screen (globals.css, .hero-product), so the page opens on the headline alone.

const SHOWN = 5

export function HeroPanel({ routes, className }: { routes: YieldRoute[] | null; className?: string }) {
  const shown = (routes ?? [])
    .filter((route) => route.token === "SOL" && isTopRated(route) && !routePaused(route))
    .sort((a, b) => b.apy - a.apy)
    .slice(0, SHOWN)

  return (
    <figure aria-label="Today's top rated SOL routes on Hermes" className={cn("dark hero-bezel m-0", className)}>
      <div className="hero-window overflow-hidden bg-background px-5 text-foreground md:px-8">
        <div className="flex h-16 items-center justify-between gap-4 md:h-20">
          <span className="flex min-w-0 items-center gap-3 text-lead font-semibold md:text-title">
            <Mark className="h-5 shrink-0" cut="small" />
            Top rated for SOL
          </span>
          <span className="flex shrink-0 items-center gap-2 text-small text-muted-foreground">
            <LiveDot />
            Live
          </span>
        </div>

        {routes === null ? (
          <p className="m-0 flex items-start gap-2.5 border-t border-hairline py-6 text-body text-muted-foreground">
            <AlertCircle className="mt-1 size-4 shrink-0 text-warning" aria-hidden="true" />
            Live rates are unavailable right now, so no figures are shown. No figure here is a zero.
          </p>
        ) : (
          <ol className="m-0 list-none p-0">
            {shown.map((route, index) => (
              <li
                key={route.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 border-t border-hairline py-4 md:grid-cols-[minmax(0,1fr)_120px_120px] md:py-5"
              >
                <span className="flex min-w-0 items-center gap-3.5 md:gap-4">
                  <Medallion route={route} className="size-9 shrink-0 text-small md:size-10" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-body font-semibold md:text-lead">{route.name}</span>
                    <span className="truncate text-small text-muted-foreground md:hidden">Safety {route.safety?.score ?? "–"}</span>
                    <span className="hidden truncate text-small text-muted-foreground md:block">{typeLabel(route)}</span>
                  </span>
                </span>
                <span className="hidden text-right text-body text-muted-foreground md:block">
                  Safety <span className="figure font-semibold text-foreground">{route.safety?.score ?? "–"}</span>
                </span>
                <span className={cn("figure text-right text-lead font-semibold md:text-title", index === 0 && "text-teal")}>
                  {formatApy(route)} <span className="text-small font-medium text-muted-foreground">APY</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </figure>
  )
}
