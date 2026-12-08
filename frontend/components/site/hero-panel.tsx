"use client"

import { AlertCircle, ArrowDown } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, routePaused } from "@/lib/top-rated"
import { exitStat, typeLabel } from "@/lib/route-copy"
import { Mark } from "@/components/app/layout/mark"
import { Medallion, formatApy } from "@/components/app/rate-board"
import { riskLevel } from "@/components/app/safety"
import { NetText, dataAge, projectedNet, useNow, type NetFigure } from "@/components/app/compare/figures"
import { LiveDot } from "./live-dot"

// The product in the hero: Compare as the app draws it, in the dark theme, with today's top rated SOL routes for
// 10 SOL held a year and the best of them open in a deposit review. A picture of the app built from live data, so
// nothing in it is a control: its lower part fades into the horizon behind the land, and a button you can't see
// should never take focus. The real, working comparison is the next section down.

const AMOUNT = 10
const SHOWN = 5

const bySafety = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy
const netValue = (net: NetFigure) => (net.kind === "amount" ? net.value : -Infinity)

export function HeroPanel({ routes, className }: { routes: YieldRoute[] | null; className?: string }) {
  // Top rated SOL routes, ordered by what 10 SOL would leave after a year, so the best sits first and open in the
  // review; a route whose figure can't be worked out yet keeps its place by score, after the counted ones
  const rows = (routes ?? [])
    .filter((route) => route.token === "SOL" && isTopRated(route) && !routePaused(route))
    .sort(bySafety)
    .map((route) => ({ route, net: projectedNet(route, AMOUNT, undefined, "1y") }))
    .sort((a, b) => netValue(b.net) - netValue(a.net))
    .slice(0, SHOWN)
  const shown = rows.map((row) => row.route)
  const nets = rows.map((row) => row.net)
  const bestIndex = nets.length > 0 && nets[0].kind === "amount" ? 0 : -1
  const picked = shown[0] ?? null

  return (
    <figure aria-label="Compare in the Hermes app, with today's top rated SOL routes" className={cn("dark hero-bezel m-0", className)}>
      <div className="hero-window @container overflow-hidden bg-background text-foreground">
        {/* The app's bar: the wing, its three sections, and how fresh the rates are */}
        <div className="flex h-12 items-center justify-between gap-4 border-b border-hairline px-4 @3xl:px-5">
          <div className="flex min-w-0 items-center gap-5 @3xl:gap-7">
            <Mark className="h-5" cut="small" />
            <span className="flex items-center gap-1 text-small font-medium">
              <span className="rounded-row bg-secondary px-2.5 py-1 text-foreground">Compare</span>
              <span className="hidden px-2.5 py-1 text-muted-foreground @lg:inline">Portfolio</span>
              <span className="hidden px-2.5 py-1 text-muted-foreground @lg:inline">Docs</span>
            </span>
          </div>
          <span className="flex shrink-0 items-center gap-2 text-small text-muted-foreground">
            <LiveDot />
            Live rates
          </span>
        </div>

        {routes === null ? (
          <p className="m-0 flex items-start gap-2.5 px-4 py-6 text-body text-muted-foreground @3xl:px-6">
            <AlertCircle className="mt-1 size-4 shrink-0 text-warning" aria-hidden="true" />
            Live rates are unavailable right now, so no figures are shown. No figure here is a zero.
          </p>
        ) : (
          <div className="grid @4xl:grid-cols-[minmax(0,1fr)_340px]">
            <List shown={shown} nets={nets} bestIndex={bestIndex} />
            {picked && <Review route={picked} net={nets[0]} />}
          </div>
        )}
      </div>
    </figure>
  )
}

// The ranked list: what each route pays today and what 10 SOL would leave after a year, its score beside it
function List({ shown, nets, bestIndex }: { shown: YieldRoute[]; nets: NetFigure[]; bestIndex: number }) {
  return (
    <div className="min-w-0 px-2 pb-2 @3xl:px-3">
      <div className="flex items-end justify-between gap-4 px-2 pb-3 pt-5 @3xl:px-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-heading font-semibold">Top rated for {AMOUNT} SOL</span>
          <span className="text-small text-muted-foreground">Held a year, after entry and exit costs</span>
        </div>
        <span className="segmented pill-28 hidden shrink-0 @lg:inline-flex" aria-hidden="true">
          <span className="pill pill-28 bg-card text-small font-medium text-foreground" aria-pressed="true">
            SOL
          </span>
          <span className="pill pill-28 text-small font-medium text-muted-foreground">USDC</span>
        </span>
      </div>
      <div className="hidden grid-cols-[minmax(0,1fr)_72px_120px_108px] gap-4 px-3 pb-2 text-micro font-medium text-muted-foreground @2xl:grid">
        <span>Route</span>
        <span className="text-right">APY</span>
        <span className="text-right">In a year</span>
        <span>Route score</span>
      </div>
      <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
        {shown.map((route, index) => {
          const best = index === bestIndex
          const level = riskLevel(route)
          return (
            <li
              key={route.id}
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 rounded-field px-3 py-3 @2xl:grid-cols-[minmax(0,1fr)_72px_120px_108px]",
                best && "bg-secondary"
              )}
            >
              <span className="flex min-w-0 items-center gap-3 @2xl:row-span-1">
                <Medallion route={route} className="size-9 shrink-0 text-small" />
                <span className="flex min-w-0 flex-col">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-body font-semibold">{route.name}</span>
                    {best && (
                      <span className="hidden shrink-0 rounded-tile bg-accent px-1.5 py-0.5 text-micro font-semibold text-teal @md:inline">
                        Best after costs
                      </span>
                    )}
                  </span>
                  <span className="truncate text-small text-muted-foreground">{typeLabel(route)}</span>
                </span>
              </span>
              <span className={cn("figure text-right text-body font-semibold", best && "text-teal")}>{formatApy(route)}</span>
              <NetText figure={nets[index]} token="SOL" className="col-start-2 text-right text-small text-muted-foreground @2xl:col-start-auto @2xl:text-body @2xl:text-foreground" />
              <span className="hidden items-center gap-2 @2xl:inline-flex">
                <span className="figure text-body font-semibold">{route.safety?.score ?? "–"}</span>
                <span className="inline-flex items-center gap-1.5 text-small text-muted-foreground">
                  <span aria-hidden="true" className={cn("size-1.5 rounded-full", level.color)} />
                  {level.label}
                </span>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// The picked route as the deposit review draws it: what goes in, what it earns, then the terms that decide it
function Review({ route, net }: { route: YieldRoute; net: NetFigure }) {
  const now = useNow()
  const exit = exitStat(route)
  const level = riskLevel(route)
  const age = dataAge(route.updatedAt, now)
  return (
    <div className="hidden border-l border-hairline bg-card p-3 @4xl:block">
      <div className="flex flex-col gap-4 rounded-field p-2">
        <div className="flex items-center gap-3 pt-2">
          <Medallion route={route} className="size-9 shrink-0 text-small" />
          <div className="flex min-w-0 flex-col">
            <span className="text-micro font-medium text-muted-foreground">Deposit into</span>
            <span className="truncate text-body font-semibold">{route.name}</span>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex flex-col gap-1 rounded-field bg-secondary px-4 py-3">
            <span className="text-micro font-medium text-muted-foreground">You deposit</span>
            <span className="figure text-title font-semibold">{AMOUNT} SOL</span>
          </div>
          <span aria-hidden="true" className="-my-3 mx-auto flex size-7 items-center justify-center rounded-full border-4 border-card bg-secondary">
            <ArrowDown className="size-3.5 text-muted-foreground" />
          </span>
          <div className="flex flex-col gap-1 rounded-field bg-secondary px-4 py-3">
            <span className="text-micro font-medium text-muted-foreground">In a year, after costs</span>
            <NetText figure={net} token="SOL" className="text-title font-semibold text-teal" />
          </div>
        </div>
        <dl className="m-0 flex flex-col gap-2.5 text-small">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Route score</dt>
            <dd className="m-0 font-medium">
              {route.safety ? `${route.safety.score}/100 · ${level.label} risk` : "Not scored"}
            </dd>
          </div>
          {exit && (
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Exit</dt>
              <dd className="m-0 font-medium">{exit.value}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Hermes fee</dt>
            <dd className="m-0 font-medium">None</dd>
          </div>
          {age && (
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Rate read</dt>
              <dd className="m-0 font-medium">{age.text}</dd>
            </div>
          )}
        </dl>
        <span aria-hidden="true" className="btn-primary pill-40 w-full text-body">
          Review deposit
        </span>
      </div>
    </div>
  )
}
