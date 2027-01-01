"use client"

import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { exitStat, routePath, typeLabel } from "@/lib/route-copy"
import { Medallion } from "@/components/app/rate-board"
import { SCORE_EXCLUDES, riskLevel } from "@/components/app/safety"

// One route's Safety Score in full, with the source of every part, on the route's own page

// "14:20 UTC, 7 Dec": when the API read the route
function readAt(iso: string): string | null {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return null
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })
  const day = at.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
  return `${time} UTC, ${day}`
}

export function ScoreExample({ route }: { route: YieldRoute }) {
  const safety = route.safety!
  const level = riskLevel(route)
  const exit = exitStat(route)
  const read = readAt(route.updatedAt)
  // Deductions arrive as 0 or less: show the ones that took points off, so the parts add up to the score
  const deductions = (safety.deductions ?? []).filter((deduction) => deduction.points < 0)

  return (
    <article aria-labelledby="score-example-title" className="panel overflow-hidden">
      <header className="flex items-start justify-between gap-4 border-b border-hairline p-4 md:p-6">
        <div className="flex min-w-0 items-center gap-3">
          <Medallion route={route} />
          <div className="flex min-w-0 flex-col">
            <h3 id="score-example-title" className="text-title font-semibold">
              {route.name}
            </h3>
            <p className="text-small text-muted-foreground">
              {typeLabel(route)}
              {route.receipt ? ` · ${route.receipt}` : ""}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <p className="m-0 flex items-baseline gap-1">
            <span className="figure text-heading font-semibold">{safety.score}</span>
            <span className="text-small text-muted-foreground">/100</span>
          </p>
          <span className="inline-flex items-center gap-1.5 text-small text-muted-foreground">
            <span aria-hidden="true" className={cn("size-1.5 rounded-full", level.color)} />
            {level.label} risk
          </span>
        </div>
      </header>

      <dl className="m-0">
        {safety.parts.map((part) => (
          <div key={part.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 border-b border-row-line px-4 py-3.5 md:px-6">
            <dt className="text-body font-semibold">{part.label}</dt>
            <dd className="m-0 text-right">
              <span className="figure text-body font-semibold">{part.points}</span>
              <span className="text-small text-muted-foreground"> / {part.max}</span>
            </dd>
            <dd className="col-span-2 m-0 flex flex-col gap-0.5">
              <span className="text-small text-muted-foreground">{part.detail}</span>
              <span className="text-micro text-muted-foreground">Source: {part.source}</span>
            </dd>
          </div>
        ))}
        {deductions.map((deduction) => (
          <div key={deduction.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 border-b border-row-line px-4 py-3.5 md:px-6">
            <dt className="text-body font-semibold">{deduction.label}</dt>
            <dd className="m-0 text-right text-body font-semibold text-destructive">
              <span className="figure">−{-deduction.points}</span> points
            </dd>
            <dd className="col-span-2 m-0 flex flex-col gap-0.5">
              <span className="text-small text-muted-foreground">{deduction.detail}</span>
              <span className="text-micro text-muted-foreground">Source: {deduction.source}</span>
            </dd>
          </div>
        ))}
        {exit && (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 border-b border-row-line bg-plate px-4 py-3.5 md:px-6">
            <dt className="text-body font-semibold">Exit today</dt>
            <dd className="m-0 text-right">
              <span className="figure text-body font-semibold">{exit.value}</span>
            </dd>
            <dd className="col-span-2 m-0 text-small text-muted-foreground">
              {exit.label}.{" "}
              {route.category === "liquid-staking"
                ? "Source: a Jupiter swap quote back to SOL against the pool's value, read every 30 minutes."
                : "Lending pays back at face value when the reserve has room."}
            </dd>
          </div>
        )}
      </dl>

      <footer className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:p-6">
        <p className="m-0 text-small text-muted-foreground">
          Not counted: {SCORE_EXCLUDES.toLowerCase().replace(/^doesn't count /, "")}.{read ? ` Read ${read}.` : ""}
        </p>
        <Link href={routePath(route)} className="inline-flex shrink-0 items-center gap-1.5 text-body font-semibold hover:text-teal">
          {route.name}&apos;s page
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </footer>
    </article>
  )
}
