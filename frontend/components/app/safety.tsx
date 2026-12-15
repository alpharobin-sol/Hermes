"use client"

import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { markStep } from "@/lib/onboarding"
import { apyWindowText, rewardNote, sourceName } from "@/lib/route-copy"
import { RISK_LEVELS } from "./rate-board"

// Match ranks the routes that fit the user's answers (match.tsx)
export type SortBy = "safety" | "apy" | "match"

export const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: "safety", label: "Safety" },
  { value: "apy", label: "APY" },
  { value: "match", label: "Match" },
]

// Top rated: the first screen (the capstone's "Sleep Well"). Routes that score 80 or more and whose reserve isn't
// nearly all borrowed or held back (risk level low). "All routes" shows the rest.
export type View = "top-rated" | "all"

import { TOP_RATED_MIN_SCORE } from "@/lib/top-rated"
import { track } from "@/lib/analytics"
export { TOP_RATED_MIN_SCORE, isTopRated } from "@/lib/top-rated"

// The way out of an empty Top rated view, with the count so it's clear routes exist
export function showAllLabel(count: number, token: string): string {
  return count === 1 ? `Show the ${token} route` : `Show all ${count} ${token} routes`
}

const VIEW_OPTIONS: { value: View; label: string }[] = [
  { value: "top-rated", label: "Top rated" },
  { value: "all", label: "All routes" },
]

export function ViewToggle({ value, onChange, compact = false }: { value: View; onChange: (view: View) => void; compact?: boolean }) {
  return (
    <div
      role="group"
      aria-label="Routes to show"
      data-tour="view"
      className={cn("segmented", compact ? "pill-32" : "pill-36")}
    >
      {VIEW_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          title={option.value === "top-rated" ? `Only routes with a Safety Score of ${TOP_RATED_MIN_SCORE} or more` : undefined}
          className={cn(
            "pill whitespace-nowrap text-small font-medium transition-colors",
            option.value === value
              ? compact
                ? "bg-card text-foreground"
                : "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

// Route lists open on the top three in the current sort, plus the selected route and the best one if they sit further down.
// "Show all" opens the rest.
export const TOP_ROUTES = 3

// The top routes in the current sort, plus the selected route and the best route (Best APY, Best quote or Best match)
// when they sit further down, so the best always shows
export function listedRoutes(routes: YieldRoute[], expanded: boolean, selectedId: string | null, bestId?: string | null): YieldRoute[] {
  if (expanded || routes.length <= TOP_ROUTES) return routes
  const top = routes.slice(0, TOP_ROUTES)
  const extra = routes.filter((route) => !top.includes(route) && (route.id === selectedId || route.id === bestId))
  return [...top, ...extra]
}

// Unscored routes sort last
const scoreOf = (route: YieldRoute) => route.safety?.score ?? -1

// Safety Score then APY, or APY alone. Match has its own order (compareMatch).
export function compareRoutes(sortBy: "safety" | "apy") {
  return (a: YieldRoute, b: YieldRoute) => (sortBy === "safety" ? scoreOf(b) - scoreOf(a) || b.apy - a.apy : b.apy - a.apy)
}

// The highest APY among the routes shown: the one "Best APY" marks, wherever the sort puts it
export function bestApyRoute(routes: YieldRoute[]): YieldRoute | null {
  return routes.reduce<YieldRoute | null>((best, route) => (!best || route.apy > best.apy ? route : best), null)
}

export function riskLevel(route: YieldRoute) {
  return RISK_LEVELS.find((level) => level.value === route.risk) ?? RISK_LEVELS[2]
}

// "Safety 92", or "Not scored" while part of the score's data is missing
export function safetyText(route: YieldRoute): string {
  return route.safety ? `Safety ${route.safety.score}` : "Not scored"
}

// Sort toggle for route lists
export function SortToggle({ value, onChange, compact = false }: { value: SortBy; onChange: (sort: SortBy) => void; compact?: boolean }) {
  return (
    <div role="group" aria-label="Sort by" className={cn("segmented", compact ? "pill-32" : "pill-36")}>
      {SORT_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          title={option.value === "match" ? "Routes that fit your risk, time and access to the money" : undefined}
          className={cn(
            "pill text-small font-medium transition-colors",
            option.value === value
              ? compact
                ? "bg-card text-foreground"
                : "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

// What each part of the selected route's score measured, with its points and source. Closed by default.
// Ends with where the APY and TVL come from: the route rows and cards leave the source out
export function SafetyBreakdown({ route, className }: { route: YieldRoute; className?: string }) {
  const level = riskLevel(route)
  const source = ` APY${apyWindowText(route)} and TVL from ${sourceName(route)}.${rewardNote(route)}`

  if (!route.safety) {
    return (
      <p data-tour="score" className={cn("text-small text-muted-foreground", className)}>
        Not scored right now: some of the data behind the Safety Score is unavailable. The risk level comes from TVL.{source}
      </p>
    )
  }

  return (
    <details
      data-tour="score"
      // Opening Why is the Getting started checklist's Safety Score step
      onToggle={(event) => {
        if (!event.currentTarget.open) return
        markStep("safety")
        track("protocol_detail_viewed", { route: route.id, part: "why" })
      }}
      className={cn("group rounded-field bg-card", className)}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="flex items-baseline gap-2">
          <span className="label-caps text-micro">Safety Score</span>
          <span className={cn("text-lead font-semibold", level.text)}>{route.safety.score}</span>
          <span className="whitespace-nowrap text-small text-muted-foreground">/ 100</span>
        </span>
        <span className="flex items-center gap-1 text-small text-muted-foreground">
          Why
          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="flex flex-col gap-3 px-3.5 pb-3 pt-1">
        <SafetyParts route={route} />
      </div>
    </details>
  )
}

// Each part of a scored route's Safety Score with its points, what it measured and its source, then the deductions
// and what the score doesn't cover. Inside Why on phones and the deposit panel, open beside the routes on a wide screen.
export function SafetyParts({ route }: { route: YieldRoute }) {
  if (!route.safety) return null
  const source = ` APY${apyWindowText(route)} and TVL from ${sourceName(route)}.${rewardNote(route)}`
  return (
    <>
    {route.safety.parts.map((part) => (
      <div key={part.key} className="flex flex-col gap-1">
        <span className="flex items-baseline justify-between gap-3 text-small">
          <span className="font-medium text-foreground">{part.label}</span>
          <span className="text-muted-foreground">
            {part.points}/{part.max}
          </span>
        </span>
        <span className="h-1 rounded-full bg-hairline" aria-hidden="true">
          <span className="block h-1 rounded-full bg-foreground/60" style={{ width: `${(part.points / part.max) * 100}%` }} />
        </span>
        <span className="text-micro text-muted-foreground">
          {part.detail} Source: {part.source}.
        </span>
      </div>
    ))}
    {route.safety.deductions?.map((deduction, index) => (
      <div key={`${deduction.key}-${index}`} className="flex flex-col gap-1">
        <span className="flex items-baseline justify-between gap-3 text-small">
          <span className="font-medium text-foreground">{deduction.label}</span>
          <span className={deduction.points < 0 ? "font-medium text-destructive" : "text-muted-foreground"}>
            {deduction.points < 0 ? `−${-deduction.points}` : "0"}
          </span>
        </span>
        <span className="text-micro text-muted-foreground">
          {deduction.detail} Source:{" "}
          {deduction.link ? (
            <a href={deduction.link} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
              {deduction.source}
            </a>
          ) : (
            deduction.source
          )}
          .
        </span>
      </div>
    ))}
    <p className="text-micro text-muted-foreground">Not covered: smart contract bugs or a sudden depeg.{source}</p>
    </>
  )
}
