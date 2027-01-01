"use client"

import type React from "react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { exitStat, typeLabel } from "@/lib/route-copy"
import { isTopRated, routePaused } from "@/lib/top-rated"
import { Medallion, formatApy } from "@/components/app/rate-board"
import { riskLevel } from "@/components/app/safety"
import { NetText, projectedNet } from "@/components/app/compare/figures"

// Three things Hermes reads before you deposit, each on a card with a line of the dawn at its foot, holding a piece of the product drawn from
// today's live routes: what a deposit would leave after costs, a Safety Score part by part, and how you get out.
// The pieces are pictures of the app's own figures, so nothing in them is a control.

const AMOUNT = 10
const bySafety = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy

export function HomeFeatures({
  routes,
  scoreRoute,
  pair,
}: {
  routes: YieldRoute[]
  scoreRoute: YieldRoute | null
  pair: [YieldRoute, YieldRoute] | null
}) {
  const sol = routes.filter((route) => route.token === "SOL" && isTopRated(route) && !routePaused(route)).sort(bySafety)
  // The three that leave the most on 10 SOL over a year, so the card shows why the net, not the rate, decides
  const nets = sol
    .map((route) => ({ route, net: projectedNet(route, AMOUNT, undefined, "1y") }))
    .filter((row) => row.net.kind === "amount")
    .sort((a, b) => (b.net.kind === "amount" ? b.net.value : 0) - (a.net.kind === "amount" ? a.net.value : 0))
    .slice(0, 3)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-12 md:gap-y-16 lg:grid-cols-3 lg:gap-y-12">
      {nets.length > 0 && (
        <Feature
          title="What you keep, not just the rate"
          body="Every route shows what 10 SOL would leave after a year once the cost of getting in and out is taken off. The highest APY isn't always the most you keep."
        >
          <Fragment label={`${AMOUNT} SOL, 1 year`}>
            {nets.map(({ route, net }) => (
              <div key={route.id} className="flex items-center gap-3 border-b border-row-line py-2.5 last:border-b-0">
                <Medallion route={route} className="size-7" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-small font-semibold">{route.name}</span>
                  <span className="figure text-micro text-muted-foreground">{formatApy(route)} APY</span>
                </span>
                <NetText figure={net} token="SOL" className="text-small font-semibold text-teal" />
              </div>
            ))}
          </Fragment>
        </Feature>
      )}

      {scoreRoute?.safety && (
        <Feature
          title="A score you can check"
          body="The Safety Score is four parts of 25 points from live data, with points off for a concentrated validator set or a recent hack. Each part names its source."
        >
          <Fragment label={`${scoreRoute.name}, Safety Score ${scoreRoute.safety.score}`}>
            {scoreRoute.safety.parts.map((part) => (
              <div key={part.key} className="flex flex-col gap-1.5 border-b border-row-line py-2.5 last:border-b-0">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-small font-semibold">{part.label}</span>
                  <span className="figure shrink-0 text-micro text-muted-foreground">
                    <span className="font-semibold text-foreground">{part.points}</span> / {part.max}
                  </span>
                </span>
                <span aria-hidden="true" className="block h-1 overflow-hidden rounded-tile bg-secondary">
                  <span className="block h-full rounded-tile bg-teal-fill" style={{ width: `${(part.points / part.max) * 100}%` }} />
                </span>
              </div>
            ))}
          </Fragment>
        </Feature>
      )}

      {pair && (
        <Feature
          title="How you get out, before you go in"
          body="A staking token is sold back to SOL; a lending deposit waits for room in the reserve. Hermes reads both every few minutes and says what leaving would cost today."
        >
          <Fragment label="Exit today">
            {pair.map((route) => {
              const exit = exitStat(route)
              const level = riskLevel(route)
              return (
                <div key={route.id} className="flex items-start gap-3 border-b border-row-line py-2.5 last:border-b-0">
                  <Medallion route={route} className="size-7" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-small font-semibold">{route.name}</span>
                    <span className="truncate text-micro text-muted-foreground">{typeLabel(route)}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end">
                    <span className="figure text-small font-semibold">{exit ? exit.value : "Not read"}</span>
                    <span className="max-w-[96px] text-right text-micro text-muted-foreground xl:max-w-[128px]">
                      {exit ? exit.label : `${level.label} risk`}
                    </span>
                  </span>
                </div>
              )
            })}
          </Fragment>
        </Feature>
      )}
    </div>
  )
}

function Feature({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    // From 768 to 1023 each feature is a row, the card beside its words; three columns from 1024
    <article className="flex flex-col gap-5 md:grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:items-center md:gap-10 lg:flex lg:items-stretch lg:gap-5">
      <div className="feature-card">{children}</div>
      <div className="flex flex-col gap-2 pe-4">
        <h3 className="text-title font-semibold">{title}</h3>
        <p className="text-body text-muted-foreground">{body}</p>
      </div>
    </article>
  )
}

// A piece of the app on the card: a panel set low and right, cut off by the card's edge like a crop of a
// larger screen
function Fragment({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <figure aria-label={label} className={cn("feature-fragment m-0", className)}>
      <figcaption className="label-caps border-b border-hairline px-4 py-3">{label}</figcaption>
      <div className="px-4">{children}</div>
    </figure>
  )
}
