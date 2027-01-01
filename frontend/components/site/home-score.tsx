"use client"

import { useState } from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { routePath, typeLabel } from "@/lib/route-copy"
import { Medallion } from "@/components/app/rate-board"
import { riskLevel, SCORE_EXCLUDES } from "@/components/app/safety"

// One live route's Safety Score as something to open: four parts of 25 points, each a row of 25 characters, one filled
// per point. Picking a part says what was measured and where the number came from, so the page shows one source at a
// time instead of all of them at once. The full breakdown is on the route's own page.
export function HomeScore({ route }: { route: YieldRoute }) {
  const safety = route.safety!
  const level = riskLevel(route)
  const deductions = (safety.deductions ?? []).filter((deduction) => deduction.points < 0)
  const [picked, setPicked] = useState(safety.parts[0].key)
  const part = safety.parts.find((p) => p.key === picked) ?? safety.parts[0]

  return (
    <div className="dawn px-4 pb-0 pt-8 md:px-10 md:pt-12">
      <div className="mx-auto max-w-[620px] overflow-hidden rounded-t-card border border-b-0 border-border bg-card shadow-dialog">
        <div className="flex items-center justify-between gap-4 px-5 py-5 md:px-7">
          <span className="flex min-w-0 items-center gap-3">
            <Medallion route={route} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-lead font-semibold">{route.name}</span>
              <span className="truncate text-small text-muted-foreground">{typeLabel(route)}</span>
            </span>
          </span>
          <span className="flex shrink-0 flex-col items-end">
            <span className="flex items-baseline gap-1">
              <span className="figure text-display-sm font-semibold">{safety.score}</span>
              <span className="text-small text-muted-foreground">/100</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-small text-muted-foreground">
              <span aria-hidden="true" className={cn("size-1.5 rounded-full", level.color)} />
              {level.label} risk
            </span>
          </span>
        </div>

        <div role="radiogroup" aria-label="Parts of the score" className="px-2 md:px-4">
          {safety.parts.map((p) => {
            const on = p.key === part.key
            return (
              <button
                key={p.key}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setPicked(p.key)}
                className={cn("block w-full cursor-pointer rounded-row px-3 py-2.5 text-left transition-colors", on ? "bg-accent" : "hover:bg-plate")}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-body font-semibold">{p.label}</span>
                  <span className="text-small text-muted-foreground">
                    <span className="figure text-body font-semibold text-foreground">{p.points}</span> / {p.max}
                  </span>
                </span>
                <span aria-hidden="true" className="score-cells">
                  {Array.from({ length: p.max }, (_, index) => (
                    <span key={index} data-on={index < p.points || undefined}>
                      {index < p.points ? "0" : "·"}
                    </span>
                  ))}
                </span>
              </button>
            )
          })}
        </div>

        <div className="mt-3 min-h-[116px] border-t border-hairline bg-plate px-5 py-4 md:px-7" aria-live="polite">
          <p className="m-0 text-body">{part.detail}</p>
          <p className="m-0 mt-1 text-small text-muted-foreground">Source: {part.source}</p>
          {deductions.map((deduction) => (
            <p key={deduction.key} className="m-0 mt-1 text-small text-muted-foreground">
              <span className="figure font-semibold text-destructive">−{-deduction.points}</span> {deduction.label}
            </p>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-hairline px-5 py-4 md:px-7">
          <span className="text-small text-muted-foreground">{SCORE_EXCLUDES}.</span>
          <Link href={routePath(route)} className="inline-flex items-center gap-1.5 text-body font-semibold hover:text-teal">
            {route.name}&apos;s page
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  )
}
