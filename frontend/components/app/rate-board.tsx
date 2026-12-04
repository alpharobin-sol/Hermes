"use client"

import Image from "next/image"
import { AlertCircle, RotateCw } from "lucide-react"

import { cn } from "@/lib/utils"
import type { RiskTier, YieldRoute } from "@/lib/api/yield-api"
import { HIGH_UTILIZATION, borrowedPercent, exitTight, typeLabel, withdrawablePercent } from "@/lib/route-copy"
import { RouteLogo } from "@/components/route-logo"
import { formatTokenAmount } from "./tokens"
import { HorizonToggle, LiveBadge, bestQuoteRoute, estimatedReturn, formatEarned, horizonSuffix, type Horizon, type LiveQuotes } from "./live-quotes"
import type { RouteQuote } from "@/lib/api/deposit-api"
import {
  TOP_ROUTES,
  SortToggle,
  ViewToggle,
  bestApyRoute,
  listedRoutes,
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

// Route, its number (the APY, or what it earns in a year once an amount is typed) and the radio
const GRID = "lg:grid lg:grid-cols-[minmax(0,1fr)_auto_20px] lg:gap-4"

interface RateBoardProps {
  live: LiveQuotes
  tokens: { symbol: string; icon: string; count: number }[]
  token: string
  onToken: (symbol: string) => void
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
  tokens,
  token,
  onToken,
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
  const bestLabel = quoted ? "Best quote" : match ? "Best match" : "Best APY"
  const listed = listedRoutes(routes, expanded, selectedId, quoted?.id)

  return (
    <div className={cn("plaque min-w-0 flex-[999_1_600px]", className)}>
      <div className="plaque-inner overflow-hidden">
        {/* Token, sort and view */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-3 py-3 md:px-5 md:py-3.5">
          {/* Phones pick the token in the deposit card, so the board shows a title there */}
          <h2 className="font-roman text-[13px] font-bold tracking-[0.14em] lg:hidden">
            {loading || error ? `${token} routes` : `Compare ${totalForToken} ${token} ${totalForToken === 1 ? "route" : "routes"}`}
          </h2>
          <div role="group" aria-label="Token" className="hidden flex-wrap gap-1.5 lg:flex">
            {tokens.map((t) => {
              const active = t.symbol === token
              return (
                <button
                  key={t.symbol}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onToken(t.symbol)}
                  className={cn(
                    "inline-flex h-11 items-center gap-2.5 rounded-full border pl-2 pr-3.5 text-sm font-semibold transition-colors",
                    active
                      ? "border-frame bg-secondary text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                  )}
                >
                  <Image src={t.icon} alt="" width={26} height={26} className="size-[26px]" />
                  {t.symbol}
                  <span className="text-[11px] font-medium text-muted-foreground">{t.count}</span>
                </button>
              )
            })}
          </div>

          <div className="flex w-full flex-wrap items-center justify-between gap-3 sm:w-auto">
            {amount > 0 && (
              <span className="flex items-center gap-3">
                <LiveBadge live={live} />
                <HorizonToggle value={horizon} onChange={onHorizon} />
              </span>
            )}
            <span className="flex items-center gap-2">
              <span className="label-roman whitespace-nowrap text-xs">Sort</span>
              <SortToggle value={sortBy} onChange={onSort} />
            </span>
            {match ? <MatchChip prefs={match} onChange={onChangeMatch} /> : <ViewToggle value={view} onChange={onView} />}
          </div>
        </div>
        {match && !loading && !error && <MatchNote horizon={horizon} className="border-b border-hairline px-3 py-2 md:px-5" />}


        {loading ? (
          <div aria-label={`Checking live ${token} rates`} aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 border-t border-row-line px-3 py-3.5 md:px-5">
                <span className="size-10 shrink-0 animate-pulse rounded-full bg-secondary" />
                <span className="h-4 w-40 animate-pulse rounded-[2px] bg-secondary" />
                <span className="ml-auto h-5 w-16 animate-pulse rounded-[2px] bg-secondary" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex items-start gap-3 border-t border-row-line p-5 md:p-8">
            <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div className="min-w-0">
              <p className="font-semibold text-destructive">Could not load live rates</p>
              <p className="mt-1 text-sm text-muted-foreground">{error}</p>
              <button type="button" onClick={onRetry} className="btn-frame mt-4 h-11 px-4 text-sm">
                <RotateCw className="size-4" />
                Try again
              </button>
            </div>
          </div>
        ) : routes.length === 0 ? (
          <p className="border-t border-row-line px-5 py-8 text-center text-sm text-muted-foreground">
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
          <div role="radiogroup" aria-label={`${token} routes`} data-tour="routes">
            {listed.map((route) => (
              <RouteRow
                key={route.id}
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
            {routes.length > TOP_ROUTES && (
              <button
                type="button"
                onClick={() => onExpandedChange(!expanded)}
                aria-expanded={expanded}
                className="flex w-full items-center justify-center border-t border-row-line px-3 py-3 text-sm font-medium text-ink hover:bg-plate"
              >
                {expanded ? `Show top ${TOP_ROUTES}` : `Show all ${routes.length} routes`}
              </button>
            )}
            {hidden > 0 && (
              <p className="border-t border-row-line px-3 py-3 text-xs text-muted-foreground md:px-5">
                {match ? (
                  <>
                    {hidden} more {hidden === 1 ? "route doesn't" : "routes don't"} fit your answers.{" "}
                    <button type="button" onClick={onChangeMatch} className="font-medium text-ink underline underline-offset-2">
                      Change answers
                    </button>
                  </>
                ) : (
                  <>
                    {hidden} more {hidden === 1 ? "route isn't" : "routes aren't"} top rated.{" "}
                    <button type="button" onClick={() => onView("all")} className="font-medium text-ink underline underline-offset-2">
                      Switch to All routes
                    </button>
                  </>
                )}
              </p>
            )}
          </div>
        )}

      </div>
    </div>
  )
}

function RouteRow({
  route,
  best,
  bestLabel,
  quote,
  selected,
  amount,
  horizon,
  onSelect,
}: {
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
    <div className={cn("border-t border-row-line transition-colors", selected ? "bg-accent" : "hover:bg-plate")}>
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={onSelect}
        className={cn("flex w-full items-center gap-3 px-3 py-3 text-left md:px-5", GRID)}
      >
        {/* Route and its Safety Score. The rest is in the Why panel and the deposit dialog. */}
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <Medallion route={route} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-display text-[21px] font-bold leading-[1.1]">{route.name}</span>
              {best && (
                <span className="rounded-[2px] border border-ink-line bg-ink-surface px-2 py-0.5 font-roman text-[10px] font-bold tracking-[0.1em] text-ink">
                  {bestLabel}
                </span>
              )}
            </span>
            <span className="text-xs text-muted-foreground">{safetyText(route)}</span>
          </span>
        </span>

        {/* The APY before an amount, what the route earns in a year after */}
        {!(amount > 0) ? (
          <span className={cn("shrink-0 font-roman text-lg font-bold lg:text-[21px]", best ? "text-ink" : "text-foreground")}>
            {formatApy(route)} <span className="font-sans text-xs font-medium">APY</span>
          </span>
        ) : noQuote ? (
          <span className="shrink-0 text-[13px] text-muted-foreground" title={quote?.error ?? undefined}>
            No quote
          </span>
        ) : earned === null ? (
          <span className="shrink-0 text-[13px] text-muted-foreground" title="Working out the exit cost">
            Pending
          </span>
        ) : (
          <span className={cn("shrink-0 text-base font-semibold", best ? "text-ink" : "text-foreground")}>
            {formatEarned(earned, route.token)}{" "}
            <span className="text-xs font-medium">
              {route.token} {horizonSuffix(horizon)}
            </span>
          </span>
        )}

        <span
          aria-hidden="true"
          className={cn(
            "hidden size-[18px] place-items-center rounded-full border-2 lg:grid",
            selected ? "border-ink" : "border-gilt"
          )}
        >
          {selected && <span className="size-2 rounded-full bg-ink" />}
        </span>
      </button>
    </div>
  )
}
