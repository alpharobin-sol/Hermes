import Ionicons from '@expo/vector-icons/Ionicons'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useIsFocused, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native'

import { useAmountText } from '@/features/hermes/amount'
import { AlertChannels, followRoute, useAlertState } from '@/features/hermes/alert-channels'
import { unwatch } from '@/features/hermes/alerts'
import { track, useAnalyticsPage } from '@/features/hermes/analytics'
import { type Route } from '@/features/hermes/api'
import { useBalance, useRoutes, useStatus } from '@/features/hermes/data'
import { amountText, pctText } from '@/features/hermes/format'
import { useHoldBacks, withHoldBacks } from '@/features/hermes/hold-backs'
import { bestQuoteRoute, HorizonToggle, LiveBadge, useLiveQuotes, type Horizon } from '@/features/hermes/live-quotes'
import {
  compareMatch,
  fitsMatch,
  MatchChip,
  MatchNote,
  MatchSheet,
  readMatch,
  saveMatch,
  type MatchPrefs,
} from '@/features/hermes/match'
import { markStep, Onboarding, useOnboarding, type TargetRef, type TourTarget } from '@/features/hermes/onboarding'
import { payQuickAmount, PayWithPicker, usePayEstimate } from '@/features/hermes/pay-with'
import { usePortfolio } from '@/features/hermes/positions'
import { RouteDetails } from '@/features/hermes/route-details'
import { listedRoutes, RouteRows, SplitCard } from '@/features/hermes/route-rows'
import {
  bestApyRoute,
  compareRoutes,
  explainRoute,
  isTopRated,
  listedRoutes as routesFor,
  liveWarning,
  routePaused,
  TOKEN_NAMES,
  TOKENS,
  typeLabel,
  type DepositToken,
} from '@/features/hermes/routes'
import { splitAmounts, splitCandidates, splitCap, splitReserve, type SplitSize } from '@/features/hermes/split'
import { fonts, radius, tabular, type, useTheme } from '@/features/hermes/theme'
import {
  AppHeader,
  Button,
  IconButton,
  LabelCaps,
  Loading,
  Logo,
  NetworkPill,
  Notice,
  Panel,
  scoreColor,
  Segmented,
  Serif,
  Sheet,
  StatusLine,
  Tag,
  TokenMark,
  Txt,
  useSpoken,
} from '@/features/hermes/ui'
import { createWatch, NearContext } from '@/features/hermes/when-near'
import { useHermesConnect } from '@/features/hermes/history-pass'

type Shown = 'top' | 'all'
type SortBy = 'safety' | 'apy' | 'match'
type BalanceIssue = 'insufficient' | 'fee-reserve' | null

const QUICK = [
  { label: '25%', share: 0.25 },
  { label: '50%', share: 0.5 },
  { label: '75%', share: 0.75 },
  { label: 'Max', share: 1 },
] as const

const floorTo = (value: number, places: number) => Math.floor(value * 10 ** places) / 10 ** places

// Home: the website's /app on a phone (frontend/components/app/yield-panel.tsx and mobile-deposit.tsx). A toolbar, one
// deposit card (the amount, the token to pay with, the route it goes into, its Safety Score, an alert and one button),
// then every route for the token compared, Top rated first. With an amount typed, the card lists every route with its
// live quote and what it leaves over 1 month, 6 months or a year, and the list below steps aside. Split spreads the
// deposit evenly across the top rated routes in one approval. Match ranks the routes that fit three answers.
export default function HomeScreen() {
  const { c } = useTheme()
  const routes = useRoutes()
  const status = useStatus()
  const focused = useIsFocused()
  const { account } = useMobileWallet()
  const connect = useHermesConnect()
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const scrollY = useRef(0)
  const [near] = useState(createWatch)
  const amountRef = useRef<ComponentRef<typeof TextInput>>(null)
  // What the Safety Score tour lights: the route list, Top rated, and the picked route's Why
  const routesTarget = useRef<ComponentRef<typeof View>>(null)
  const viewTarget = useRef<ComponentRef<typeof View>>(null)
  const scoreTarget = useRef<ComponentRef<typeof View>>(null)
  const [tourTargets] = useState<Record<TourTarget, TargetRef>>(() => ({
    routes: routesTarget,
    view: viewTarget,
    score: scoreTarget,
  }))
  const [whyOpen, setWhyOpen] = useState(false)
  // The route whose bell asked how alerts should reach you
  const [alertsFor, setAlertsFor] = useState<Route | null>(null)
  const alerts = useAlertState()
  const [token, setToken] = useState<DepositToken>('SOL')
  const [view, setView] = useState<Shown>('top')
  const [sortBy, setSortBy] = useState<SortBy>('safety')
  const [expanded, setExpanded] = useState(false)
  const [pickedId, setPickedId] = useState<string | null>(null)
  // The picked route in detail, inside the card: opened from Details, kept open while the amount changes or another
  // route is picked, as on the website's phone card
  const [details, setDetails] = useState(false)
  const [input, setInput] = useState('')
  const [quick, setQuick] = useState<string | null>(null)
  const box = useAmountText(input, (next) => {
    setInput(next)
    setQuick(null)
  })
  const [tokenSheet, setTokenSheet] = useState(false)
  const [splitOn, setSplitOn] = useState(false)
  const [splitSize, setSplitSize] = useState<SplitSize>(3)
  // How long the money stays in: what the routes' figures and the best quote count over
  const [horizon, setHorizon] = useState<Horizon>('1y')
  // Match: the answers on risk, time and access, kept on the phone. Asked the first time Match is picked.
  const [matchPrefs, setMatchPrefs] = useState<MatchPrefs | null>(() => readMatch())
  const [matchOpen, setMatchOpen] = useState(false)
  // Pay with: the token paid with, when it isn't the route's own. The last share button pressed, and what it gave.
  const [paySymbol, setPaySymbol] = useState<DepositToken | null>(null)
  const [payQuick, setPayQuick] = useState<{ label: string; amount: number } | null>(null)

  const solBalance = useBalance(account?.address, 'SOL')
  const usdcBalance = useBalance(account?.address, 'USDC')
  const jupusdBalance = useBalance(account?.address, 'JupUSD')
  const balanceOf = (t: DepositToken) => (t === 'SOL' ? solBalance : t === 'USDC' ? usdcBalance : jupusdBalance)
  const balance = balanceOf(token)
  // What a deposit keeps back in SOL for this wallet: no rent for accounts it already holds
  const holdBacks = useHoldBacks(account?.address, solBalance.data)

  const forToken = routesFor(withHoldBacks(routes.data?.routes ?? [], holdBacks.data), token)
  const match = sortBy === 'match' ? matchPrefs : null
  const sorted = forToken
    .slice()
    .sort(
      match ? compareMatch(horizon) : sortBy === 'apy' ? (a, b) => b.apy - a.apy || compareRoutes(a, b) : compareRoutes,
    )
  const top = sorted.filter(isTopRated)
  const viewRoutes = match ? sorted.filter((route) => fitsMatch(route, match)) : view === 'all' ? sorted : top

  // A route asked for by id (a tapped alert, the home screen widget, a position in Portfolio, a link from before the
  // route page left the app): its token, All routes when it isn't top rated, picked, with Details open. Applied once.
  const asked = useLocalSearchParams<{ route?: string }>().route
  const askedRoute = asked ? routes.data?.routes.find((r) => r.id === asked) : undefined
  const [applied, setApplied] = useState<string | null>(null)
  if (!asked && applied !== null) setApplied(null)
  if (askedRoute && applied !== askedRoute.id && TOKENS.some((t) => t === askedRoute.token)) {
    setApplied(askedRoute.id)
    if (askedRoute.token !== token) {
      // An amount typed for one token means nothing for another, nor what it was paid with
      setInput('')
      setQuick(null)
      setPaySymbol(null)
      setPayQuick(null)
      setExpanded(false)
    }
    setToken(askedRoute.token as DepositToken)
    setView(isTopRated(askedRoute) ? 'top' : 'all')
    if (sortBy === 'match' && !(matchPrefs && fitsMatch(askedRoute, matchPrefs))) setSortBy('safety')
    setPickedId(askedRoute.id)
    setSplitOn(false)
    setDetails(true)
  }
  // Then the address forgets it, so the same route can be asked for again, and the card comes into view
  useEffect(() => {
    if (!applied) return
    scroll.current?.scrollTo({ y: 0, animated: false })
    router.setParams({ route: undefined })
  }, [applied])
  const value = Number(input)
  const valid = input !== '' && Number.isFinite(value) && value > 0

  // Live quotes for the amount on every route for the token that Hermes deposits into (under Match, the routes that
  // fit), so the best quote is known even when it isn't top rated. Paused while a review screen is open.
  const pool = match ? viewRoutes : sorted
  const quoteIds = pool
    .filter((route) => route.deposit)
    .map((route) => route.id)
    .sort()
  const live = useLiveQuotes(token, valid ? value : 0, quoteIds, !focused)
  const quoted = valid ? bestQuoteRoute(pool, value, live, horizon) : null
  // The best quote, said once for each amount and time, not again at every refresh
  useSpoken(
    quoted && live.status === 'ready' ? `${token}:${value}:${horizon}` : null,
    quoted ? `Best quote: ${quoted.name}.` : '',
  )
  const best = quoted ?? (match ? (viewRoutes[0] ?? null) : bestApyRoute(sorted))
  // The best route always shows, the way Titan always shows its best quote (owner's call, 15 Dec 2026): the token's
  // best APY, or its best quote once an amount is typed, joins Top rated in its sort place when it isn't top rated.
  // Match keeps to the answers.
  const inView =
    !match && best && !viewRoutes.includes(best)
      ? sorted.filter((route) => route === best || viewRoutes.includes(route))
      : viewRoutes
  const picked = inView.find((r) => r.id === pickedId) ?? inView[0] ?? null
  const bestLabel = 'Best quote'

  // In-app events (features/hermes/analytics.ts), as the website sends them: the page each time its tab comes into
  // view; the list each time its token or view settles; an amount once typing has settled; and the live quotes the
  // first time they arrive for that amount, never on the 15-second refresh.
  useAnalyticsPage('app')
  const listView = match ? 'match' : view === 'all' ? 'all' : 'top_rated'
  const listedKey = useRef('')
  useEffect(() => {
    const key = `${token}:${listView}`
    const timer = setTimeout(() => {
      if (listedKey.current === key) return
      listedKey.current = key
      track('opportunity_list_viewed', { token, view: listView, sort: sortBy })
    }, 600)
    return () => clearTimeout(timer)
  }, [token, listView, sortBy])
  const [settledAmount, setSettledAmount] = useState<string | null>(null)
  const enteredKey = useRef('')
  useEffect(() => {
    if (!valid) return
    const key = `${token}:${value}`
    const timer = setTimeout(() => {
      setSettledAmount(key)
      if (enteredKey.current === key) return
      enteredKey.current = key
      track('amount_entered', { token, amount: value })
    }, 1500)
    return () => clearTimeout(timer)
  }, [token, value, valid])
  const quotedKey = useRef('')
  const quotedId = quoted?.id
  useEffect(() => {
    const key = `${token}:${value}`
    if (settledAmount !== key || live.status !== 'ready' || quotedKey.current === key) return
    const count = Object.values(live.byRoute).filter((entry) => entry.quote).length
    if (count === 0) return
    quotedKey.current = key
    track('quote_received', { token, amount: value, best: quotedId, quoted: count })
  }, [settledAmount, live, token, value, quotedId])

  // The split: the two or three highest-scoring top rated routes, the amount cut evenly between them
  const candidates = splitCandidates(forToken)
  const splitting = splitOn && candidates.length >= 2
  const splitRoutes = candidates.slice(0, Math.min(splitSize, candidates.length))
  const parts = splitting && valid ? splitAmounts(input, splitRoutes.length, token) : []
  const splitLive = useLiveQuotes(
    token,
    parts.length > 0 ? Number(parts[0]) : 0,
    splitting ? splitRoutes.map((route) => route.id).sort() : [],
    !focused,
  )
  const cap = splitting ? splitCap(splitRoutes) : (picked?.depositCap ?? null)

  // SOL kept back for fees and the accounts a deposit opens: every part's, for a split
  const reserve = splitting ? splitReserve(splitRoutes) : (picked?.solReserve ?? 0)
  const spendable =
    balance.data === undefined ? 0 : Math.max(0, token === 'SOL' ? balance.data - reserve : balance.data)

  // Pay with another token than the route's own (Engine III): one route at a time, never during a split. The amount
  // stays in the route's token; what it costs in the other token is an estimate from Jupiter, checked by the API.
  const payTerms = !splitting ? (picked?.payWith ?? null) : null
  const payToken = payTerms && paySymbol && paySymbol !== token ? paySymbol : null
  const payEstimate = usePayEstimate(payToken, token, valid ? value : 0)
  const payReserve = payTerms?.solReserve ?? 0
  const payBalance = payToken ? balanceOf(payToken).data : undefined
  const paySpendable =
    payToken && payBalance !== undefined ? (payToken === 'SOL' ? Math.max(0, payBalance - payReserve) : payBalance) : 0

  // Only judge the amount once the wallet's balance for this token, or the one paid with, has loaded
  const balanceKnown = !!account && balanceOf(payToken ?? token).data !== undefined
  const payCost = payEstimate.status === 'ready' ? payEstimate.amount : null
  const balanceIssue: BalanceIssue =
    !balanceKnown || !valid
      ? null
      : payToken
        ? payCost === null
          ? null
          : payCost > (payBalance ?? 0)
            ? 'insufficient'
            : payCost > paySpendable
              ? 'fee-reserve'
              : null
        : value > (balance.data ?? 0)
          ? 'insufficient'
          : value > spendable + 1e-12
            ? 'fee-reserve'
            : null
  const overCap = valid && cap != null && value > cap

  // A USDC deposit, or one paid with USDC, pays its fees and any first-deposit rent in SOL: the wallet's SOL when short
  const neededSol = payToken ? payReserve : reserve
  const solShort =
    !!account &&
    (payToken ?? token) !== 'SOL' &&
    neededSol > 0 &&
    solBalance.data !== undefined &&
    solBalance.data < neededSol
      ? solBalance.data
      : null

  const maintenance = status.data?.maintenance.on ?? false
  const depositsOpen = (status.data?.deposits.open ?? true) && !maintenance
  const open = splitting
    ? depositsOpen
    : picked
      ? depositsOpen && !routePaused(picked) && picked.deposit !== null
      : false
  const ratesReady = !!routes.data && !routes.isLoading
  const showRoutes = valid && ratesReady && !splitting

  function setShare(label: string, share: number) {
    if (!balanceKnown) return
    if (!payToken) {
      setInput(String(floorTo(spendable * share, token === 'SOL' ? 4 : 2)))
      setQuick(label)
      return
    }
    // Paid with another token, a share of that token's balance in the route's token: what it buys on Jupiter
    void payQuickAmount(payToken, token, paySpendable, share).then((amount) => {
      if (amount === null) return
      setInput(String(amount))
      setQuick(label)
      setPayQuick({ label, amount })
    })
  }

  function isQuickActive(label: string, share: number) {
    if (!balanceKnown || !valid || quick !== label) return false
    if (payToken) return payQuick?.label === label && payQuick.amount === value
    return value === floorTo(spendable * share, token === 'SOL' ? 4 : 2)
  }

  // Picking one route means a single deposit, so it ends a split, and brings the card back into view
  function pick(id: string) {
    if (id !== picked?.id) track('opportunity_viewed', { route: id })
    setPickedId(id)
    setSplitOn(false)
    scroll.current?.scrollTo({ y: 0, animated: false })
  }

  function refresh() {
    void routes.refetch()
    void status.refetch()
  }

  function changeToken(next: DepositToken) {
    if (next !== token) track('asset_selected', { token: next })
    // An amount typed for one token means nothing for another, nor what it was paid with
    setToken(next)
    setPaySymbol(null)
    setPayQuick(null)
    setPickedId(null)
    setInput('')
    setQuick(null)
    setExpanded(false)
    setTokenSheet(false)
  }

  // Picking Match asks the questions the first time, then uses the saved answers and their time
  function changeSort(next: SortBy) {
    if (next === 'match') {
      if (!matchPrefs) {
        setMatchOpen(true)
        return
      }
      setHorizon(matchPrefs.horizon)
      setPickedId(null)
    }
    if (next !== sortBy) track('sort_changed', { sort: next })
    setSortBy(next)
  }

  // New answers show their best route: it becomes the pick, and a split ends
  function applyMatch(prefs: MatchPrefs) {
    track('risk_preference_selected', { risk: prefs.risk, horizon: prefs.horizon, liquidity: prefs.access })
    if (sortBy !== 'match') track('sort_changed', { sort: 'match' })
    saveMatch(prefs)
    setMatchPrefs(prefs)
    setHorizon(prefs.horizon)
    setSortBy('match')
    setPickedId(null)
    setExpanded(false)
    setSplitOn(false)
    setMatchOpen(false)
  }

  // While Match sorts, the time is one of the answers, so a new horizon is saved with them
  function changeHorizon(next: Horizon) {
    if (next !== horizon) track('filter_applied', { filter: 'horizon', value: next })
    setHorizon(next)
    if (match) {
      const prefs = { ...match, horizon: next }
      saveMatch(prefs)
      setMatchPrefs(prefs)
    }
  }

  function changeView(next: Shown) {
    if (next !== view) track('filter_applied', { filter: 'view', value: next === 'all' ? 'all' : 'top_rated' })
    setView(next)
  }

  function showAll() {
    changeView('all')
    setExpanded(false)
  }

  // A split, or one route: the strategy is an event of its own, as is the number of parts while it splits
  function toggleSplit() {
    const on = !splitOn
    if (on !== splitting)
      track(
        'strategy_selected',
        on ? { strategy: 'split', parts: Math.min(splitSize, candidates.length) } : { strategy: 'single' },
      )
    setSplitOn(on)
  }

  function changeSplitSize(size: SplitSize) {
    if (size !== splitSize && splitting)
      track('strategy_selected', { strategy: 'split', parts: Math.min(size, candidates.length) })
    setSplitSize(size)
  }

  // The picked route in detail, and its Why: each opening is an event, as on the website
  function toggleDetails() {
    if (!details && picked) track('protocol_detail_viewed', { route: picked.id, part: 'details' })
    setDetails((open) => !open)
  }

  function toggleWhy(open: boolean) {
    if (open && !whyOpen && picked) track('protocol_detail_viewed', { route: picked.id, part: 'why' })
    setWhyOpen(open)
  }

  const blocked = !open
    ? maintenance
      ? 'Under maintenance'
      : 'Deposits paused'
    : !valid || (splitting && parts.length === 0)
      ? 'Enter an amount'
      : balanceIssue === 'insufficient'
        ? 'Insufficient balance'
        : balanceIssue === 'fee-reserve'
          ? 'Keep some SOL for fees'
          : overCap
            ? splitting
              ? `Up to ${cap?.toLocaleString('en-US')} ${token} in all`
              : `Up to ${cap?.toLocaleString('en-US')} ${token} per deposit`
            : null
  const beta = splitting ? splitRoutes.some((r) => r.deposit === 'beta') : picked?.deposit === 'beta'

  function review() {
    if (splitting) {
      router.push({
        pathname: '/split',
        params: { token, ids: splitRoutes.map((r) => r.id).join(','), amounts: parts.join(',') },
      })
    } else if (picked && payToken) {
      router.push({ pathname: '/pay/[id]', params: { id: picked.id, amount: input, pay: payToken } })
    } else if (picked) {
      router.push({ pathname: '/deposit/[id]', params: { id: picked.id, amount: input } })
    }
  }

  const balanceShown = payToken ?? token
  const hidden = forToken.length - inView.length

  // Getting started: a wallet that already holds a position has made its first deposit, read once per wallet
  const onboarding = useOnboarding()
  const portfolio = usePortfolio(onboarding.done.includes('deposit') ? undefined : account?.address)
  const hasPositions = (portfolio.data?.positions.length ?? 0) > 0
  const alerting = alerts.reached && (alerts.watched.length > 0 || (alerts.following && alerts.held.length > 0))

  // A route's bell: on when alerts reach you already, or the sheet asks how first
  async function askAlerts(route: Route) {
    if ((await followRoute(route.id)) === 'ask') setAlertsFor(route)
  }

  // Getting started's deposit step: the amount box, in view and ready to type
  function focusAmount() {
    scroll.current?.scrollTo({ y: 0, animated: false })
    amountRef.current?.focus()
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <AppHeader />
      <ScrollView
        ref={scroll}
        onScroll={(event) => {
          scrollY.current = event.nativeEvent.contentOffset.y
          near.check()
        }}
        onContentSizeChange={near.check}
        scrollEventThrottle={32}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: 4, paddingBottom: 40, paddingHorizontal: 16, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={routes.isRefetching}
            onRefresh={refresh}
            tintColor={c.muted}
            colors={[c.teal]}
            progressBackgroundColor={c.card}
          />
        }
      >
        {status.data ? <StatusLine status={status.data} /> : null}

        {/* The toolbar over the card, as on the site: the network, Split, and the rates' refresh */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <NetworkPill />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {candidates.length >= 2 ? <SplitChip on={splitOn} onPress={toggleSplit} /> : null}
            <IconButton icon="refresh" label="Refresh rates" size={32} onPress={refresh} />
          </View>
        </View>

        <Panel style={{ padding: 12, gap: 10 }}>
          {/* What you deposit: a pill field around the token pill */}
          <View style={{ backgroundColor: c.background, borderRadius: 35, paddingTop: 14, paddingBottom: 12 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 24,
              }}
            >
              <LabelCaps>You deposit</LabelCaps>
              {balanceKnown ? (
                <Pressable hitSlop={8} onPress={() => setShare('Max', 1)} accessibilityRole="button">
                  <Txt muted style={[type.small, tabular]}>
                    {'Balance: '}
                    <Txt style={[type.small, tabular, { fontFamily: fonts.medium }]}>
                      {amountText(balanceOf(balanceShown).data!, balanceShown === 'SOL' ? 4 : 2)}
                    </Txt>
                    {payToken ? ` ${payToken}` : ''}
                  </Txt>
                </Pressable>
              ) : (
                <Txt muted style={type.small}>
                  {account ? 'Balance: loading' : 'Balance: —'}
                </Txt>
              )}
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                marginTop: 6,
                paddingLeft: 24,
                paddingRight: 12,
              }}
            >
              <TextInput
                ref={amountRef}
                {...box}
                placeholder="0"
                placeholderTextColor={c.placeholder}
                keyboardType="decimal-pad"
                accessibilityLabel={`Amount in ${token}`}
                maxFontSizeMultiplier={1.2}
                style={[
                  {
                    flex: 1,
                    minWidth: 0,
                    color: balanceIssue || overCap ? c.destructive : c.foreground,
                    fontFamily: fonts.semibold,
                    fontSize: 34,
                    lineHeight: 40,
                    paddingVertical: 0,
                  },
                  tabular,
                  Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
                ]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${token}. Change token`}
                onPress={() => setTokenSheet(true)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  height: 44,
                  borderRadius: 22,
                  paddingLeft: 8,
                  paddingRight: 16,
                  backgroundColor: pressed ? c.secondary : c.card,
                })}
              >
                <TokenMark token={token} size={28} />
                <Txt style={{ fontFamily: fonts.semibold }}>{token}</Txt>
                <Ionicons name="chevron-down" size={16} color={c.muted} />
              </Pressable>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 6 }}>
            {QUICK.map((q) => {
              const on = isQuickActive(q.label, q.share)
              return (
                <Pressable
                  key={q.label}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !balanceKnown }}
                  disabled={!balanceKnown}
                  onPress={() => setShare(q.label, q.share)}
                  style={{
                    flex: 1,
                    height: 36,
                    borderRadius: 18,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: on ? c.hairline : c.secondary,
                  }}
                >
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={[
                      type.small,
                      tabular,
                      {
                        fontFamily: fonts.medium,
                        color: !balanceKnown ? c.placeholder : on ? c.foreground : c.muted,
                      },
                    ]}
                  >
                    {q.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          {payTerms && picked && !splitting ? (
            <PayWithPicker
              route={picked}
              token={token}
              options={[token, ...TOKENS.filter((t) => t !== token)]}
              pay={payToken}
              onPay={(next) => {
                const nextPay = next && next !== token ? next : null
                if (nextPay !== payToken)
                  track('strategy_selected', nextPay ? { strategy: 'pay_with', pay: nextPay } : { strategy: 'single' })
                setPaySymbol(next)
                setPayQuick(null)
                setQuick(null)
              }}
              estimate={payEstimate}
              steps={payTerms.steps}
            />
          ) : null}

          {/* Why the wallet can't pay, in the token paid with, then the cap and any SOL short for fees */}
          {balanceIssue ? (
            <Txt style={{ ...type.small, color: c.destructive, paddingHorizontal: 4 }}>
              {payToken
                ? balanceIssue === 'insufficient'
                  ? `Not enough ${payToken}. You have ${amountText(payBalance ?? 0, payToken === 'SOL' ? 4 : 2)} ${payToken}.`
                  : `Keep ${payReserve} SOL for fees and the accounts this deposit opens. You can pay up to ${amountText(paySpendable, 4)} SOL.`
                : balanceIssue === 'insufficient'
                  ? `Insufficient ${token} balance. You have ${amountText(balance.data ?? 0, token === 'SOL' ? 4 : 2)} ${token}.`
                  : splitting
                    ? `Keep ${reserve} SOL for the fees and accounts of ${splitRoutes.length} deposits. You can split up to ${amountText(spendable, 4)} SOL.`
                    : `Keep ${reserve} SOL for fees and accounts. You can deposit up to ${amountText(spendable, 4)} SOL.`}
            </Txt>
          ) : null}
          {!payToken && !splitting && token === 'SOL' && quick === 'Max' && reserve > 0 && !balanceIssue ? (
            <Txt muted style={{ ...type.small, paddingHorizontal: 4 }}>
              {`Max keeps ${reserve} SOL for fees and accounts.`}
            </Txt>
          ) : null}
          {solShort !== null ? (
            <Txt style={{ ...type.small, color: c.warning, paddingHorizontal: 4 }}>
              {payToken
                ? `Paying with ${payToken} needs about ${payReserve} SOL for fees and accounts. You have ${amountText(solShort, 4)} SOL.`
                : splitting
                  ? `${splitRoutes.length} first deposits need about ${reserve} SOL for fees and account rent. You have ${amountText(solShort, 4)} SOL.`
                  : `This deposit needs about ${reserve} SOL for fees and accounts. You have ${amountText(solShort, 4)} SOL.`}
            </Txt>
          ) : null}
          {overCap && cap != null ? (
            <Txt style={{ ...type.small, color: c.destructive, paddingHorizontal: 4 }}>
              {splitting
                ? `While in beta, a split is limited to ${cap.toLocaleString('en-US')} ${token} in all, like a single deposit.`
                : `While in beta, ${picked?.name} deposits are limited to ${cap.toLocaleString('en-US')} ${token} each.`}
            </Txt>
          ) : null}

          {routes.isLoading ? <Loading label="Checking live rates" /> : null}
          {routes.isError && !routes.data ? (
            <View style={{ backgroundColor: c.accent, borderRadius: radius.field, padding: 14, gap: 10 }}>
              <Txt muted>Rates unavailable right now.</Txt>
              <Button kind="soft" size={36} onPress={() => void routes.refetch()}>
                Try again
              </Button>
            </View>
          ) : null}
          {ratesReady && splitting ? (
            <SplitCard
              routes={splitRoutes}
              amounts={parts}
              token={token}
              size={splitSize}
              maxSize={Math.min(3, candidates.length)}
              onSize={changeSplitSize}
              live={splitLive}
              horizon={horizon}
              onHorizon={changeHorizon}
            />
          ) : showRoutes ? (
            // With an amount: every route in the view with its live quote and what it leaves over the horizon
            <View style={{ backgroundColor: c.background, borderRadius: radius.field, overflow: 'hidden' }}>
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  backgroundColor: c.accent,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <LabelCaps style={{ color: c.foreground }}>
                    {`${inView.length} ${inView.length === 1 ? 'route' : 'routes'}`}
                  </LabelCaps>
                  <LiveBadge live={live} />
                </View>
                <SortToggle value={sortBy} onChange={changeSort} fill={c.card} />
                {match ? (
                  <MatchChip prefs={match} onChange={() => setMatchOpen(true)} fill={c.card} />
                ) : (
                  <View ref={viewTarget} collapsable={false}>
                    <ViewToggle value={view} onChange={changeView} fill={c.card} />
                  </View>
                )}
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                }}
              >
                <Txt muted style={type.small}>
                  {match ? 'Ranked after costs, over' : 'After costs, over'}
                </Txt>
                <HorizonToggle value={horizon} onChange={changeHorizon} fill={c.card} />
              </View>
              {inView.length === 0 ? (
                <EmptyView
                  token={token}
                  match={!!match}
                  total={forToken.length}
                  onChangeMatch={() => setMatchOpen(true)}
                  onShowAll={showAll}
                />
              ) : (
                <View ref={routesTarget} collapsable={false} style={{ paddingHorizontal: 4, paddingBottom: 4 }}>
                  <RouteRows
                    token={token}
                    routes={inView}
                    listed={listedRoutes(inView, expanded, picked?.id ?? null, best?.id)}
                    best={best}
                    bestLabel={bestLabel}
                    live={live}
                    pickedId={picked?.id ?? null}
                    onPick={pick}
                    amount={value}
                    horizon={horizon}
                    expanded={expanded}
                    onExpanded={setExpanded}
                    hidden={hidden}
                    topView={view === 'top'}
                    match={match}
                    onChangeMatch={() => setMatchOpen(true)}
                    onShowAll={showAll}
                  />
                </View>
              )}
            </View>
          ) : ratesReady ? (
            <IntoTile
              route={picked}
              best={!!picked && picked.id === best?.id && (inView.length > 1 || (!match && forToken.length > 1))}
              bestLabel={'Best quote'}
              count={inView.length}
              token={token}
              totalForToken={forToken.length}
              match={!!match}
              onShowAll={showAll}
              onChangeMatch={() => setMatchOpen(true)}
              details={details}
              onDetails={toggleDetails}
            />
          ) : null}

          {/* With an amount the list takes the Into tile's place, so the picked route's Details sits under it */}
          {picked && showRoutes ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: details }}
              accessibilityLabel={`${details ? 'Hide' : 'Show'} ${picked.name} in detail`}
              onPress={toggleDetails}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: radius.field,
                backgroundColor: pressed ? c.secondary : c.accent,
              })}
            >
              <Logo routeId={picked.id} size={32} />
              <Txt style={{ flex: 1, fontFamily: fonts.semibold }} numberOfLines={1}>
                {picked.name}
              </Txt>
              <DetailsPill open={details} />
            </Pressable>
          ) : null}

          {picked && !splitting && details ? (
            <NearContext.Provider value={near}>
              <RouteDetails route={picked} sameToken={forToken} />
            </NearContext.Provider>
          ) : null}

          {picked && !splitting ? (
            <View ref={scoreTarget} collapsable={false}>
              <SafetyRow
                route={picked}
                open={whyOpen}
                onToggle={(open) => {
                  toggleWhy(open)
                  if (open) markStep('safety')
                }}
              />
            </View>
          ) : null}
          {picked?.deposit && !splitting ? (
            <AlertPill route={picked} watching={alerts.watched.includes(picked.id)} onPress={askAlerts} />
          ) : null}
          {picked && !splitting && liveWarning(picked) ? <Notice>{liveWarning(picked)}</Notice> : null}

          <View style={{ gap: 8, paddingTop: 2 }}>
            {!account ? (
              <Button size={52} onPress={() => void connect().catch(() => {})}>
                Connect wallet to deposit
              </Button>
            ) : !splitting && !picked ? (
              <Button size={52} disabled onPress={() => {}}>
                {routes.isLoading ? 'Checking live rates' : routes.isError ? 'Rates unavailable' : 'Pick a route'}
              </Button>
            ) : (
              <Button size={52} disabled={!!blocked} onPress={review}>
                {blocked ?? `Review ${splitting ? 'split' : 'deposit'}${beta ? ' · beta' : ''}`}
              </Button>
            )}
          </View>
        </Panel>

        {/* On a phone the card lists every route once an amount is typed, so this list steps aside */}
        {routes.data && !showRoutes ? (
          <Panel style={{ padding: 12, gap: 12 }}>
            <View style={{ paddingHorizontal: 8, paddingTop: 6 }}>
              <Serif size="title">Compare routes</Serif>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8 }}>
              <LabelCaps>Sort</LabelCaps>
              <SortToggle value={sortBy} onChange={changeSort} />
            </View>
            <View style={{ paddingHorizontal: 8 }}>
              {match ? (
                <MatchChip prefs={match} onChange={() => setMatchOpen(true)} />
              ) : (
                <View ref={viewTarget} collapsable={false} style={{ alignSelf: 'flex-start' }}>
                  <ViewToggle
                    value={view}
                    onChange={(next) => {
                      changeView(next)
                      setExpanded(false)
                    }}
                  />
                </View>
              )}
            </View>
            {match ? (
              <View style={{ paddingHorizontal: 8 }}>
                <MatchNote horizon={horizon} />
              </View>
            ) : null}

            {inView.length === 0 ? (
              <EmptyView
                token={token}
                match={!!match}
                total={forToken.length}
                onChangeMatch={() => setMatchOpen(true)}
                onShowAll={showAll}
              />
            ) : (
              <View ref={routesTarget} collapsable={false}>
                <RouteRows
                  token={token}
                  routes={inView}
                  listed={listedRoutes(inView, expanded, splitting ? null : (picked?.id ?? null), best?.id)}
                  best={best}
                  bestLabel={bestLabel}
                  live={null}
                  pickedId={splitting ? null : (picked?.id ?? null)}
                  onPick={pick}
                  amount={0}
                  horizon={horizon}
                  expanded={expanded}
                  onExpanded={setExpanded}
                  hidden={hidden}
                  topView={view === 'top'}
                  match={match}
                  onChangeMatch={() => setMatchOpen(true)}
                  onShowAll={showAll}
                />
              </View>
            )}
          </Panel>
        ) : null}

        <Txt muted style={{ ...type.micro, paddingHorizontal: 4 }}>
          APY is today’s rate from the chain or the protocol, never a promise. Top rated: a Safety Score of 80 or more.
        </Txt>
      </ScrollView>

      <Sheet open={tokenSheet} onClose={() => setTokenSheet(false)} title="Choose a token">
        <View style={{ gap: 4 }}>
          {TOKENS.map((t) => (
            <TokenRow key={t} token={t} on={t === token} owner={account?.address} onPress={() => changeToken(t)} />
          ))}
        </View>
      </Sheet>

      <AlertChannels open={alertsFor !== null} route={alertsFor} onClose={() => setAlertsFor(null)} />

      <Onboarding
        ready={!routes.isLoading}
        idle={focused && !tokenSheet && !matchOpen && alertsFor === null}
        route={splitting ? null : picked}
        connected={!!account}
        hasPositions={hasPositions}
        alerting={alerting}
        following={!!picked && alerts.watched.includes(picked.id)}
        targets={tourTargets}
        scrollBy={(dy) => scroll.current?.scrollTo({ y: Math.max(0, scrollY.current + dy), animated: false })}
        openScore={toggleWhy}
        onConnect={() => void connect().catch(() => {})}
        onDeposit={focusAmount}
        onAlerts={(route) => void askAlerts(route)}
      />

      <MatchSheet
        open={matchOpen}
        onClose={() => setMatchOpen(false)}
        initial={matchPrefs ?? { risk: 'low', horizon, access: 'any-day' }}
        routes={forToken}
        token={token}
        onSave={applyMatch}
      />
    </View>
  )
}

// Safety, APY or Match: how the routes are ordered
function SortToggle({ value, onChange, fill }: { value: SortBy; onChange: (sort: SortBy) => void; fill?: string }) {
  return (
    <Segmented
      label="Sort by"
      fit
      size={32}
      fill={fill}
      options={[
        { value: 'safety', label: 'Safety' },
        { value: 'apy', label: 'APY' },
        { value: 'match', label: 'Match' },
      ]}
      value={value}
      onChange={onChange}
    />
  )
}

// Top rated first, All routes one tap away
function ViewToggle({ value, onChange, fill }: { value: Shown; onChange: (view: Shown) => void; fill?: string }) {
  return (
    <Segmented
      label="Routes shown"
      fit
      size={32}
      fill={fill}
      options={[
        { value: 'top', label: 'Top rated' },
        { value: 'all', label: 'All routes' },
      ]}
      value={value}
      onChange={onChange}
    />
  )
}

// No route in the view: say why and offer the way out
function EmptyView({
  token,
  match,
  total,
  onChangeMatch,
  onShowAll,
}: {
  token: string
  match: boolean
  total: number
  onChangeMatch: () => void
  onShowAll: () => void
}) {
  const { c } = useTheme()
  return (
    <Txt muted style={{ textAlign: 'center', paddingVertical: 20, paddingHorizontal: 12 }}>
      {total === 0
        ? `No ${token} routes in Hermes right now.`
        : match
          ? `No ${token} route fits your answers right now. `
          : `No ${token} route is top rated right now. `}
      {total > 0 ? (
        <Text
          accessibilityRole="link"
          style={{ fontFamily: fonts.medium, color: c.ink, textDecorationLine: 'underline' }}
          onPress={match ? onChangeMatch : onShowAll}
        >
          {match ? 'Change answers' : total === 1 ? `Show the ${token} route` : `Show all ${total} ${token} routes`}
        </Text>
      ) : null}
    </Txt>
  )
}

// Details: a word and a chevron that turns when the route's details open under it
function DetailsPill({ open }: { open: boolean }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        height: 28,
        borderRadius: 14,
        paddingLeft: 12,
        paddingRight: 10,
        backgroundColor: c.card,
      }}
    >
      <Txt style={{ ...type.small, fontFamily: fonts.medium }}>Details</Txt>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={c.foreground} />
    </View>
  )
}

// Split: a small chip like a swap app's mode switch, its switch's track in the round end with the same gap all round
function SplitChip({ on, onPress }: { on: boolean; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel="Split across several routes"
      accessibilityHint="Spreads the deposit evenly across the best-scoring routes, in one approval"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 32,
        borderRadius: 16,
        paddingLeft: 14,
        paddingRight: 7,
        backgroundColor: on || pressed ? c.hairline : c.secondary,
      })}
    >
      <Ionicons name="git-branch-outline" size={14} color={on ? c.foreground : c.muted} />
      <Text
        maxFontSizeMultiplier={1.2}
        style={{ ...type.small, fontFamily: fonts.medium, color: on ? c.foreground : c.muted }}
      >
        Split
      </Text>
      <View
        style={{
          width: 30,
          height: 18,
          borderRadius: 9,
          marginLeft: 2,
          justifyContent: 'center',
          backgroundColor: on ? c.teal : c.background,
        }}
      >
        <View
          style={{
            width: 12,
            height: 12,
            borderRadius: 6,
            marginLeft: on ? 15 : 3,
            backgroundColor: on ? c.tealInk : c.frame,
          }}
        />
      </View>
    </Pressable>
  )
}

// Into: the picked route on the accent fill, with Details to open it in full inside the card
function IntoTile({
  route,
  best,
  bestLabel,
  count,
  token,
  totalForToken,
  match,
  onShowAll,
  onChangeMatch,
  details,
  onDetails,
}: {
  route: Route | null
  best: boolean
  bestLabel: string
  count: number
  token: DepositToken
  totalForToken: number
  match: boolean
  onShowAll: () => void
  onChangeMatch: () => void
  details: boolean
  onDetails: () => void
}) {
  const { c } = useTheme()
  const [explain, setExplain] = useState(false)
  const words = route ? explainRoute(route) : null
  return (
    <View
      style={{
        backgroundColor: c.accent,
        borderRadius: radius.field,
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
        <LabelCaps>Into</LabelCaps>
        {route ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: details }}
            accessibilityLabel={`${details ? 'Hide' : 'Show'} ${route.name} in detail`}
            onPress={onDetails}
            hitSlop={6}
            style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
          >
            <DetailsPill open={details} />
          </Pressable>
        ) : null}
      </View>
      {route ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Logo routeId={route.id} size={40} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 }}>
                <Txt style={{ ...type.lead, fontFamily: fonts.semibold }} numberOfLines={1}>
                  {route.name}
                </Txt>
                {best ? <Tag tone="best">{bestLabel}</Tag> : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: explain }}
                accessibilityLabel={`${typeLabel(route)}. What is it?`}
                hitSlop={6}
                onPress={() => setExplain((v) => !v)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}
              >
                <Txt
                  muted
                  style={{
                    ...type.small,
                    textDecorationLine: 'underline',
                    textDecorationStyle: 'dotted',
                    textDecorationColor: c.muted,
                  }}
                >
                  {typeLabel(route)}
                </Txt>
                <Ionicons name="information-circle-outline" size={14} color={c.muted} />
              </Pressable>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Txt style={[{ ...type.title, fontFamily: fonts.semibold, color: best ? c.ink : c.foreground }, tabular]}>
                {pctText(route.apy)}
              </Txt>
              <Txt muted style={type.micro}>
                APY
              </Txt>
            </View>
          </View>
          {explain && words ? (
            <View style={{ gap: 6, paddingTop: 2 }}>
              <Txt style={type.small}>{words.what}</Txt>
              <Txt muted style={type.small}>{`Yield from: ${words.yieldFrom}`}</Txt>
              <Txt muted style={type.small}>{`Getting out: ${words.out}`}</Txt>
            </View>
          ) : null}
          {count > 1 ? (
            <Txt muted style={{ ...type.small, paddingTop: 4 }}>
              {`Type an amount to compare all ${count} routes.`}
            </Txt>
          ) : null}
        </>
      ) : (
        <Txt muted>
          {match ? `No ${token} route fits your answers right now. ` : `No ${token} route is top rated right now. `}
          <Text
            accessibilityRole="link"
            style={{ color: c.ink, textDecorationLine: 'underline' }}
            onPress={match ? onChangeMatch : onShowAll}
          >
            {match ? 'Change answers' : `Show all ${totalForToken} routes`}
          </Text>
        </Txt>
      )}
    </View>
  )
}

// The Safety Score in one line, its parts under Why
function SafetyRow({ route, open, onToggle }: { route: Route; open: boolean; onToggle: (open: boolean) => void }) {
  const { c } = useTheme()
  const safety = route.safety
  if (!safety) {
    return (
      <Txt muted style={{ ...type.small, paddingHorizontal: 14 }}>
        Not scored right now: some of the data behind the Safety Score is unavailable. The risk level comes from TVL.
      </Txt>
    )
  }
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Safety Score ${safety.score} of 100. Why`}
        onPress={() => onToggle(!open)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 14,
          paddingVertical: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <LabelCaps>Safety Score</LabelCaps>
          <Txt style={[{ ...type.lead, fontFamily: fonts.semibold, color: scoreColor(c, safety.score) }, tabular]}>
            {String(safety.score)}
          </Txt>
          <Txt muted style={type.small}>
            / 100
          </Txt>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Txt muted style={type.small}>
            Why
          </Txt>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={c.muted} />
        </View>
      </Pressable>
      {open ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 12, paddingTop: 2, gap: 12 }}>
          {safety.parts.map((part) => (
            <View key={part.key} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                <Txt style={{ ...type.small, fontFamily: fonts.medium }}>{part.label}</Txt>
                <Txt muted style={[type.small, tabular]}>{`${part.points}/${part.max}`}</Txt>
              </View>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: c.hairline, overflow: 'hidden' }}>
                <View
                  style={{
                    height: 4,
                    borderRadius: 2,
                    width: `${(part.points / part.max) * 100}%`,
                    backgroundColor: c.foreground,
                    opacity: 0.6,
                  }}
                />
              </View>
              <Txt muted style={type.micro}>{`${part.detail} Source: ${part.source}.`}</Txt>
            </View>
          ))}
          {safety.deductions?.map((d) => (
            <View key={d.key} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                <Txt style={{ ...type.small, fontFamily: fonts.medium }}>{d.label}</Txt>
                <Txt style={[type.small, tabular, { color: d.points < 0 ? c.destructive : c.muted }]}>
                  {d.points < 0 ? `−${Math.abs(d.points)}` : '0'}
                </Txt>
              </View>
              <Txt muted style={type.micro}>{`${d.detail} Source: ${d.source}.`}</Txt>
            </View>
          ))}
          <Txt muted style={type.micro}>
            The Safety Score reads live data. It doesn’t cover a contract bug or a sudden depeg.
          </Txt>
        </View>
      ) : null}
    </View>
  )
}

// "Alert me about Jito": the route's bell. The first one asks how alerts should reach you (this phone, email or
// Telegram), as on the website; after that a tap follows or stops the route.
function AlertPill({
  route,
  watching,
  onPress,
}: {
  route: Route
  watching: boolean
  onPress: (route: Route) => Promise<void>
}) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: watching }}
      onPress={() => (watching ? unwatch(route.id) : void onPress(route))}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        height: 48,
        borderRadius: 24,
        paddingHorizontal: 20,
        backgroundColor: pressed ? c.hairline : c.secondary,
      })}
    >
      <Ionicons
        name={watching ? 'notifications' : 'notifications-outline'}
        size={18}
        color={watching ? c.foreground : c.muted}
      />
      <Txt style={{ flex: 1, color: watching ? c.foreground : c.muted }} numberOfLines={1}>
        {watching ? `Alerts on for ${route.name}` : `Alert me about ${route.name}`}
        {watching ? <Txt muted>{' · Tap to stop'}</Txt> : null}
      </Txt>
    </Pressable>
  )
}

function TokenRow({
  token,
  on,
  owner,
  onPress,
}: {
  token: DepositToken
  on: boolean
  owner: string | undefined
  onPress: () => void
}) {
  const { c } = useTheme()
  const balance = useBalance(owner, token)
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: radius.row,
        backgroundColor: on ? c.accent : pressed ? c.plate : 'transparent',
      })}
    >
      <TokenMark token={token} size={36} />
      <View style={{ flex: 1 }}>
        <Txt style={{ fontFamily: fonts.semibold }}>{token}</Txt>
        <Txt muted style={type.small}>
          {TOKEN_NAMES[token]}
        </Txt>
      </View>
      {owner ? (
        <Txt style={[type.body, tabular, { fontFamily: fonts.medium }]}>
          {balance.data === undefined ? '…' : amountText(balance.data, token === 'SOL' ? 4 : 2)}
        </Txt>
      ) : null}
      {on ? <Ionicons name="checkmark" size={18} color={c.ink} /> : null}
    </Pressable>
  )
}
