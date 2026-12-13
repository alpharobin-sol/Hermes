"use client"

import type React from "react"
import { useEffect, useState } from "react"
import Link from "next/link"
import { AlertTriangle, ArrowRight, RotateCw } from "lucide-react"

import { cn } from "@/lib/utils"
import { YieldAPI, type HistoryRange, type RouteChanges, type RouteHistory, type YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, TOP_RATED_MIN_SCORE } from "@/lib/top-rated"
import { apyWindowText, exitStat, exitTight, ordinal, routeLabel, routePath, sourceName, typeLabel, usd, watchNote } from "@/lib/route-copy"
import { LineChart, niceRange, type Point } from "@/components/charts/chart-kit"
import { SlidingToggle } from "@/components/ui/sliding-toggle"
import { Collateral, collateralSummary, depthSummary, MarketChanges, MarketFacts, marketFacts, marketSources, SwapDepth } from "./market"
import { DepositCosts } from "./hold-back"
import { CoinGeckoCredits, coingeckoFacts } from "./coingecko-market"
import { WhoHolds } from "./who-holds"
import { YearInRoute } from "./year-in-route"
import { routeMarketData, type RouteMarketData } from "@/lib/api/market-data-api"
import { MarketCheckAPI, type MarketCheck } from "@/lib/api/market-check-api"
import { MarketCheckCredits, tokenControlFacts, venuesSummary, VenuesTable } from "./market-check"
import { Medallion, formatApy } from "./rate-board"
import { SCORE_EXCLUDES, SafetyBreakdown, SafetyParts, riskLevel } from "./safety"

// The picked route under the list: facts first. Today's APY with its rank, the Route score with what it leaves out,
// deposits and the exit, the APY or deposits over time from Hermes's own readings, the score part by part, and the
// market's terms. On phones it follows the deposit preview in the route step. Explaining Hermes stays in Docs.

const RANGES: { value: `${HistoryRange}`; label: string; long: string }[] = [
  { value: "7", label: "7D", long: "7 days" },
  { value: "30", label: "30D", long: "30 days" },
  { value: "90", label: "90D", long: "90 days" },
]
type Metric = "apy" | "deposits"
const BIN_MS: Record<HistoryRange, number> = { 7: 3_600_000, 30: 21_600_000, 90: 86_400_000 }
const BIN_WORDS: Record<HistoryRange, string> = { 7: "each hour", 30: "each 6 hours", 90: "each day" }

// Kept for the visit, so moving between routes doesn't ask again. The API keeps each answer 10 minutes too.
const seen = new Map<string, { at: number; value: RouteHistory }>()
const SEEN_MS = 5 * 60 * 1000

function useHistory(routeId: string | null, days: HistoryRange) {
  const key = routeId ? `${routeId}:${days}` : null
  const [state, setState] = useState<{ key: string | null; history: RouteHistory | null; error: string | null }>({ key: null, history: null, error: null })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!routeId || !key) return
    const hit = seen.get(key)
    if (hit && Date.now() - hit.at < SEEN_MS) {
      setState({ key, history: hit.value, error: null })
      return
    }
    const controller = new AbortController()
    YieldAPI.getHistory(routeId, days, { signal: controller.signal })
      .then((history) => {
        seen.set(key, { at: Date.now(), value: history })
        setState({ key, history, error: null })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ key, history: null, error: error instanceof Error ? error.message : "Rate history is unavailable right now" })
      })
    return () => controller.abort()
  }, [routeId, days, key, attempt])

  const current = state.key === key
  return {
    history: current ? state.history : null,
    error: current ? state.error : null,
    loading: !current,
    retry: () => setAttempt((n) => n + 1),
  }
}

// Round axis ends a quarter apart, close around the line: an APY that moves between 5.1% and 5.4% fills the chart

// Each point at its bin, with a gap where Hermes has no reading (the API asleep, a source down), so the line never
// draws across hours it didn't read
function series(history: RouteHistory, metric: Metric, inToken: boolean): Point[] {
  const bin = BIN_MS[history.days]
  const out: Point[] = []
  let last: number | null = null
  for (const point of history.points) {
    const at = Date.parse(point.at)
    if (last !== null && at - last > bin * 1.5) out.push({ at: new Date(last + bin).toISOString(), value: null })
    out.push({ at: point.at, value: metric === "apy" ? point.apy : inToken ? point.deposits : point.tvlUsd })
    last = at
  }
  return out
}

const tokenAmount = (value: number, token: string) => {
  const short =
    value >= 1e9 ? `${(value / 1e9).toFixed(2)}B` : value >= 1e6 ? `${(value / 1e6).toFixed(2)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}K` : value.toFixed(0)
  return `${short} ${token}`
}

const dateTime = (at: string, days: HistoryRange) =>
  new Date(at).toLocaleString("en-GB", {
    ...(days === 7 ? { weekday: "short" as const } : {}),
    day: "numeric",
    month: "short",
    ...(days === 90 ? {} : { hour: "2-digit" as const, minute: "2-digit" as const, hour12: false }),
  })

export function RouteDetail({
  id,
  route,
  sameToken,
  split,
  loading,
  inCard = false,
  className,
}: {
  id?: string
  route: YieldRoute | null
  sameToken: YieldRoute[] // every route for the token, for the APY's rank
  split: YieldRoute[] | null // the routes a Top rated split spreads across, while it's on
  loading: boolean
  // Inside the phone and tablet deposit card, opened from its Details arrow: a box on the page's fill, not a panel,
  // without the header the card's own Into tile already shows, and the route page's link at its foot
  inCard?: boolean
  className?: string
}) {
  return (
    <section
      id={id}
      aria-label={split ? "Split routes" : route ? `${route.name} in detail` : "Route details"}
      className={cn("@container min-w-0 overflow-hidden", inCard ? "rounded-field bg-background" : "panel", className)}
    >
      <div>
        {loading ? (
          <DetailSkeleton />
        ) : split ? (
          <SplitDetail routes={split} />
        ) : route ? (
          <Detail key={route.id} route={route} sameToken={sameToken} inCard={inCard} />
        ) : (
          <p className="px-6 py-10 text-center text-body text-muted-foreground">Pick a route to see its numbers.</p>
        )}
      </div>
    </section>
  )
}

function Detail({ route, sameToken, inCard }: { route: YieldRoute; sameToken: YieldRoute[]; inCard: boolean }) {
  const best = Math.max(...sameToken.map((candidate) => candidate.apy))
  const rank = [...sameToken].sort((a, b) => b.apy - a.apy).findIndex((candidate) => candidate.id === route.id) + 1
  const exit = exitStat(route)
  const level = riskLevel(route)
  const watch = watchNote(route)
  const stats: { label: string; value: React.ReactNode; note: React.ReactNode }[] = [
    {
      label: "Current APY",
      // Teal only when it is the best rate for the token, like the board
      value: <span className={cn(route.apy === best && "text-teal")}>{formatApy(route)}</span>,
      note: route.apy === best ? `Highest of ${sameToken.length} ${route.token} routes` : `${ordinal(rank)} of ${sameToken.length} by APY`,
    },
    {
      label: "Route score",
      value: route.safety ? (
        <span>
          <span className={level.text}>{route.safety.score}</span>
          <span className="text-body font-medium text-muted-foreground"> / 100</span>
        </span>
      ) : (
        <span className="text-muted-foreground">–</span>
      ),
      note: (
        <>
          <span className="block">
            {route.safety ? `${level.label} risk · ` : ""}
            {isTopRated(route) ? "Top rated" : route.safety ? `Below Top rated (${TOP_RATED_MIN_SCORE}+)` : "Not scored right now"}
          </span>
          <span className="block text-micro">{SCORE_EXCLUDES}.</span>
        </>
      ),
    },
    { label: "Deposited", value: usd(route.tvl), note: `in ${route.name}` },
    ...(exit ? [{ label: route.category === "liquid-staking" ? "Exit cost" : "Exit", value: exit.value, note: exit.label }] : []),
  ]

  return (
    <>
      {!inCard && (
        <div className="flex items-center gap-4 px-4 py-4 @md:px-5 @2xl:px-6">
          <Medallion route={route} className="size-12" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2 className="truncate text-title font-semibold">{route.name}</h2>
            <p className="truncate text-small text-muted-foreground">
              {typeLabel(route)}
              {route.curator && ` · curated by ${route.curator}`}
            </p>
          </div>
          <Link href={routePath(route)} className="btn-soft pill-36 shrink-0 text-small">
            <span>Route page</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      <dl className={cn("m-0 grid grid-cols-2 border-y border-hairline bg-plate", stats.length === 4 ? "@2xl:grid-cols-4" : "@2xl:grid-cols-3")}>
        {stats.map((stat) => (
          <div key={stat.label} className="flex min-w-0 flex-col gap-1 px-4 py-4 @md:px-5 @2xl:px-6">
            <dt className="label-caps text-micro">{stat.label}</dt>
            <dd className="m-0 text-heading font-semibold tabular-nums">{stat.value}</dd>
            <dd className="m-0 text-small text-muted-foreground">{stat.note}</dd>
          </div>
        ))}
      </dl>

      {watch && (
        <p
          className={cn(
            "mx-4 mt-4 flex items-start gap-2.5 rounded-row border px-4 py-3 text-small @md:mx-5 @2xl:mx-6",
            watch.tone === "critical" ? "border-destructive-line bg-destructive-surface" : "border-warning-line bg-warning-surface"
          )}
        >
          <AlertTriangle className={cn("mt-0.5 size-4 shrink-0", watch.tone === "critical" ? "text-destructive" : "text-warning")} aria-hidden="true" />
          {watch.text}
        </p>
      )}

      {exitTight(route) && (
        <p className="mx-4 mt-4 flex items-start gap-2.5 rounded-row border border-warning-line bg-warning-surface px-4 py-3 text-small @md:mx-5 @2xl:mx-6">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          Almost all of this reserve is borrowed right now, so a withdrawal may wait until borrowers repay.
        </p>
      )}

      <DepositCosts route={route} />

      <History route={route} />

      <div data-tour={inCard ? undefined : "score"} className="px-4 pb-6 pt-3 @md:px-5 @2xl:px-6">
        {route.safety ? (
          <>
            <h3 className="flex items-baseline gap-2 text-lead font-semibold">
              Why {route.name} scores <span className={level.text}>{route.safety.score}</span>
            </h3>
            <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-4 @2xl:grid-cols-2 [&>p]:col-span-full">
              <SafetyParts route={route} />
            </div>
          </>
        ) : (
          <SafetyBreakdown route={route} />
        )}
      </div>

      <OnTheMarket route={route} />

      <MarketCheckBlock route={route} />

      <Market route={route} />

      {inCard && (
        <div className="px-4 pb-4 @md:px-5">
          <Link href={routePath(route)} className="btn-soft pill-44 w-full text-body">
            <span>Open {route.name}&apos;s route page</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      )}
    </>
  )
}

// CoinGecko's market data, kept for the visit like the history: the API keeps the record 6 hours and prices a minute
const seenMarketData = new Map<string, { at: number; value: RouteMarketData | null }>()
const MARKET_DATA_MS = 60 * 1000

function useMarketData(route: YieldRoute) {
  const [state, setState] = useState<{ id: string | null; data: RouteMarketData | null }>({ id: null, data: null })
  const { id, category, token } = route
  useEffect(() => {
    const hit = seenMarketData.get(id)
    if (hit && Date.now() - hit.at < MARKET_DATA_MS) {
      setState({ id, data: hit.value })
      return
    }
    const controller = new AbortController()
    routeMarketData({ id, category, token }, { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return
      seenMarketData.set(id, { at: Date.now(), value: data })
      setState({ id, data })
    })
    return () => controller.abort()
  }, [id, category, token])
  return { loading: state.id !== id, data: state.id === id ? state.data : null }
}

// A staking token's price against its value and its year on the market, or a stablecoin route's token against $1
function OnTheMarket({ route }: { route: YieldRoute }) {
  const { loading, data } = useMarketData(route)
  const symbol = route.receipt ?? route.token
  const facts = data ? coingeckoFacts(data, symbol) : []
  if (!loading && facts.length === 0) return null
  const staking = route.category === "liquid-staking"
  return (
    <div className="px-4 pb-6 pt-3 @md:px-5 @2xl:px-6">
      <h3 className="text-lead font-semibold">{staking ? `${symbol} on the market` : `${route.token} against $1`}</h3>
      {loading ? (
        <span aria-hidden="true" className="mt-4 block h-24 animate-pulse rounded-field bg-hairline" />
      ) : (
        <MarketFacts facts={facts} className="mt-4 @lg:grid-cols-2" />
      )}
      {data?.record?.record && <YearInRoute record={data.record.record} symbol={symbol} className="mt-6" />}
      {data?.record?.holders?.top?.length ? <WhoHolds holders={data.record.holders} symbol={symbol} className="mt-6" /> : null}
      {data && <CoinGeckoCredits data={data} className="mt-3 text-micro text-muted-foreground" />}
    </div>
  )
}

// The Market check, kept for the visit like the market data: who controls the route's tokens and where it trades
const seenChecks = new Map<string, { at: number; value: MarketCheck | null }>()

function useMarketCheck(routeId: string) {
  const [state, setState] = useState<{ id: string | null; check: MarketCheck | null }>({ id: null, check: null })
  useEffect(() => {
    const hit = seenChecks.get(routeId)
    if (hit && Date.now() - hit.at < MARKET_DATA_MS) {
      setState({ id: routeId, check: hit.value })
      return
    }
    const controller = new AbortController()
    MarketCheckAPI.check(routeId, { signal: controller.signal })
      .then((check) => {
        seenChecks.set(routeId, { at: Date.now(), value: check })
        setState({ id: routeId, check })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ id: routeId, check: null })
      })
    return () => controller.abort()
  }, [routeId])
  return { loading: state.id !== routeId, check: state.id === routeId ? state.check : null }
}

function MarketCheckBlock({ route }: { route: YieldRoute }) {
  const { loading, check } = useMarketCheck(route.id)
  const facts = check ? tokenControlFacts(check, route.name) : []
  if (!loading && facts.length === 0 && !check?.venues) return null
  const symbol = route.receipt ?? route.token
  return (
    <div className="px-4 pb-6 pt-3 @md:px-5 @2xl:px-6">
      <h3 className="text-lead font-semibold">Market check</h3>
      <p className="mt-1 text-small text-muted-foreground">
        Who can mint or freeze the tokens{route.category === "liquid-staking" ? `, and where ${symbol} trades` : ""}.
      </p>
      {loading ? (
        <span aria-hidden="true" className="mt-4 block h-24 animate-pulse rounded-field bg-hairline" />
      ) : (
        <>
          {facts.length > 0 && <MarketFacts facts={facts} className="mt-4 @lg:grid-cols-2" />}
          {check?.venues && (
            <>
              <p className="mt-4 text-small text-muted-foreground">{venuesSummary(check.venues, symbol)}</p>
              <VenuesTable venues={check.venues} symbol={symbol} className="mt-3" />
            </>
          )}
        </>
      )}
      {check && <MarketCheckCredits check={check} className="mt-3 text-micro text-muted-foreground" />}
    </div>
  )
}

// Changes to a route's terms, kept for the visit like the history
const seenChanges = new Map<string, { at: number; value: RouteChanges | null }>()

function useChanges(routeId: string) {
  const [state, setState] = useState<{ id: string | null; changes: RouteChanges | null }>({ id: null, changes: null })
  useEffect(() => {
    const hit = seenChanges.get(routeId)
    if (hit && Date.now() - hit.at < SEEN_MS) {
      setState({ id: routeId, changes: hit.value })
      return
    }
    const controller = new AbortController()
    YieldAPI.getChanges(routeId, { signal: controller.signal })
      .then((changes) => {
        seenChanges.set(routeId, { at: Date.now(), value: changes })
        setState({ id: routeId, changes })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ id: routeId, changes: null })
      })
    return () => controller.abort()
  }, [routeId])
  return { loading: state.id !== routeId, changes: state.id === routeId ? state.changes : null }
}

// The market today (deposit room, borrowers' terms, caps, the cut) and the changes to its terms
function Market({ route }: { route: YieldRoute }) {
  const facts = marketFacts(route)
  const { loading, changes } = useChanges(route.id)
  const sources = marketSources(route)
  if (!route.market) return null
  return (
    <div className="px-4 pb-6 pt-3 @md:px-5 @2xl:px-6">
      <h3 className="text-lead font-semibold">The market today</h3>
      {facts.length > 0 ? (
        <MarketFacts facts={facts} className="mt-4 @lg:grid-cols-2" />
      ) : (
        <p className="mt-2 text-small text-muted-foreground">No deposit limit, caps or cut to show for {routeLabel(route)}.</p>
      )}
      {route.depth && (
        <>
          <h4 className="mt-6 text-body font-semibold">Swap depth</h4>
          <p className="mt-1 text-small text-muted-foreground">{depthSummary(route)}</p>
          <SwapDepth route={route} className="mt-3" />
        </>
      )}
      {route.collateral && route.collateral.items.length > 0 && (
        <>
          <h4 className="mt-6 text-body font-semibold">What backs the loans</h4>
          <p className="mt-1 text-small text-muted-foreground">{collateralSummary(route)}</p>
          <Collateral route={route} className="mt-3" />
        </>
      )}
      <h4 className="mt-6 text-body font-semibold">Changes to its terms</h4>
      {loading ? (
        <span aria-hidden="true" className="mt-3 block h-12 animate-pulse motion-reduce:animate-none rounded-field bg-hairline" />
      ) : (
        <MarketChanges route={route} changes={changes?.changes ?? null} since={changes?.since ?? null} className="mt-3" />
      )}
      <p className="mt-3 text-micro text-muted-foreground">
        {sources ? `Read every 10 minutes from ${sources}. ` : ""}
        {route.depth ? "Swap depth quoted on Jupiter every 30 minutes. " : ""}Hermes records each change to the limits, borrowers&apos;
        terms, fees and price feed, and alerts anyone following the route.
      </p>
    </div>
  )
}

function History({ route }: { route: YieldRoute }) {
  const [range, setRange] = useState<HistoryRange>(30)
  const [metric, setMetric] = useState<Metric>("apy")
  const { history, error, loading, retry } = useHistory(route.id, range)
  const inToken = !!history?.points.some((point) => point.deposits != null)
  const data = history ? series(history, metric, inToken) : []
  const values = data.map((point) => point.value).filter((value): value is number => value != null)
  const enough = values.length >= 2
  const { min, max } = enough ? niceRange(values) : { min: 0, max: 1 }
  const step = (max - min) / 4
  const format = (value: number) =>
    metric === "apy" ? `${(value * 100).toFixed(2)}%` : inToken ? tokenAmount(value, route.token) : usd(value)
  const axisFormat = (value: number) =>
    metric === "apy" ? `${(value * 100).toFixed(step * 100 < 0.1 ? 2 : 1)}%` : inToken ? tokenAmount(value, "").trim() : usd(value)
  const since = history?.since ? new Date(history.since) : null
  const partial = since && Date.now() - since.getTime() < range * 86_400_000
  const metricName = metric === "apy" ? "APY" : "Deposits"

  return (
    <div className="px-4 py-5 @md:px-5 @2xl:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingToggle
          label="Chart"
          options={[
            { value: "apy" as Metric, label: "APY" },
            { value: "deposits" as Metric, label: "Deposits" },
          ]}
          value={metric}
          onChange={setMetric}
          size="pill-32"
          fill="bg-secondary text-foreground"
        />
        <SlidingToggle
          label="Range"
          options={RANGES.map((option) => ({ value: option.value, label: option.label, ariaLabel: option.long }))}
          value={`${range}`}
          onChange={(value) => setRange(Number(value) as HistoryRange)}
          size="pill-32"
          fill="bg-secondary text-foreground"
        />
      </div>

      <div className="mt-4">
        {error ? (
          <div className="grid h-[240px] place-items-center rounded-field bg-plate text-center">
            <div className="flex flex-col items-center gap-3 px-4">
              <p className="text-small text-muted-foreground">{error}</p>
              <button type="button" onClick={retry} className="btn-soft pill-32 text-small">
                <RotateCw className="size-3.5" aria-hidden="true" />
                <span>Try again</span>
              </button>
            </div>
          </div>
        ) : loading ? (
          <span aria-hidden="true" className="block h-[240px] animate-pulse motion-reduce:animate-none rounded-field bg-hairline" />
        ) : !enough ? (
          <p className="grid h-[240px] place-items-center rounded-field bg-plate px-4 text-center text-small text-muted-foreground">
            Not enough readings yet. Hermes reads every route every 10 minutes, so the line fills in.
          </p>
        ) : (
          <>
            <LineChart
              data={data}
              format={format}
              axisFormat={axisFormat}
              height={240}
              min={min}
              max={max}
              label={`${route.name} ${metricName.toLowerCase()} over the last ${range} days`}
              tableHead={["When", metricName]}
              when={(at) => dateTime(at, range)}
            />
            {/* Every value as a table, for screen readers. In a div: a table ignores the 1px box sr-only sets. */}
            <div className="sr-only">
              <table>
              <caption>
                {route.name} {metricName} over the last {range} days
              </caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">{metricName}</th>
                </tr>
              </thead>
              <tbody>
                {data
                  .filter((point) => point.value != null)
                  .map((point) => (
                    <tr key={point.at}>
                      <td>{dateTime(point.at, range)}</td>
                      <td>{format(point.value!)}</td>
                    </tr>
                  ))}
              </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <p className="mt-3 text-micro text-muted-foreground">
        {metric === "apy"
          ? `Hermes's own readings every 10 minutes, the middle reading of ${BIN_WORDS[range]}. Today's APY${apyWindowText(route)} from ${sourceName(route)}.`
          : `What is deposited in ${route.name}${inToken ? ` in ${route.token}, so price moves don't count` : ""}: Hermes's own readings, the middle one of ${BIN_WORDS[range]}.`}
        {partial && since && ` Hermes has read this route since ${since.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.`}
      </p>
    </div>
  )
}

// A split has no single route: each part side by side with the numbers that matter for it
function SplitDetail({ routes }: { routes: YieldRoute[] }) {
  return (
    <div className="px-4 py-5 @md:px-5 @2xl:px-6">
      <h2 className="text-title font-semibold">Split across {routes.length} top rated routes</h2>
      <p className="mt-1 text-small text-muted-foreground">An even share in each. Pick one route in the list to end the split.</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-small">
          <thead>
            <tr>
              {["Route", "Route score", "APY", "Deposited", "Exit"].map((head) => (
                <th key={head} scope="col" className="label-caps bg-plate px-3 py-2 text-left first:rounded-l-row last:rounded-r-row">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {routes.map((route) => {
              const exit = exitStat(route)
              return (
                <tr key={route.id} className="border-b border-row-line last:border-b-0">
                  <td className="px-3 py-3">
                    <span className="flex items-center gap-3">
                      <Medallion route={route} className="size-8" />
                      <span className="font-semibold">{route.name}</span>
                    </span>
                  </td>
                  <td className="px-3 py-3 tabular-nums">{route.safety?.score ?? "–"}</td>
                  <td className="px-3 py-3 tabular-nums">{formatApy(route)}</td>
                  <td className="px-3 py-3 tabular-nums">{usd(route.tvl)}</td>
                  <td className="px-3 py-3 tabular-nums" title={exit?.label}>
                    {exit?.value ?? "–"}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function DetailSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-5 px-5 py-5 @2xl:px-6">
      <div className="flex items-center gap-4">
        <span className="size-12 animate-pulse motion-reduce:animate-none rounded-full bg-secondary" />
        <span className="h-5 w-40 animate-pulse motion-reduce:animate-none rounded-full bg-secondary" />
      </div>
      <span className="h-20 animate-pulse motion-reduce:animate-none rounded-field bg-hairline" />
      <span className="h-[240px] animate-pulse motion-reduce:animate-none rounded-field bg-hairline" />
    </div>
  )
}
