"use client"

import { useState } from "react"
import { AlertCircle, RotateCw } from "lucide-react"

import { cn } from "@/lib/utils"
import type { RiskTier, YieldRoute } from "@/lib/api/yield-api"
import { HIGH_UTILIZATION, borrowedPercent, exitTight, typeLabel, withdrawablePercent } from "@/lib/route-copy"
import { RouteLogo } from "@/components/route-logo"
import { HorizonToggle, LiveBadge, bestQuoteRoute, estimatedReturn, formatEarned, horizonSuffix, type Horizon, type LiveQuotes } from "./live-quotes"
import { Spoken, radioKeys, radioTab } from "./spoken"
import type { RouteQuote } from "@/lib/api/deposit-api"
import {
  TOP_ROUTES,
  SortToggle,
  ViewToggle,
  bestApyRoute,
  listedRoutes,
  isTopRated,
  safetyText,
  showAllLabel,
  type SortBy,
  type View,
} from "./safety"
import { MatchChip, MatchNote, type MatchPrefs } from "./match"

export const RISK_LEVELS: { value: RiskTier; label: string; color: string; text: string }[] = [
  { value: "low", label: "Low", color: "bg-success", text: "text-success" },
  { value: "moderate", label: "Moderate", color: "bg-warning", text: "text-warning" },
  { value: "high", label: "High", color: "bg-destructive", text: "text-destructive" },
]

// The route type as shown, from the shared route words
export { typeLabel }

// Borrowed share, what can leave now and when the exit is tight, from the shared route words
export { HIGH_UTILIZATION, borrowedPercent, exitTight, withdrawablePercent }

export function formatApy(route: YieldRoute): string {
  return `${(route.apy * 100).toFixed(2)}%`
}

// The route's protocol logo in a circle (its two letters while a protocol has no logo file)
export function Medallion({ route, className }: { route: YieldRoute; className?: string }) {
  return <RouteLogo routeId={route.id} name={route.name} className={className} />
}

interface RateBoardProps {
  live: LiveQuotes
  token: string
  view: View
  onView: (view: View) => void
  expanded: boolean // all routes in the view, not just the top three
  onExpandedChange: (expanded: boolean) => void
  sortBy: SortBy
  onSort: (sort: SortBy) => void
  match: MatchPrefs | null // the answers while Match sorts the list, in place of the view
  onChangeMatch: () => void
  horizon: Horizon // what the figures count over once an amount is typed
  onHorizon: (horizon: Horizon) => void
  routes: YieldRoute[] // for the token, in the view, in sortBy order
  totalForToken: number
  selectedId: string | null
  onSelect: (id: string) => void
  amount: number
  loading: boolean
  error: string | null
  onRetry: () => void
  className?: string
}

// The route the board marks best: the best quote for the amount once quotes are in. Until then the best APY, or under
// Match the top match. The deposit panel colours its APY by the same pick, so teal means one thing on the screen.
export function boardBest(routes: YieldRoute[], amount: number, live: LiveQuotes, horizon: Horizon, match: MatchPrefs | null) {
  const quoted = amount > 0 ? bestQuoteRoute(routes, amount, live, horizon) : null
  return { quoted, best: quoted ?? (match ? (routes[0] ?? null) : bestApyRoute(routes)) }
}

export function RateBoard({
  live,
  token,
  view,
  onView,
  expanded,
  onExpandedChange,
  sortBy,
  onSort,
  match,
  onChangeMatch,
  horizon,
  onHorizon,
  routes,
  totalForToken,
  selectedId,
  onSelect,
  amount,
  loading,
  error,
  onRetry,
  className,
}: RateBoardProps) {
  const hidden = totalForToken - routes.length
  const { quoted, best } = boardBest(routes, amount, live, horizon, match)
  const bestLabel = "Best quote"
  const listed = listedRoutes(routes, expanded, selectedId, best?.id)

  return (
    <div className={cn("panel min-w-0 overflow-hidden", className)}>
      <div>
        {/* Token, sort and view */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 md:py-3.5">
          {/* The token is picked in the deposit panel (a dropdown) or the phone card (a sheet) and shows there, so the
              title stays short (owner's call, 6 Dec 2026) */}
          <h2 className="font-display text-title font-semibold">Compare routes</h2>
          <div className="flex w-full flex-wrap items-center justify-between gap-3 sm:w-auto">
            {amount > 0 && (
              <span className="flex items-center gap-3">
                <LiveBadge live={live} />
                <HorizonToggle value={horizon} onChange={onHorizon} />
              </span>
            )}
            <span className="flex items-center gap-2">
              <span className="label-caps whitespace-nowrap text-small">Sort</span>
              <SortToggle value={sortBy} onChange={onSort} />
            </span>
            {match ? <MatchChip prefs={match} onChange={onChangeMatch} /> : <ViewToggle value={view} onChange={onView} />}
          </div>
        </div>
        {match && !loading && !error && <MatchNote horizon={horizon} className="px-5 pb-2" />}


        {loading ? (
          <div aria-label={`Checking live ${token} rates`} aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 px-5 py-3.5">
                <span className="size-10 shrink-0 animate-pulse rounded-full bg-secondary" />
                <span className="h-4 w-40 animate-pulse rounded-full bg-secondary" />
                <span className="ml-auto h-5 w-16 animate-pulse rounded-full bg-secondary" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex items-start gap-3 p-5 md:p-8">
            <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div className="min-w-0">
              <p className="font-semibold text-destructive">Could not load live rates</p>
              <p className="mt-1 text-body text-muted-foreground">{error}</p>
              <button type="button" onClick={onRetry} className="btn-soft pill-44 mt-4 text-body">
                <RotateCw className="size-4" />
                Try again
              </button>
            </div>
          </div>
        ) : routes.length === 0 ? (
          <p className="px-5 py-8 text-center text-body text-muted-foreground">
            {totalForToken === 0 ? (
              `No ${token} routes in Hermes right now.`
            ) : match ? (
              <>
                No {token} route fits your answers right now.{" "}
                <button type="button" onClick={onChangeMatch} className="font-medium text-ink underline underline-offset-2">
                  Change answers
                </button>
              </>
            ) : (
              <>
                No {token} route is top rated right now.{" "}
                <button type="button" onClick={() => onView("all")} className="font-medium text-ink underline underline-offset-2">
                  {showAllLabel(totalForToken, token)}
                </button>
              </>
            )}
          </p>
        ) : (
          <RouteRows
            token={token}
            routes={routes}
            listed={listed}
            best={best}
            bestLabel={bestLabel}
            live={live}
            selectedId={selectedId}
            onSelect={onSelect}
            amount={amount}
            horizon={horizon}
            expanded={expanded}
            onExpandedChange={onExpandedChange}
            hidden={hidden}
            match={match}
            onChangeMatch={onChangeMatch}
            view={view}
            onView={onView}
          />
        )}

      </div>
    </div>
  )
}

// The routes as rows, shared by the board and the phone card so a route reads the same on every screen: its
// protocol's logo, its name and tag, its Safety Score, and one number over its unit. "Show all" and the routes the
// view leaves out follow.
export function RouteRows({
  token,
  routes,
  listed,
  best,
  bestLabel,
  live,
  selectedId,
  onSelect,
  amount,
  horizon,
  expanded,
  onExpandedChange,
  hidden,
  match,
  onChangeMatch,
  view,
  onView,
}: {
  token: string
  routes: YieldRoute[] // every route in the view, for "Show all"
  listed: YieldRoute[] // the rows on screen
  best: YieldRoute | null
  bestLabel: string
  live: LiveQuotes
  selectedId: string | null
  onSelect: (id: string) => void
  amount: number
  horizon: Horizon
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  hidden: number // routes for the token the view leaves out
  match: MatchPrefs | null
  onChangeMatch: () => void
  view: View
  onView: (view: View) => void
}) {
  // The best route shows in Top rated even when it isn't top rated (the panel adds it), so say so under the list
  const pinned = !match && view === "top-rated" && best && !isTopRated(best) ? best : null
  return (
    <>
    <BestQuoteSpoken token={token} amount={amount} horizon={horizon} best={best} live={live} />
    <div role="radiogroup" onKeyDown={radioKeys} aria-label={`${token} routes`} data-tour="routes" className="flex flex-col px-2 pb-2">
      {listed.map((route, index) => (
        <RouteRow
          key={route.id}
          tabIndex={radioTab(route.id === selectedId, index, !listed.some((r) => r.id === selectedId))}
          route={route}
          best={route === best}
          bestLabel={bestLabel}
          quote={live.byRoute[route.id]}
          selected={route.id === selectedId}
          amount={amount}
          horizon={horizon}
          onSelect={() => onSelect(route.id)}
        />
      ))}
      {(expanded ? routes.length > TOP_ROUTES : routes.length > listed.length) && (
        <button
          type="button"
          onClick={() => onExpandedChange(!expanded)}
          aria-expanded={expanded}
          className="flex w-full items-center justify-center rounded-row px-3 py-3 text-body font-medium text-ink transition-colors duration-150 hover:bg-plate"
        >
          {expanded ? `Show top ${TOP_ROUTES}` : `Show all ${routes.length} routes`}
        </button>
      )}
      {(hidden > 0 || pinned) && (
        <p className="px-3 pb-1 pt-2 text-small text-muted-foreground">
          {pinned && `${pinned.name} isn't top rated. It shows as ${bestLabel.replace(/^Best/, "the best")}. `}
          {match ? (
            <>
              {hidden} more {hidden === 1 ? "route doesn't" : "routes don't"} fit your answers.{" "}
              <button type="button" onClick={onChangeMatch} className="font-medium text-ink underline underline-offset-2">
                Change answers
              </button>
            </>
          ) : (
            <>
              {hidden > 0 && <>{hidden} more {hidden === 1 ? "route isn't" : "routes aren't"} top rated. </>}
              <button type="button" onClick={() => onView("all")} className="font-medium text-ink underline underline-offset-2">
                Switch to All routes
              </button>
            </>
          )}
        </p>
      )}
    </div>
    </>
  )
}

// The best quote, said once for each amount and time, not again at every refresh
function BestQuoteSpoken({ token, amount, horizon, best, live }: { token: string; amount: number; horizon: Horizon; best: YieldRoute | null; live: LiveQuotes }) {
  const key = `${token}:${amount}:${horizon}`
  const [said, setSaid] = useState({ key: "", text: "" })
  const earned = best && amount > 0 && live.status === "ready" ? estimatedReturn(best, amount, live.byRoute[best.id], horizon) : null
  if (said.key !== key && best && earned !== null && earned > 0) {
    setSaid({ key, text: `Best quote: ${best.name}, ${formatEarned(earned, token)} ${token} ${horizonSuffix(horizon)}.` })
  }
  return <Spoken>{said.key === key ? said.text : ""}</Spoken>
}

// One route: the logo, the name with its tag and Safety Score, and one number over its unit: the APY before an
// amount, what the route leaves over the horizon once entry and exit costs are taken off after one. The number sits
// over its unit, as in the deposit panel, so a long name keeps its line beside "+0.0041 SOL in 1 mo" on a phone. The
// picked route is the filled row; no radio, the way Titan marks the picked venue.
function RouteRow({
  route,
  tabIndex,
  best,
  bestLabel,
  quote,
  selected,
  amount,
  horizon,
  onSelect,
}: {
  tabIndex: number
  route: YieldRoute
  best: boolean
  bestLabel: string
  quote?: RouteQuote
  selected: boolean
  amount: number
  horizon: Horizon
  onSelect: () => void
}) {
  // What the route leaves over the horizon once entry and exit costs are taken off, from its live quote
  const earned = estimatedReturn(route, amount, quote, horizon)
  // A route that can't take this amount right now (over a cap, price impact) says so instead of a figure
  const noQuote = amount > 0 && !!quote && !quote.quote

  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={tabIndex}
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-3 rounded-row px-3 py-3 text-left transition-colors duration-150",
        selected ? "bg-accent" : "hover:bg-plate"
      )}
    >
      <Medallion route={route} className="shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-body font-semibold">{route.name}</span>
          {best && <span className="pill pill-20 bg-ink-surface text-micro font-semibold text-ink">{bestLabel}</span>}
        </span>
        <span className="text-small text-muted-foreground">{safetyText(route)}</span>
      </span>

      {!(amount > 0) ? (
        <RouteFigure value={formatApy(route)} unit="APY" best={best} />
      ) : noQuote ? (
        <span className="shrink-0 text-small text-muted-foreground" title={quote?.error ?? undefined}>
          No quote
        </span>
      ) : earned === null ? (
        <span className="shrink-0 text-small text-muted-foreground" title="Working out the exit cost">
          Pending
        </span>
      ) : (
        <RouteFigure value={formatEarned(earned, route.token)} unit={`${route.token} ${horizonSuffix(horizon)}`} best={best} />
      )}
    </button>
  )
}

// A row's number over its unit, right-aligned. Teal only on the best route, the unit muted, as in the deposit panel.
function RouteFigure({ value, unit, best }: { value: string; unit: string; best: boolean }) {
  return (
    <span className="flex shrink-0 flex-col items-end">
      <span className={cn("whitespace-nowrap text-lead font-semibold", best ? "text-ink" : "text-foreground")}>{value}</span>
      <span className="whitespace-nowrap text-micro text-muted-foreground">{unit}</span>
    </span>
  )
}
