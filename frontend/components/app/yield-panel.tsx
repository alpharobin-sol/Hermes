"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useWallet } from "@solana/wallet-adapter-react"
import { ConnectWalletDialog } from "./wallet-connect/CustomConnectKit"
import { typedAmount } from "@/lib/amount"
import { RefreshCw } from "lucide-react"

import { YieldAPI, type SolReserveDetail, type YieldRoute } from "@/lib/api/yield-api"
import { SOL_FEE_RESERVE, useTokenBalances } from "@/hooks/use-token-balances"
import { useLoading } from "./layout/loading-context"
import { NetworkPill } from "./layout/network-pill"
import { useLiveQuotes, type Horizon } from "./live-quotes"
import { cn } from "@/lib/utils"
import { RouteDetail } from "./route-detail"
import { RateBoard, boardBest } from "./rate-board"
import { DepositPanel, type BalanceIssue } from "./deposit-panel"
import { DepositDialog } from "./deposit-dialog"
import { PayDialog } from "./pay-dialog"
import { payQuickAmount, usePayEstimate, type PayWithState } from "./pay-with"
import { IS_DEVNET } from "@/lib/network"
import { MobileDeposit } from "./mobile-deposit"
import { BASE_TOKENS } from "./tokens"
import { compareRoutes, isTopRated, type SortBy, type View } from "./safety"
import { Onboarding } from "./onboarding"
import { SplitDialog, SplitToggle, splitAmounts, splitCandidates, splitCap, splitReserve, type SplitSize, type SplitState } from "./split"
import { MatchDialog, compareMatch, fitsMatch, readMatch, saveMatch, type MatchPrefs } from "./match"
import { track } from "@/lib/analytics"

const RATE_REFRESH_MS = 60 * 1000

// Round down so a quick amount never exceeds what the wallet can spend
function floorTo(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.floor(value * factor) / factor
}

// The oldest update among the routes shown, so the label never claims fresher rates than it has
function updatedLabel(routes: YieldRoute[]): string | null {
  const times = routes.map((route) => Date.parse(route.updatedAt)).filter((t) => !isNaN(t))
  if (times.length === 0) return null
  const oldest = new Date(Math.min(...times))
  return `${oldest.toISOString().slice(11, 16)} UTC`
}

// initialRoutes: live rates rendered on the server, so the page arrives with routes instead of a loading state
export function YieldPanel({ initialRoutes }: { initialRoutes?: YieldRoute[] | null }) {
  const { balances, isConnected, refresh: refreshBalances } = useTokenBalances()
  const { publicKey } = useWallet()
  const [walletModalVisible, setWalletModalVisible] = useState(false)
  const { setIsLoading } = useLoading()

  const [routes, setRoutes] = useState<YieldRoute[]>(initialRoutes ?? [])
  const [loading, setLoading] = useState(!initialRoutes?.length)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [selectedSymbol, setSelectedSymbol] = useState(BASE_TOKENS[0].symbol)
  const [amount, setAmount] = useState("")
  // Top rated is the first screen. All routes is one tap away.
  const [view, setView] = useState<View>("top-rated")
  // Lists show the top three routes until "Show all"
  const [expanded, setExpanded] = useState(false)
  // Routes lead with the Safety Score. APY is one tap away.
  const [sortBy, setSortBy] = useState<SortBy>("safety")
  // How long the money stays in: what the routes' figures and the best quote count over
  const [horizon, setHorizon] = useState<Horizon>("1y")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Match: the user's answers on risk, time and access, kept on this device. Asked the first time Match is picked.
  const [matchPrefs, setMatchPrefs] = useState<MatchPrefs | null>(null)
  const [matchOpen, setMatchOpen] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  // Top rated split: even parts across the highest-scoring top rated routes, signed in one approval
  const [splitOn, setSplitOn] = useState(false)
  const [splitSize, setSplitSize] = useState<SplitSize>(3)
  const [splitReviewOpen, setSplitReviewOpen] = useState(false)
  // Pay with: the token paid with, when it isn't the route's own. The last share button pressed, and what it gave.
  const [paySymbol, setPaySymbol] = useState<string | null>(null)
  const [payQuick, setPayQuick] = useState<{ pct: string; amount: number } | null>(null)
  const mobileCardRef = useRef<HTMLElement>(null)

  // Rates refresh every minute, like a live swap quote, without the loading state. A failed refresh keeps the
  // last rates.
  const [refreshing, setRefreshing] = useState(false)
  const refreshRates = () => {
    setRefreshing(true)
    return YieldAPI.getRoutes()
      .then((data) => {
        setRoutes(data)
        setError(null)
      })
      .catch(() => {})
      .finally(() => setRefreshing(false))
  }

  // Every route, once. Rates show before an amount is typed. Amount and view are applied here.
  // Rates from the server refresh quietly on load instead of showing the loading state again.
  const quietFirstLoad = useRef(!!initialRoutes?.length)
  useEffect(() => {
    if (quietFirstLoad.current) {
      quietFirstLoad.current = false
      refreshRates()
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setIsLoading(true)
    setError(null)

    YieldAPI.getRoutes(undefined, { signal: controller.signal })
      .then((data) => setRoutes(data))
      .catch((err) => {
        if (err?.name === "AbortError") return
        setRoutes([])
        console.warn("Rates failed", err)
        setError("Hermes didn't answer. Your funds aren't affected. Check your connection, then try again.")
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
          setIsLoading(false)
        }
      })

    return () => controller.abort()
  }, [reloadKey, setIsLoading])

  // The minute refresh pauses while a deposit or split dialog is open, so the routes under review never change or drop out
  const reviewOpenRef = useRef(false)
  useEffect(() => {
    reviewOpenRef.current = reviewOpen || splitReviewOpen
  }, [reviewOpen, splitReviewOpen])
  useEffect(() => {
    const timer = setInterval(() => {
      if (reviewOpenRef.current || document.hidden) return
      refreshRates()
    }, RATE_REFRESH_MS)
    return () => clearInterval(timer)
  }, [])

  // The token picker lists only tokens with at least one route. SOL shows while rates load.
  const tokens = useMemo(() => {
    const withRoutes = BASE_TOKENS.filter((token) => routes.some((route) => route.token === token.symbol))
    const list = withRoutes.length > 0 ? withRoutes : [BASE_TOKENS[0]]
    return list.map((token) => ({
      ...token,
      balance: balances[token.symbol] ?? 0,
    }))
  }, [balances, routes])
  const selectedToken = tokens.find((token) => token.symbol === selectedSymbol) ?? tokens[0]

  useEffect(() => setMatchPrefs(readMatch()), [])
  // What a deposit keeps back in SOL for the connected wallet: no rent for accounts it already holds. Read again when the
  // wallet or its SOL changes (after a deposit or a withdrawal). Until it loads, each route's first-deposit figure holds.
  const holdBacks = useHoldBacks(publicKey?.toBase58() ?? null, balances.SOL)
  const walletRoutes = useMemo(
    () =>
      holdBacks
        ? routes.map((route) =>
            holdBacks[route.id]
              ? { ...route, solReserveFirst: route.solReserve, solReserve: holdBacks[route.id].total, solReserveParts: holdBacks[route.id].parts }
              : route
          )
        : routes,
    [routes, holdBacks]
  )

  // Match shows only the routes that fit the answers, in place of the Top rated and All routes views
  const match = sortBy === "match" ? matchPrefs : null
  const forToken = useMemo(
    () =>
      walletRoutes
        .filter((route) => route.token === selectedToken.symbol)
        .sort(match ? compareMatch(horizon) : compareRoutes(sortBy === "apy" ? "apy" : "safety")),
    [walletRoutes, selectedToken.symbol, sortBy, match, horizon]
  )
  const typeAmount = (text: string) => {
    const value = typedAmount(text)
    if (value !== null) setAmount(value)
  }
  const numericAmount = useMemo(() => {
    const parsed = Number.parseFloat(amount.replace(/,/g, ""))
    return isNaN(parsed) || parsed < 0 ? 0 : parsed
  }, [amount])

  // The view's routes. Match shows the routes that fit the answers; otherwise Top rated or All routes.
  const inView = match ? forToken.filter((route) => fitsMatch(route, match)) : view === "all" ? forToken : forToken.filter(isTopRated)

  // Live quotes for the amount on every route Hermes deposits into for the token (under Match, the routes that fit),
  // so the best quote is known even when it isn't top rated. Paused while the dialog is open.
  const quoteIds = (match ? inView : forToken)
    .filter((route) => route.deposit)
    .map((route) => route.id)
    .sort()
  const live = useLiveQuotes(selectedToken.symbol, numericAmount, quoteIds, reviewOpen || splitReviewOpen)

  // The best route always shows, the way Titan always shows its best quote (owner's call, 15 Dec 2026): the token's
  // best APY, or its best quote once an amount is typed, joins Top rated in its sort place when it isn't top rated.
  // Match keeps to the answers.
  const tokenBest = match ? null : boardBest(forToken, numericAmount, live, horizon, null).best
  const visibleRoutes = tokenBest && !inView.includes(tokenBest) ? forToken.filter((route) => route === tokenBest || inView.includes(route)) : inView
  const selectedRoute = visibleRoutes.find((route) => route.id === selectedId) ?? visibleRoutes[0] ?? null

  // A route page's Launch app opens /app?route=jito on that route: its token, and All routes when it isn't top rated
  const linkedRoute = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (linkedRoute.current === undefined) linkedRoute.current = new URLSearchParams(window.location.search).get("route")
    const route = linkedRoute.current ? routes.find((candidate) => candidate.id === linkedRoute.current) : undefined
    if (!route) return
    linkedRoute.current = null
    setSelectedSymbol(route.token)
    if (!isTopRated(route)) setView("all")
    setSelectedId(route.id)
  }, [routes])

  // The landing page's three questions open /app?sort=match&token=USDC, their answers already saved on this device
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get("sort") !== "match") return
    const saved = readMatch()
    if (!saved) return
    const token = params.get("token")
    if (token && BASE_TOKENS.some((candidate) => candidate.symbol === token)) setSelectedSymbol(token)
    setMatchPrefs(saved)
    setHorizon(saved.horizon)
    setSortBy("match")
  }, [])


  // In-app events (lib/analytics.ts, after Accept All). The page once per visit; the list each time its token or view
  // settles (a link that opens on another token or Match moves it once, not twice); an amount once typing has settled;
  // and the live quotes the first time they arrive for that amount, never on the 15-second refresh.
  useEffect(() => track("page_viewed", { page: "app" }), [])
  const listView = match ? "match" : view === "all" ? "all" : "top_rated"
  const listedKey = useRef("")
  useEffect(() => {
    const key = `${selectedToken.symbol}:${listView}`
    const timer = setTimeout(() => {
      if (listedKey.current === key) return
      listedKey.current = key
      track("opportunity_list_viewed", { token: selectedToken.symbol, view: listView, sort: sortBy })
    }, 600)
    return () => clearTimeout(timer)
  }, [selectedToken.symbol, listView, sortBy])
  const [settledAmount, setSettledAmount] = useState<string | null>(null)
  const enteredKey = useRef("")
  useEffect(() => {
    if (!(numericAmount > 0)) return
    const key = `${selectedToken.symbol}:${numericAmount}`
    const timer = setTimeout(() => {
      setSettledAmount(key)
      if (enteredKey.current === key) return
      enteredKey.current = key
      track("amount_entered", { token: selectedToken.symbol, amount: numericAmount })
    }, 1500)
    return () => clearTimeout(timer)
  }, [selectedToken.symbol, numericAmount])
  const quotedKey = useRef("")
  useEffect(() => {
    const key = `${selectedToken.symbol}:${numericAmount}`
    if (settledAmount !== key || live.status !== "ready" || quotedKey.current === key) return
    const quoted = Object.values(live.byRoute).filter((entry) => entry.quote).length
    if (quoted === 0) return
    quotedKey.current = key
    const best = boardBest(visibleRoutes, numericAmount, live, horizon, match).quoted?.id
    track("quote_received", { token: selectedToken.symbol, amount: numericAmount, best, quoted })
  }, [settledAmount, live, selectedToken.symbol, numericAmount, visibleRoutes, horizon, match])

  // The split's routes and parts, and quotes for one part's amount
  const candidates = useMemo(() => splitCandidates(forToken), [forToken])
  const splitActive = splitOn && candidates.length >= 2
  const splitRoutes = candidates.slice(0, Math.min(splitSize, candidates.length))
  const splitParts = splitActive && numericAmount > 0 ? splitAmounts(amount, splitRoutes.length, selectedToken.symbol) : []
  const splitLive = useLiveQuotes(
    selectedToken.symbol,
    splitParts.length > 0 ? Number(splitParts[0]) : 0,
    splitActive ? splitRoutes.map((route) => route.id).sort() : [],
    reviewOpen || splitReviewOpen
  )
  const splitCapValue = splitCap(splitRoutes)

  // Keep the route's hold-back (every part's, for a split) so the deposit can pay its fees and the accounts it opens
  const solReserve = splitActive ? splitReserve(splitRoutes, SOL_FEE_RESERVE) : (selectedRoute?.solReserve ?? SOL_FEE_RESERVE)
  const spendableBalance =
    selectedToken.symbol === "SOL" ? Math.max(0, selectedToken.balance - solReserve) : selectedToken.balance

  // Pay with another token than the route's own (Engine III): mainnet, one route at a time, never during a split. The
  // amount stays in the route's token; what it costs in the other token is an estimate from Jupiter, checked by the API.
  const payTerms = !IS_DEVNET && !splitActive ? (selectedRoute?.payWith ?? null) : null
  const payToken =
    payTerms && paySymbol && paySymbol !== selectedToken.symbol ? (tokens.find((token) => token.symbol === paySymbol) ?? null) : null
  const payEstimate = usePayEstimate(payToken?.symbol ?? null, selectedToken.symbol, numericAmount)
  const payReserve = payTerms?.solReserve ?? SOL_FEE_RESERVE
  const paySpendable = payToken ? (payToken.symbol === "SOL" ? Math.max(0, payToken.balance - payReserve) : payToken.balance) : 0

  // Only judge the amount once the wallet's balance for this token (or the one paid with) has loaded
  const balanceKnown = isConnected && balances[(payToken ?? selectedToken).symbol] !== undefined
  const payCost = payEstimate.status === "ready" ? payEstimate.amount : null
  const balanceIssue: BalanceIssue =
    !balanceKnown || numericAmount <= 0
      ? null
      : payToken
        ? payCost === null
          ? null
          : payCost > payToken.balance
            ? "insufficient"
            : payCost > paySpendable
              ? "fee-reserve"
              : null
        : numericAmount > selectedToken.balance
          ? "insufficient"
          : numericAmount > spendableBalance
            ? "fee-reserve"
            : null

  // A USDC or USDT deposit, or one paid with them, pays its fees and any first-deposit rent in SOL. The wallet's SOL
  // when it is short of that.
  const solBalance = balances.SOL
  const neededSol = payToken ? payReserve : splitActive ? solReserve : selectedRoute?.solReserve
  const solShort =
    isConnected && (payToken ?? selectedToken).symbol !== "SOL" && neededSol != null && solBalance !== undefined && solBalance < neededSol
      ? solBalance
      : null

  const payWith: PayWithState | undefined =
    payTerms && tokens.length > 1
      ? {
          options: [selectedToken, ...tokens.filter((token) => token.symbol !== selectedToken.symbol)],
          pay: payToken,
          onPay: (symbol) => {
            const next = symbol && symbol !== selectedToken.symbol ? symbol : null
            if (next !== (payToken?.symbol ?? null))
              track("strategy_selected", next ? { strategy: "pay_with", pay: next } : { strategy: "single" })
            setPaySymbol(symbol)
            setPayQuick(null)
          },
          estimate: payEstimate,
          steps: payTerms.steps,
          reserve: payReserve,
          spendable: paySpendable,
        }
      : undefined

  // Picking Match asks the questions the first time, then uses the saved answers and their time
  const handleSort = (sort: SortBy) => {
    if (sort === "match") {
      if (!matchPrefs) {
        setMatchOpen(true)
        return
      }
      setHorizon(matchPrefs.horizon)
      setSelectedId(null)
    }
    if (sort !== sortBy) track("sort_changed", { sort })
    setSortBy(sort)
  }

  // New answers show their best route: it becomes the pick, and a split ends
  const applyMatch = (prefs: MatchPrefs) => {
    track("risk_preference_selected", { risk: prefs.risk, horizon: prefs.horizon, liquidity: prefs.access })
    if (sortBy !== "match") track("sort_changed", { sort: "match" })
    saveMatch(prefs)
    setMatchPrefs(prefs)
    setHorizon(prefs.horizon)
    setSortBy("match")
    setSelectedId(null)
    setExpanded(false)
    setSplitOn(false)
    setMatchOpen(false)
  }

  // While Match sorts, the time is one of the answers, so a new horizon is saved with them
  const handleHorizon = (next: Horizon) => {
    if (next !== horizon) track("filter_applied", { filter: "horizon", value: next })
    setHorizon(next)
    if (match) {
      const prefs = { ...match, horizon: next }
      saveMatch(prefs)
      setMatchPrefs(prefs)
    }
  }

  const split: SplitState = {
    available: candidates.length >= 2,
    on: splitActive,
    onChange: (on: boolean) => {
      if (on !== splitActive) track("strategy_selected", on ? { strategy: "split", parts: Math.min(splitSize, candidates.length) } : { strategy: "single" })
      setSplitOn(on)
    },
    size: splitSize,
    onSize: (size: SplitSize) => {
      if (size !== splitSize && splitActive) track("strategy_selected", { strategy: "split", parts: Math.min(size, candidates.length) })
      setSplitSize(size)
    },
    maxSize: Math.min(3, candidates.length),
    routes: splitRoutes,
    amounts: splitParts,
    live: splitLive,
    horizon,
    onHorizon: handleHorizon,
    cap: splitCapValue,
    overCap: splitActive && splitCapValue != null && numericAmount > splitCapValue,
    reserve: solReserve,
  }

  const quickAmount = (pct: string) => {
    const percentage = pct === "Max" ? 100 : Number.parseInt(pct.replace("%", ""))
    return floorTo((spendableBalance * percentage) / 100, 4)
  }

  // Paid with another token, a share of that token's balance in the route's token: what it buys on Jupiter
  const onQuickAmount = (pct: string) => {
    if (!payToken) {
      setAmount(String(quickAmount(pct)))
      return
    }
    const share = pct === "Max" ? 1 : Number.parseInt(pct.replace("%", "")) / 100
    void payQuickAmount(payToken.symbol, selectedToken.symbol, paySpendable, share).then((value) => {
      if (value === null) return
      setAmount(String(value))
      setPayQuick({ pct, amount: value })
    })
  }
  const isQuickActive = (pct: string) =>
    balanceKnown &&
    numericAmount > 0 &&
    (payToken ? payQuick?.pct === pct && payQuick.amount === numericAmount : numericAmount === quickAmount(pct))

  const handleView = (next: View) => {
    if (next !== view) track("filter_applied", { filter: "view", value: next === "all" ? "all" : "top_rated" })
    setView(next)
  }

  const handleToken = (symbol: string) => {
    if (symbol === selectedToken.symbol) return
    track("asset_selected", { token: symbol })
    // An amount typed for one token means nothing for another, nor what it was paid with
    setSelectedSymbol(symbol)
    setPaySymbol(null)
    setPayQuick(null)
    setSelectedId(null)
    setExpanded(false)
    setAmount("")
  }

  // On phones the list sits under the deposit card, so picking a route brings the card back into view. Picking one
  // route means a single deposit, so it ends a split.
  const handleSelect = (id: string) => {
    if (id !== selectedRoute?.id) track("opportunity_viewed", { route: id })
    setSelectedId(id)
    setSplitOn(false)
    if (window.matchMedia("(max-width: 1023px)").matches) {
      mobileCardRef.current?.scrollIntoView({ behavior: "instant", block: "start" })
    }
  }

  // Getting started's deposit step: the amount box, the card's on phones and tablets, the panel's on desktop
  const focusAmount = () => {
    const input = document.getElementById(window.matchMedia("(max-width: 1023px)").matches ? "mobile-amount" : "deposit-amount")
    input?.scrollIntoView({ behavior: "instant", block: "center" })
    setTimeout(() => input?.focus({ preventScroll: true }), 300)
  }

  // The side columns stick 96px down, under the header. One taller than the screen (a split on a short laptop, every
  // route shown) takes a lower stop, so it scrolls with the page until its foot shows and then holds there: its
  // button never hides inside a scroll of its own. Only from 1024px, where the columns are sticky at all.
  const ratesRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const columns = [...(ratesRef.current?.querySelectorAll<HTMLElement>(".sticky-column") ?? [])]
    if (columns.length === 0) return
    const place = () => {
      for (const column of columns) column.style.top = `${Math.min(96, window.innerHeight - column.offsetHeight - 16)}px`
    }
    place()
    const observer = new ResizeObserver(place)
    for (const column of columns) observer.observe(column)
    window.addEventListener("resize", place)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", place)
    }
  }, [])

  const handleReview = () => {
    if (!publicKey) {
      setWalletModalVisible(true)
      return
    }
    if (splitActive) setSplitReviewOpen(true)
    else setReviewOpen(true)
  }

  return (
    <section
      ref={ratesRef}
      id="rates"
      aria-label="Rates"
      // Phones and tablets: one column, the deposit card first. From 1024px the routes with the picked route's numbers
      // under them, the deposit on the right. From 1280px (most laptops) three columns, the way Titan lays out its
      // token list, the picked token and the swap: routes, the picked route, the deposit, each wider as the screen
      // grows. The frame spans the screen, up to 1920px. The side columns stay in view while the picked route's column
      // scrolls (the design audit, 6 Dec 2026): the deposit from 1024px, the routes from 1280px (sticky-column, above).
      className="app-frame grid grid-cols-1 scroll-mt-24 items-start gap-5 pb-6 pt-3 md:gap-6 md:pb-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:pt-8 xl:grid-cols-[360px_minmax(0,1fr)_340px] 2xl:grid-cols-[420px_minmax(0,1fr)_380px] min-[112.5rem]:grid-cols-[460px_minmax(0,1fr)_400px]"
    >
      {/* Phones and tablets: a toolbar over the card, like a swap app's. Desktop shows the network in the header. */}
      <div className="-mb-2 flex items-center justify-between gap-3 lg:hidden">
        <NetworkPill />
        <div className="flex items-center gap-2">
          <SplitToggle split={split} />
          <button
            type="button"
            onClick={() => (error ? setReloadKey((key) => key + 1) : refreshRates())}
            disabled={loading || refreshing}
            aria-label="Refresh rates"
            title={updatedLabel(forToken) ? `Rates updated ${updatedLabel(forToken)}` : "Refresh rates"}
            className="grid size-8 place-items-center rounded-full bg-secondary text-muted-foreground transition-colors hover:bg-hairline hover:text-foreground disabled:opacity-60"
          >
            <RefreshCw className={loading || refreshing ? "size-3.5 animate-spin" : "size-3.5"} aria-hidden="true" />
          </button>
        </div>
      </div>

      <MobileDeposit
        ref={mobileCardRef}
        live={live}
        tokens={tokens}
        token={selectedToken}
        onToken={handleToken}
        amount={amount}
        onAmount={typeAmount}
        numericAmount={numericAmount}
        isConnected={isConnected}
        balanceKnown={balanceKnown}
        spendable={spendableBalance}
        balanceIssue={balanceIssue}
        solShort={solShort}
        onQuickAmount={onQuickAmount}
        isQuickActive={isQuickActive}
        routes={visibleRoutes}
        totalForToken={forToken.length}
        sameToken={forToken}
        view={view}
        onView={handleView}
        expanded={expanded}
        onExpandedChange={setExpanded}
        sortBy={sortBy}
        onSort={handleSort}
        match={match}
        onChangeMatch={() => setMatchOpen(true)}
        horizon={horizon}
        onHorizon={handleHorizon}
        route={loading || error ? null : selectedRoute}
        onSelectRoute={(id) => {
          if (id !== selectedRoute?.id) track("opportunity_viewed", { route: id })
          setSelectedId(id)
          setSplitOn(false)
        }}
        split={split}
        payWith={payWith}
        ratesStatus={loading ? "loading" : error ? "error" : "ready"}
        onConnect={() => setWalletModalVisible(true)}
        onReview={handleReview}
      />

      <RateBoard
        live={live}
        token={selectedToken.symbol}
        view={view}
        onView={handleView}
        expanded={expanded}
        onExpandedChange={setExpanded}
        sortBy={sortBy}
        onSort={handleSort}
        match={match}
        onChangeMatch={() => setMatchOpen(true)}
        horizon={horizon}
        onHorizon={handleHorizon}
        routes={visibleRoutes}
        totalForToken={forToken.length}
        // During a split no single route is picked. Picking one ends the split.
        selectedId={splitActive ? null : (selectedRoute?.id ?? null)}
        onSelect={handleSelect}
        amount={numericAmount}
        loading={loading}
        error={error}
        onRetry={() => setReloadKey((key) => key + 1)}
        // On phones and tablets the card lists every route once an amount is typed, so this list steps aside
        className={cn(
          "sticky-column lg:col-start-1 lg:row-start-1 xl:sticky xl:top-24",
          numericAmount > 0 && !loading && !error && "max-lg:hidden",
        )}
      />

      <RouteDetail
        route={loading || error ? null : selectedRoute}
        sameToken={forToken}
        split={splitActive ? splitRoutes : null}
        loading={loading}
        className={cn("max-lg:hidden lg:col-start-1 lg:row-start-2 xl:col-start-2 xl:row-start-1", !!error && "hidden")}
      />

      <DepositPanel
        token={selectedToken}
        tokens={tokens}
        onToken={handleToken}
        amount={amount}
        onAmount={typeAmount}
        numericAmount={numericAmount}
        isConnected={isConnected}
        balanceKnown={balanceKnown}
        spendable={spendableBalance}
        balanceIssue={balanceIssue}
        solShort={solShort}
        onQuickAmount={onQuickAmount}
        isQuickActive={isQuickActive}
        route={loading || error ? null : selectedRoute}
        ratesStatus={loading ? "loading" : error ? "error" : "ready"}
        onConnect={() => setWalletModalVisible(true)}
        onReview={handleReview}
        split={split}
        payWith={payWith}
        best={selectedRoute != null && boardBest(visibleRoutes, numericAmount, live, horizon, match).best?.id === selectedRoute.id}
        className="sticky-column max-lg:hidden lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 xl:col-start-3 xl:row-span-1"
      />

      <ConnectWalletDialog open={walletModalVisible} onOpenChange={setWalletModalVisible} />
      <Onboarding route={selectedRoute} onConnect={() => setWalletModalVisible(true)} onDeposit={focusAmount} />

      {matchOpen && (
        <MatchDialog
          open={matchOpen}
          onOpenChange={setMatchOpen}
          initial={matchPrefs ?? { risk: "low", horizon, access: "any-day" }}
          routes={forToken}
          token={selectedToken.symbol}
          onSave={applyMatch}
        />
      )}

      {reviewOpen && selectedRoute && payToken && (
        <PayDialog
          open={reviewOpen}
          onOpenChange={setReviewOpen}
          route={selectedRoute}
          amount={numericAmount}
          pay={payToken.symbol}
          onDeposited={refreshBalances}
        />
      )}

      {reviewOpen && selectedRoute && !payToken && (
        <DepositDialog
          open={reviewOpen}
          onOpenChange={setReviewOpen}
          route={selectedRoute}
          amount={numericAmount}
          onDeposited={refreshBalances}
        />
      )}

      {splitReviewOpen && splitActive && (
        <SplitDialog
          open={splitReviewOpen}
          onOpenChange={setSplitReviewOpen}
          token={selectedToken.symbol}
          routes={splitRoutes}
          amounts={splitParts}
          live={splitLive}
          onDeposited={refreshBalances}
        />
      )}
    </section>
  )
}

// The connected wallet's hold-back per route, from the API. Null without a wallet, while loading, or when the API can't
// say: then each route's first-deposit figure holds, the larger one, so nothing is allowed that the API would refuse.
function useHoldBacks(address: string | null, solBalance: number | undefined): Record<string, SolReserveDetail> | null {
  const [value, setValue] = useState<{ address: string; data: Record<string, SolReserveDetail> } | null>(null)
  useEffect(() => {
    if (!address) return
    const controller = new AbortController()
    YieldAPI.getHoldBacks(address, { signal: controller.signal })
      .then((data) => setValue({ address, data }))
      .catch(() => {
        if (!controller.signal.aborted) setValue(null)
      })
    return () => controller.abort()
  }, [address, solBalance])
  return value && value.address === address ? value.data : null
}
