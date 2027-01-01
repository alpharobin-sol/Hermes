"use client"

import Link from "next/link"
import { AlertCircle, ChevronRight, ListChecks, RotateCw, X } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { exitStat, typeLabel, withdrawablePercent } from "@/lib/route-copy"
import { routePaused } from "@/lib/top-rated"
import { HORIZONS, LiveBadge, type Horizon, type LiveQuotes } from "../live-quotes"
import { BestQuoteSpoken, Medallion, boardBest, formatApy } from "../rate-board"
import { radioKeys, radioTab } from "../spoken"
import { SCORE_EXCLUDES_SHORT, SortToggle, ViewToggle, isTopRated, showAllLabel, type SortBy, type View } from "../safety"
import { MatchChip, MatchNote, type MatchPrefs } from "../match"
import { SplitToggle, type SplitState } from "../split"
import { isPhoneLayout } from "./compare-url"
import { NetText, ScoreFigure, dataAge, projectedNet, useNow, type NetFigure } from "./figures"

// Every route for the token in the view, as one list: no cap, no "show more". A row reads left to right the way the
// decision runs: what the route is, what it pays today, what this deposit would leave over the horizon after costs,
// its Safety Score with the risk level in words, how easily money leaves, and how old the reading is. Below 576px of
// list (phones, a narrow column) a row folds to two lines and keeps the two figures apart.

export const ROUTE_GRID =
  "grid items-center gap-x-3 gap-y-0.5 [grid-template-areas:'logo_name_apy''logo_name_net'] grid-cols-[40px_minmax(0,1fr)_auto] " +
  "@xl:gap-x-4 @xl:[grid-template-areas:'logo_name_apy_net_score'] @xl:grid-cols-[40px_minmax(0,1.5fr)_84px_minmax(118px,1fr)_minmax(118px,0.9fr)] " +
  "@3xl:[grid-template-areas:'logo_name_apy_net_score_exit_age'] @3xl:grid-cols-[40px_minmax(0,1.5fr)_84px_minmax(124px,1fr)_minmax(116px,0.9fr)_minmax(92px,0.8fr)_72px]"

const GRID = ROUTE_GRID

export function RouteList({
  token,
  routes,
  totalForToken,
  view,
  onView,
  sortBy,
  onSort,
  match,
  onMatch,
  onClearMatch,
  split,
  selectedId,
  onSelect,
  amount,
  horizon,
  live,
  loading,
  error,
  onRetry,
  className,
}: {
  token: string
  routes: YieldRoute[] // for the token, in the view, in order
  totalForToken: number
  view: View
  onView: (view: View) => void
  sortBy: SortBy
  onSort: (sort: SortBy) => void
  match: MatchPrefs | null // the answers while Help me choose ranks the list
  onMatch: () => void // opens the questions
  onClearMatch: () => void
  split: SplitState
  selectedId: string | null
  onSelect: (id: string) => void
  amount: number
  horizon: Horizon
  live: LiveQuotes
  loading: boolean
  error: string | null
  onRetry: () => void
  className?: string
}) {
  const now = useNow()
  const { best } = boardBest(routes, amount, live, horizon, match)
  const bestLabel = "Best quote"
  // The best route shows in Top rated even when it isn't top rated (the page adds it), so say so under the list
  const pinned = !match && view === "top-rated" && best && !isTopRated(best) ? best : null
  const nonePicked = !routes.some((route) => route.id === selectedId)
  const hidden = totalForToken - routes.length
  const horizonLong = HORIZONS.find((h) => h.value === horizon)!.long

  return (
    <section aria-labelledby="compare-title" className={cn("panel @container min-w-0 overflow-hidden", className)}>
      {/* What the list holds, then the secondary controls: view, order, Help me choose and Split */}
      <div className="flex flex-col gap-3 border-b border-hairline px-4 py-4 md:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="compare-title" className="text-title font-semibold">
            {match ? "Routes that fit your answers" : view === "all" ? `All ${token} routes` : `Top rated ${token} routes`}
          </h2>
          {!loading && !error && (
            <p className="text-small text-muted-foreground">
              {routes.length} of {totalForToken} {totalForToken === 1 ? "route" : "routes"}
              {amount > 0 && live.status !== "idle" && (
                <>
                  {" · "}
                  <LiveBadge live={live} className="align-middle" />
                </>
              )}
            </p>
          )}
        </div>
        {/* Phones wrap these into two rows: the view with Split, then the order with Help me choose */}
        <div className="flex flex-wrap items-center gap-2">
          {match ? (
            <span className="flex items-center gap-1">
              <MatchChip prefs={match} onChange={onMatch} compact />
              <button
                type="button"
                onClick={onClearMatch}
                aria-label="Stop matching and show every top rated route"
                className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </span>
          ) : (
            <ViewToggle value={view} onChange={onView} compact />
          )}
          <SplitToggle split={split} className="ms-auto md:order-last" />
          <span className="flex items-center gap-2">
            <span className="label-caps max-md:sr-only">Sort</span>
            <SortToggle value={sortBy} onChange={onSort} compact />
          </span>
          {!match && (
            <button type="button" onClick={onMatch} className="btn-soft pill-32 text-small" data-tour="match">
              <ListChecks className="size-3.5" aria-hidden="true" />
              <span>Help me choose</span>
            </button>
          )}
        </div>
        {match && !loading && !error && <MatchNote horizon={horizon} />}
      </div>

      {loading ? (
        <div aria-label={`Checking live ${token} rates`} aria-busy="true" className="flex flex-col">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 border-b border-row-line px-4 py-4 last:border-b-0 md:px-5">
              <span className="size-10 shrink-0 animate-pulse motion-reduce:animate-none rounded-full bg-secondary" />
              <span className="h-4 w-40 animate-pulse motion-reduce:animate-none rounded-full bg-secondary" />
              <span className="ml-auto h-5 w-16 animate-pulse motion-reduce:animate-none rounded-full bg-secondary" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="flex items-start gap-3 px-4 py-6 md:px-5">
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold text-destructive">Live rates are unavailable</p>
            <p className="mt-1 text-body text-muted-foreground">
              Hermes couldn&apos;t reach its rate service, so there is nothing to compare yet. No figure here is a zero.
            </p>
            <p className="mt-1 text-small text-muted-foreground">{error}</p>
            <button type="button" onClick={onRetry} className="btn-soft pill-40 mt-4 text-body">
              <RotateCw className="size-4" aria-hidden="true" />
              <span>Try again</span>
            </button>
          </div>
        </div>
      ) : routes.length === 0 ? (
        <p className="px-4 py-8 text-center text-body text-muted-foreground md:px-5">
          {totalForToken === 0 ? (
            `No ${token} routes in Hermes right now.`
          ) : match ? (
            <>
              No {token} route fits your answers right now.{" "}
              <button type="button" onClick={onMatch} className="font-medium text-teal underline underline-offset-2">
                Change answers
              </button>
            </>
          ) : (
            <>
              No {token} route is top rated right now.{" "}
              <button type="button" onClick={() => onView("all")} className="font-medium text-teal underline underline-offset-2">
                {showAllLabel(totalForToken, token)}
              </button>
            </>
          )}
        </p>
      ) : (
        <>
          {/* Column heads, once the list is wide enough for columns */}
          <RouteColumnHeads amount={amount} horizonLong={horizonLong} className="pe-9 md:pe-9 lg:pe-5" />

          <BestQuoteSpoken token={token} amount={amount} horizon={horizon} best={best} live={live} />
          {/* The arrows only move here: on a phone picking a route opens it, so Enter or a tap does that */}
          <div role="radiogroup" onKeyDown={(event) => radioKeys(event, !isPhoneLayout())} aria-label={`${token} routes`} data-tour="routes" className="flex flex-col">
            {routes.map((route, index) => (
              <RouteRow
                key={route.id}
                tabIndex={radioTab(route.id === selectedId, index, nonePicked)}
                route={route}
                tag={route === best ? bestLabel : null}
                net={projectedNet(route, amount, live.byRoute[route.id], horizon)}
                selected={route.id === selectedId}
                horizon={horizon}
                now={now}
                onSelect={() => onSelect(route.id)}
              />
            ))}
          </div>

          {(hidden > 0 || pinned) && (
            <p className="border-t border-hairline px-4 py-3 text-small text-muted-foreground md:px-5">
              {pinned && `${pinned.name} isn't top rated. It shows as the best quote. `}
              {match ? (
                <>
                  {hidden} more {hidden === 1 ? "route doesn't" : "routes don't"} fit your answers.{" "}
                  <button type="button" onClick={onMatch} className="font-medium text-teal underline underline-offset-2">
                    Change answers
                  </button>
                </>
              ) : (
                <>
                  {hidden > 0 && <>{hidden} more {hidden === 1 ? "route isn't" : "routes aren't"} top rated. </>}
                  <button type="button" onClick={() => onView("all")} className="font-medium text-teal underline underline-offset-2">
                    Show all routes
                  </button>
                </>
              )}
            </p>
          )}
        </>
      )}
    </section>
  )
}

function RouteRow({
  route,
  tabIndex,
  tag,
  net,
  selected,
  horizon,
  now,
  onSelect,
}: {
  route: YieldRoute
  tabIndex: number
  tag: string | null
  net: NetFigure
  selected: boolean
  horizon: Horizon
  now: number
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={tabIndex}
      onClick={onSelect}
      className={cn(
        GRID,
        // Room for the phone chevron up to 1024px. md:pe-9 restates it: max-lg sorts before md, so md:px-5 would take it back
        "relative w-full border-b border-row-line px-4 py-3.5 pe-9 text-left transition-colors duration-150 last:border-b-0 md:px-5 md:pe-9 lg:pe-5",
        selected ? "bg-accent" : "hover:bg-plate"
      )}
    >
      {/* The picked row's bar: teal, the logo's colour, on the leading edge */}
      {selected && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-teal-fill" />}
      <RouteCells route={route} tag={tag} net={net} horizon={horizon} now={now} />

      {/* Phones: a row opens its route, so it says so */}
      <ChevronRight aria-hidden="true" className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-placeholder lg:hidden" />
    </button>
  )
}

// A route's cells in the list's grid: the Compare row, and the linked rows on the landing page and /routes
export function RouteCells({
  route,
  tag,
  net,
  horizon,
  now,
  entryNote = ", entry pending",
}: {
  route: YieldRoute
  tag: string | null
  net: NetFigure
  horizon: Horizon
  now: number
  entryNote?: string // after the share while the entry has no quote: Compare is fetching one, the landing page never does
}) {
  const exit = exitStat(route)
  const age = dataAge(route.updatedAt, now)
  const paused = routePaused(route)
  const netUnit = horizon === "1y" ? "net / yr" : horizon === "6m" ? "net in 6 mo" : "net in 1 mo"
  return (
    <>
        <Medallion route={route} className="[grid-area:logo]" />

        <span className="flex min-w-0 flex-col gap-0.5 [grid-area:name]">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-body font-semibold">{route.name}</span>
            {tag && <span className="pill pill-20 bg-teal-surface text-micro font-semibold text-teal">{tag}</span>}
            {paused && <span className="pill pill-20 bg-warning-surface text-micro font-semibold text-warning">Paused</span>}
            {!route.deposit && <span className="pill pill-20 bg-secondary text-micro font-medium text-muted-foreground">In its app</span>}
          </span>
          <span className="text-small text-muted-foreground">
            {typeLabel(route)}
            {/* Narrow: the score joins this line; wide lists give it a column */}
            <span className="@xl:hidden">
              {" · "}
              {route.safety ? `Safety\u00a0Score\u00a0${route.safety.score}` : "Not scored"}
            </span>
          </span>
        </span>

        <span className="flex flex-col items-end [grid-area:apy]">
          <span className="figure text-lead font-semibold">{formatApy(route)}</span>
          <span className="text-micro text-muted-foreground @xl:sr-only">current APY</span>
        </span>

        <span className="flex flex-col items-end [grid-area:net]">
          <NetText
            figure={net}
            token={route.token}
            className={cn("text-small font-medium @xl:text-body", tag && net.kind === "amount" && "text-teal")}
          />
          <span className="text-micro text-muted-foreground @xl:hidden">{netUnit}</span>
          {net.kind === "amount" && (
            <span className="hidden text-micro text-muted-foreground @xl:block">
              {(net.share * 100).toFixed(2)}%{net.entryKnown ? "" : entryNote}
            </span>
          )}
        </span>

        <span className="hidden [grid-area:score] @xl:block">
          <ScoreFigure route={route} />
        </span>

        <span className="hidden min-w-0 flex-col [grid-area:exit] @3xl:flex">
          {exit ? (
            <>
              <span className="figure text-body font-medium">{exit.value}</span>
              <span className="truncate text-micro text-muted-foreground" title={exit.label}>
                {shortExit(route)}
              </span>
            </>
          ) : (
            <span className="text-small text-muted-foreground">Not read</span>
          )}
        </span>

        <span className="hidden flex-col items-end text-right [grid-area:age] @3xl:flex">
          {age ? (
            <>
              {age.stale && <span className="text-micro font-semibold text-warning">Stale</span>}
              {/* A cached page can reach the browser a minute after it was rendered, so the minutes may differ by one */}
              <span suppressHydrationWarning className={cn("text-small", age.stale ? "text-warning" : "text-muted-foreground")}>
                {age.text}
              </span>
            </>
          ) : (
            <span className="text-small text-muted-foreground">Unknown</span>
          )}
        </span>
    </>
  )
}

// The column heads over those cells
export function RouteColumnHeads({ amount, horizonLong, className }: { amount: number; horizonLong: string; className?: string }) {
  return (
    <div aria-hidden="true" className={cn(GRID, "hidden border-b border-hairline bg-plate px-4 py-2.5 @xl:grid md:px-5", className)}>
      <span className="label-caps [grid-column:logo-start/name-end]">Route</span>
      <span className="label-caps text-right [grid-area:apy]">Current APY</span>
      <span className="flex flex-col items-end text-right [grid-area:net]">
        <span className="label-caps">Projected net</span>
        <span className="text-micro text-muted-foreground">
          {amount > 0 ? `${horizonLong}, after costs` : `${horizonLong}, before entry`}
        </span>
      </span>
      <span className="flex flex-col [grid-area:score]">
        <span className="label-caps">Safety Score</span>
        <span className="text-micro text-muted-foreground">{SCORE_EXCLUDES_SHORT}</span>
      </span>
      <span className="label-caps hidden [grid-area:exit] @3xl:block">Exit</span>
      <span className="label-caps hidden text-right [grid-area:age] @3xl:block">Updated</span>
    </div>
  )
}

// A row that opens a page instead of picking the route: the same cells inside a link, with a chevron at every width
export function RouteLinkRow({
  route,
  href,
  tag,
  net,
  horizon,
  now,
  entryNote,
  onOpen,
}: {
  route: YieldRoute
  href: string
  tag: string | null
  net: NetFigure
  horizon: Horizon
  now: number
  entryNote?: string
  onOpen?: () => void
}) {
  return (
    <Link
      href={href}
      // A prefetch regenerates a stale page, so a list of routes would rebuild each page it shows
      prefetch={false}
      onClick={onOpen}
      className={cn(GRID, "relative w-full border-b border-row-line px-4 py-3.5 pe-9 text-left transition-colors duration-150 last:border-b-0 hover:bg-plate md:px-5 md:pe-10")}
    >
      <RouteCells route={route} tag={tag} net={net} horizon={horizon} now={now} entryNote={entryNote} />
      <ChevronRight aria-hidden="true" className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-placeholder md:right-4" />
    </Link>
  )
}

// The exit's words, short enough for a column: the full sentence is in the title and in the route's detail
function shortExit(route: YieldRoute): string {
  if (route.category === "liquid-staking") return "to sell back now"
  // The same reading exitStat shows: what can leave when the source reports that, otherwise the borrowed share
  return withdrawablePercent(route) !== null ? "withdrawable now" : "borrowed"
}
