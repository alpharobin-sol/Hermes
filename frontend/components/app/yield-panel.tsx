"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useWallet } from "@solana/wallet-adapter-react"
import { ConnectWalletDialog } from "./wallet-connect/CustomConnectKit"

import { YieldAPI, type SolReserveDetail, type YieldRoute } from "@/lib/api/yield-api"
import { SOL_FEE_RESERVE, useTokenBalances } from "@/hooks/use-token-balances"
import { useLoading } from "./layout/loading-context"
import { useLiveQuotes, type Horizon } from "./live-quotes"
import { cn } from "@/lib/utils"
import { RouteDetail } from "./route-detail"
import { boardBest } from "./rate-board"
import { isOverCap, type BalanceIssue } from "./deposit-panel"
import { DepositDialog } from "./deposit-dialog"
import { PayDialog } from "./pay-dialog"
import { payQuickAmount, usePayEstimate, type PayWithState } from "./pay-with"
import { IS_DEVNET } from "@/lib/network"
import { BASE_TOKENS } from "./tokens"
import { compareRoutes, isTopRated, type SortBy, type View } from "./safety"
import { Onboarding } from "./onboarding"
import { SplitDialog, splitAmounts, splitCandidates, splitCap, splitReserve, type SplitSize, type SplitState } from "./split"
import { MatchDialog, compareMatch, fitsMatch, readMatch, saveMatch, type MatchPrefs } from "./match"
import { track } from "@/lib/analytics"
import { QueryBar } from "./compare/query-bar"
import { RouteList } from "./compare/route-list"
import { DepositPreview } from "./compare/deposit-preview"
import { isPhoneLayout, readCompareParams, readSavedAmount, saveAmount, writeCompareParams } from "./compare/compare-url"

const RATE_REFRESH_MS = 60 * 1000

// Round down so a quick amount never exceeds what the wallet can spend
function floorTo(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.floor(value * factor) / factor
}

// The oldest update among the routes shown, so the label never claims fresher rates than it has
function ratesReadAt(routes: YieldRoute[]): string | null {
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
  // Top rated is the first screen, every top rated route in it. All routes is one tap away.
  const [view, setView] = useState<View>("top-rated")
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
  // Phones and small tablets: the list, then the picked route as its own step (and its own history entry). Wider
  // screens show both, so the step changes nothing there and a rotation keeps whatever was on screen.
  const [phoneStep, setPhoneStep] = useState<"list" | "route">("list")
  const listScroll = useRef(0)
  // The address and this tab's storage are read once, before anything is written back to them
  const [restored, setRestored] = useState(false)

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

  // What the address says to show: a route page's Launch app opens /app?route=jito on that route (its token, and All
  // routes when it isn't top rated); Back from a route page, a reload or a shared link restores the token, horizon,
  // view and order; the landing page's Help me choose opens /app?sort=match with the questions.
  const linkedRoute = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    const params = readCompareParams()
    linkedRoute.current = params.route
    const token = params.token && BASE_TOKENS.some((candidate) => candidate.symbol === params.token) ? params.token : null
    if (token) setSelectedSymbol(token)
    setAmount(readSavedAmount(token ?? BASE_TOKENS[0].symbol))
    if (params.horizon) setHorizon(params.horizon)
    if (params.view) setView(params.view)
    if (params.sort === "apy") setSortBy("apy")
    if (params.sort === "match") {
      const saved = readMatch()
      if (saved) {
        setMatchPrefs(saved)
        setHorizon(saved.horizon)
        setSortBy("match")
      } else {
        setMatchOpen(true)
      }
    }
    if (params.step === "route" && params.route && isPhoneLayout()) setPhoneStep("route")
    setRestored(true)
  }, [])

  useEffect(() => {
    const route = linkedRoute.current ? routes.find((candidate) => candidate.id === linkedRoute.current) : undefined
    if (!route) return
    linkedRoute.current = null
    setSelectedSymbol(route.token)
    if (!isTopRated(route)) setView("all")
    setSelectedId(route.id)
  }, [routes])

  // Back and Forward move between the list and a route on phones, and between picked routes
  useEffect(() => {
    const onPop = () => {
      const params = readCompareParams()
      if (params.route) setSelectedId(params.route)
      if (params.step === "route") {
        setPhoneStep("route")
        return
      }
      setPhoneStep("list")
      requestAnimationFrame(() => window.scrollTo({ top: listScroll.current, behavior: "instant" }))
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  // What is on screen goes back into the address (replacing the entry, so Back still leaves the page) and the amount
  // into this tab's storage
  useEffect(() => {
    if (!restored) return
    writeCompareParams({ token: selectedSymbol, horizon, view, sort: sortBy })
  }, [restored, selectedSymbol, horizon, view, sortBy])
  useEffect(() => {
    if (restored) saveAmount(selectedSymbol, amount)
  }, [restored, selectedSymbol, amount])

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

  // Safety Score or APY. Either one ends Help me choose's ranking; the answers stay saved for next time.
  const handleSort = (sort: SortBy) => {
    if (sort === "match") {
      setMatchOpen(true)
      return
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
    setAmount(readSavedAmount(symbol))
    writeCompareParams({ route: null })
  }

  // Picking a route: beside the list on a wide screen; on a phone, its own step and history entry, so Back returns to
  // the list where it was. Picking one route means a single deposit, so it ends a split.
  const handleSelect = (id: string) => {
    if (id !== selectedRoute?.id) track("opportunity_viewed", { route: id })
    setSelectedId(id)
    setSplitOn(false)
    if (!isPhoneLayout()) {
      writeCompareParams({ route: id })
      return
    }
    listScroll.current = window.scrollY
    writeCompareParams({ route: id, step: "route" }, "push")
    setPhoneStep("route")
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }))
  }

  const backToList = useCallback(() => {
    if (readCompareParams().step === "route") {
      window.history.back()
      return
    }
    setPhoneStep("list")
    requestAnimationFrame(() => window.scrollTo({ top: listScroll.current, behavior: "instant" }))
  }, [])

  // Getting started's deposit step: the amount box in view and focused, the preview's on a phone's route step
  const focusAmount = () => {
    const input = document.getElementById(isPhoneLayout() && phoneStep === "route" ? "preview-amount" : "compare-amount")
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

  const ratesStatus = loading ? "loading" : error ? "error" : "ready"
  const shownRoute = loading || error ? null : selectedRoute
  const overCap = splitActive ? split.overCap : isOverCap(shownRoute, numericAmount)

  return (
    <section
      ref={ratesRef}
      id="rates"
      aria-label="Compare routes"
      // One column on phones and small tablets: the query and the list, then the picked route as its own step. From
      // 1024px two columns that aren't equal: the query, the list and the picked route's numbers on the left, the
      // deposit preview on the right, in view while the left column scrolls (sticky-column, above). The frame spans the
      // screen up to 1920px (owner's call, 6 Dec 2026), and from 1800px a third column takes the picked route's numbers,
      // so the list keeps a width its rows read well at.
      className="app-frame grid grid-cols-1 items-start gap-4 pb-8 pt-4 md:gap-5 md:pb-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_auto_1fr] lg:gap-6 lg:pt-8 xl:grid-cols-[minmax(0,1fr)_384px] 2xl:grid-cols-[minmax(0,1fr)_408px] min-[112.5rem]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_420px]"
    >
      <QueryBar
        tokens={tokens}
        token={selectedToken}
        onToken={handleToken}
        amount={amount}
        onAmount={setAmount}
        invalid={!!balanceIssue || overCap}
        horizon={horizon}
        onHorizon={handleHorizon}
        isConnected={isConnected}
        balanceKnown={balanceKnown}
        balanceOf={payToken && !splitActive ? payToken : selectedToken}
        onQuickAmount={onQuickAmount}
        isQuickActive={isQuickActive}
        ratesAt={ratesReadAt(forToken)}
        refreshing={refreshing}
        loading={loading}
        onRefresh={() => (error ? setReloadKey((key) => key + 1) : refreshRates())}
        className={cn("lg:col-start-1 lg:row-start-1", phoneStep === "route" && "max-lg:hidden")}
      />

      <RouteList
        token={selectedToken.symbol}
        routes={visibleRoutes}
        totalForToken={forToken.length}
        view={view}
        onView={handleView}
        sortBy={sortBy}
        onSort={handleSort}
        match={match}
        onMatch={() => setMatchOpen(true)}
        onClearMatch={() => setSortBy("safety")}
        split={split}
        // During a split no single route is picked. Picking one ends the split.
        selectedId={splitActive ? null : (selectedRoute?.id ?? null)}
        onSelect={handleSelect}
        amount={numericAmount}
        horizon={horizon}
        live={live}
        loading={loading}
        error={error}
        onRetry={() => setReloadKey((key) => key + 1)}
        className={cn("lg:col-start-1 lg:row-start-2", phoneStep === "route" && "max-lg:hidden")}
      />

      <DepositPreview
        token={selectedToken}
        route={shownRoute}
        ratesStatus={ratesStatus}
        amount={amount}
        onAmount={setAmount}
        numericAmount={numericAmount}
        isConnected={isConnected}
        balanceKnown={balanceKnown}
        spendable={spendableBalance}
        balanceIssue={balanceIssue}
        solShort={solShort}
        onQuickAmount={onQuickAmount}
        isQuickActive={isQuickActive}
        live={live}
        horizon={horizon}
        split={split}
        payWith={payWith}
        onConnect={() => setWalletModalVisible(true)}
        onReview={handleReview}
        onBack={backToList}
        className={cn(
          "sticky-column lg:sticky lg:top-24 lg:col-start-2 lg:row-span-3 lg:row-start-1 min-[112.5rem]:col-start-3",
          // A split is previewed beside the list on phones too, where it takes the place of a picked route
          phoneStep === "list" && !splitActive && "max-lg:hidden"
        )}
      />

      <RouteDetail
        id="route-details"
        route={shownRoute}
        sameToken={forToken}
        split={splitActive ? splitRoutes : null}
        loading={loading}
        className={cn("scroll-mt-24 lg:col-start-1 lg:row-start-3 min-[112.5rem]:col-start-2 min-[112.5rem]:row-span-3 min-[112.5rem]:row-start-1", phoneStep === "list" && "max-lg:hidden", !!error && "hidden")}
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
