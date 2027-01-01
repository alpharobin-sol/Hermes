"use client"

import { useState } from "react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { exitStat } from "@/lib/route-copy"
import { isTopRated, routePaused } from "@/lib/top-rated"
import { Medallion, formatApy } from "@/components/app/rate-board"
import { NetText, projectedNet } from "@/components/app/compare/figures"

// A rate going in, the whole answer coming out. Today's top rated routes pass through Hermes one after another: on the
// left a card knows only its APY and the rest is still characters, and as it crosses the line in the middle each line
// turns into the figure Hermes reads. Two copies of one moving row, one cut off at the line from the left and one from
// the right, so a card changes exactly where it crosses. Every figure is a live route's.

const AMOUNT: Record<string, number> = { SOL: 10, USDC: 1000, JupUSD: 1000 }
const MOST = 9
// Half the row has to be longer than the widest field, so the loop never shows a gap
const ROW_MIN = 8
// The same few characters the art is drawn with, long enough to stand in for a figure
const UNREAD = ["#8x0=+ xo0", "0o#x8", "x=0#o", "8#0xo= 0#x", "+x0#", "o8#=x"]

const bySafety = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy

export function HomeGate({ routes }: { routes: YieldRoute[] }) {
  const [stopped, setStopped] = useState(false)
  const live = routes.filter((route) => isTopRated(route) && !routePaused(route) && route.safety && exitStat(route)).sort(bySafety).slice(0, MOST)
  if (live.length < 3) return null
  const row = Array.from({ length: Math.ceil(ROW_MIN / live.length) }, () => live).flat()

  const lane = (read: boolean) => (
    <div className="gate-lane" data-read={read || undefined}>
      <div className="gate-track">
        {[...row, ...row].map((route, index) => (
          <GateCard key={index} route={route} read={read} seed={index % row.length} />
        ))}
      </div>
    </div>
  )

  return (
    <div className="relative mt-10 md:mt-14">
      <div className="gate" data-stopped={stopped || undefined} aria-hidden="true">
        {lane(false)}
        {lane(true)}
        <span className="gate-line" />
        <span className="gate-disc">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/hermes-wing-parchment.svg" alt="" width={28} height={34} className="h-[30px] w-auto" />
        </span>
      </div>
      <p className="sr-only">
        Each route goes in with its APY alone. Hermes adds what you would keep after a year on {AMOUNT.SOL} SOL or 1,000 USDC, its Safety Score and how you get
        out today: {live.map((route) => `${route.name}, ${formatApy(route)} APY, Safety ${route.safety!.score}`).join("; ")}.
      </p>
      <button
        type="button"
        onClick={() => setStopped((was) => !was)}
        className="btn-soft pill-36 sr-only text-small focus-visible:not-sr-only focus-visible:absolute focus-visible:bottom-0 focus-visible:right-4 motion-reduce:hidden"
      >
        {stopped ? "Move the routes" : "Stop the routes"}
      </button>
    </div>
  )
}

function GateCard({ route, read, seed }: { route: YieldRoute; read: boolean; seed: number }) {
  const amount = AMOUNT[route.token] ?? 1000
  const exit = exitStat(route)!
  const lines = [
    { label: `Kept on ${amount.toLocaleString("en-US")} ${route.token}, 1 year`, value: <NetText figure={projectedNet(route, amount, undefined, "1y")} token={route.token} className="text-teal" /> },
    { label: "Safety Score", value: <span className="figure">{route.safety!.score}</span> },
    { label: exit.label.startsWith("lost") ? "Cost to get out today" : "Can leave today", value: <span className="figure">{exit.value}</span> },
  ]
  return (
    <div className={cn("gate-card", read && "lit")}>
      <div className="flex items-center gap-3">
        <Medallion route={route} className="size-9" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body font-semibold">{route.name}</span>
          <span className="text-small text-muted-foreground">{route.token}</span>
        </span>
        <span className="figure text-lead font-semibold">{formatApy(route)}</span>
      </div>
      <div className="mt-4 flex flex-col">
        {lines.map((line, index) => (
          <div key={line.label} className="flex h-9 items-center justify-between gap-3 border-t border-row-line text-small">
            <span className={cn("text-muted-foreground", !read && "opacity-60")}>{read ? line.label : line.label.replace(/[a-z]/gi, (_, at: number) => ".:-*~"[(at + index + seed) % 5])}</span>
            <span className={cn("font-semibold", !read && "text-muted-foreground opacity-70")}>{read ? line.value : UNREAD[(seed * 3 + index) % UNREAD.length]}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
