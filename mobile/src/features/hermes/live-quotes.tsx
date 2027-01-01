import { useEffect, useRef, useState } from 'react'
import { AppState, Text, View } from 'react-native'

import { post, type DepositQuote, type Route } from './api'
import { fonts, type, useTheme } from './theme'
import { Segmented } from './ui'

// Live quotes, as on the website (frontend/components/app/live-quotes.tsx): type an amount and every route quotes it at
// once, the way a swap aggregator compares venues. Hermes quotes the direct deposits (Jito's stake pool, Marinade,
// Kamino Lend, Jupiter Lend) and hands back the Jupiter swaps, which the phone quotes itself: Jupiter limits requests per
// IP, and the API's IP is shared. Each route keeps whichever path gives more of the token, the way the deposit does.
// Quotes refresh every 15 seconds while the app is open. A swap counts at its quote less what Hermes's own swaps of that
// pair and size fell short on average, once there are enough. The best one is the route that leaves the most over the
// chosen horizon at today's APY, once the entry cost and the exit cost are taken off.

const REFRESH_MS = 15_000
const DEBOUNCE_MS = 400
const JUPITER_QUOTE = 'https://lite-api.jup.ag/swap/v1/quote'
const SWAP_GAP_MS = 150
const MAX_RESET_WAIT_MS = 3000
// Same rules as the deposit: no swap over 1% price impact, and a direct deposit unless a swap gives 0.01% more
const MAX_PRICE_IMPACT_PCT = 1
const DIRECT_TIE_SHARE = 0.0001
const RETRY_LATER = 'No quote right now. It will retry.'

// A Jupiter swap the phone quotes itself
interface SwapToQuote {
  inputMint: string
  inputDecimals: number
  outputMint: string
  outputSymbol: string
  outputDecimals: number
  rawAmount: string
  shortfallBps?: number | null
}

// What the API answers for one route: the direct deposit's quote, and a swap to quote on the phone
interface ServerRouteQuote {
  routeId: string
  quote: DepositQuote | null
  swap: SwapToQuote | null
  tokenValue: number | null // liquid staking: SOL per token in the pool
  value: string | null
  entryCost: number | null
  error: string | null
}

export interface RouteQuote {
  routeId: string
  quote: DepositQuote | null
  value: string | null
  entryCost: number | null // share of the amount lost on entry. Negative: worth more than went in
  error: string | null // why this route can't quote right now
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function jupiterQuote(
  routeId: string,
  swap: SwapToQuote,
  inputSymbol: string,
  signal: AbortSignal,
): Promise<DepositQuote> {
  const params = new URLSearchParams({
    inputMint: swap.inputMint,
    outputMint: swap.outputMint,
    amount: swap.rawAmount,
    slippageBps: '50',
  })
  let res = await fetch(`${JUPITER_QUOTE}?${params}`, { signal })
  // Over the limit: wait for Jupiter's reset (at most 3 seconds) and try once more
  if (res.status === 429) {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000
    await wait(Number.isFinite(reset) && reset > Date.now() ? Math.min(MAX_RESET_WAIT_MS, reset - Date.now()) : 1500)
    res = await fetch(`${JUPITER_QUOTE}?${params}`, { signal })
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.outAmount) throw new Error(RETRY_LATER)
  const ui = (raw: string, decimals: number) => String(Number(raw) / 10 ** decimals)
  return {
    network: 'mainnet-beta',
    routeId,
    method: 'jupiter-swap',
    inputToken: { symbol: inputSymbol, mint: swap.inputMint, decimals: swap.inputDecimals },
    outputToken: { symbol: swap.outputSymbol, mint: swap.outputMint, decimals: swap.outputDecimals },
    inAmount: ui(json.inAmount, swap.inputDecimals),
    outAmount: ui(json.outAmount, swap.outputDecimals),
    minOutAmount: ui(json.otherAmountThreshold, swap.outputDecimals),
    priceImpactPct: Number(json.priceImpactPct) * 100,
    slippageBps: json.slippageBps ?? 50,
    routeLabels: (json.routePlan || [])
      .map((step: { swapInfo?: { label?: string } }) => step.swapInfo?.label)
      .filter(Boolean),
    compared: [],
    position: null,
  }
}

// The route's quote: the API's direct deposit, the phone's Jupiter swap, or the better of the two
async function settle(server: ServerRouteQuote, inputSymbol: string, signal: AbortSignal): Promise<RouteQuote> {
  const base = { routeId: server.routeId, quote: null, value: null, entryCost: null }
  if (server.error) return { ...base, error: server.error }

  let swap: DepositQuote | null = null
  let swapError: string | null = null
  // Lending has a direct deposit at its share rate. A swap to the receipt token only routes through it.
  if (server.swap && !(server.quote && !server.tokenValue)) {
    try {
      swap = await jupiterQuote(server.routeId, server.swap, inputSymbol, signal)
      if (swap.priceImpactPct > MAX_PRICE_IMPACT_PCT) {
        swapError = `Price impact is ${swap.priceImpactPct.toFixed(2)}% for ${swap.outputToken.symbol}. Try a smaller amount or another route.`
        swap = null
      }
    } catch (error) {
      if (signal.aborted) throw error
      swapError = RETRY_LATER
    }
  }

  // A swap counts at what it is expected to land: its quote less what Hermes's own swaps of this pair and size fell
  // short on average, once there are enough (Engine IV). A direct deposit lands what it quotes.
  const shortfall = server.swap?.shortfallBps ?? null
  if (swap && shortfall !== null)
    swap = { ...swap, outAmount: String(Number(swap.outAmount) * (1 - shortfall / 10_000)) }

  const direct = server.quote
  let chosen = direct ?? swap
  if (direct && swap) {
    const lead = (Number(swap.outAmount) - Number(direct.outAmount)) / Number(swap.outAmount)
    chosen = lead >= DIRECT_TIE_SHARE ? swap : direct
  }
  if (!chosen) return { ...base, error: swapError ?? RETRY_LATER }

  // Worth right after: tokens times their pool value, or for lending the amount (scaled when a swap gives more)
  const amountIn = Number(chosen.inAmount)
  let value: number | null = null
  if (server.tokenValue) value = Number(chosen.outAmount) * server.tokenValue
  else if (chosen === direct) value = Number(server.value ?? chosen.inAmount)
  else if (direct) value = (amountIn * Number(chosen.outAmount)) / Number(direct.outAmount)
  return {
    routeId: server.routeId,
    quote: chosen,
    value: value === null ? null : String(value),
    entryCost: value === null ? null : 1 - value / amountIn,
    error: null,
  }
}

export interface LiveQuotes {
  byRoute: Record<string, RouteQuote>
  status: 'idle' | 'loading' | 'ready'
  nextAt: number | null // when the next refresh runs
}

const IDLE: LiveQuotes = { byRoute: {}, status: 'idle', nextAt: null }

// Quotes for `amount` on every route in `routeIds`, refreshed every 15 seconds. Paused while `paused` is set (a review
// screen is open) or the app is in the background.
export function useLiveQuotes(token: string, amount: number, routeIds: string[], paused: boolean): LiveQuotes {
  // The quotes are kept with the amount and token they're for: a new amount or token makes the old ones wrong, while a
  // new set of routes keeps the ones it has
  const [state, setState] = useState<LiveQuotes & { key: string }>({ ...IDLE, key: '' })
  const pausedRef = useRef(paused)
  useEffect(() => {
    pausedRef.current = paused
  }, [paused])

  const amountKey = `${token}:${amount}`
  const idsKey = routeIds.join(',')
  const active = amount > 0 && !!idsKey

  useEffect(() => {
    if (!active) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const controller = new AbortController()
    const run = async () => {
      if (cancelled) return
      if (pausedRef.current || AppState.currentState !== 'active') {
        timer = setTimeout(run, 2000)
        return
      }
      setState((prev) =>
        prev.key === amountKey
          ? { ...prev, status: 'loading' }
          : { key: amountKey, byRoute: {}, status: 'loading', nextAt: null },
      )
      try {
        const server = await post<ServerRouteQuote[]>('/api/deposit/quotes', {
          token,
          amount: String(amount),
          routeIds: idsKey.split(','),
        })
        if (cancelled) return
        // Rows fill in as each quote lands. A refused refresh keeps the last good quote for this amount.
        const apply = (quote: RouteQuote) =>
          setState((prev) => {
            const old = prev.byRoute[quote.routeId]
            const keep = quote.error === RETRY_LATER && old?.quote
            return { ...prev, byRoute: { ...prev.byRoute, [quote.routeId]: keep ? old : quote } }
          })
        // Swaps one at a time, a little apart: Jupiter allows about 5 quotes per IP every few seconds
        for (const next of Array.isArray(server) ? server : []) {
          const quote = await settle(next, token, controller.signal)
          if (cancelled) return
          apply(quote)
          if (next.swap) await wait(SWAP_GAP_MS)
        }
        if (cancelled) return
        setState((prev) => ({ ...prev, status: 'ready', nextAt: Date.now() + REFRESH_MS }))
      } catch {
        if (cancelled) return
        // Keep what was there and try again on the next tick
        setState((prev) => ({
          ...prev,
          status: Object.keys(prev.byRoute).length ? 'ready' : 'idle',
          nextAt: Date.now() + REFRESH_MS,
        }))
      }
      timer = setTimeout(run, REFRESH_MS)
    }
    timer = setTimeout(run, DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [active, amountKey, idsKey, token, amount])

  if (!active) return IDLE
  if (state.key !== amountKey) return { byRoute: {}, status: 'loading', nextAt: null }
  return state
}

// How long the money stays in: what the rows and the best quote count over
export type Horizon = '1m' | '6m' | '1y'

export const HORIZONS: { value: Horizon; label: string; long: string; years: number }[] = [
  { value: '1m', label: '1M', long: '1 month', years: 1 / 12 },
  { value: '6m', label: '6M', long: '6 months', years: 0.5 },
  { value: '1y', label: '1Y', long: '1 year', years: 1 },
]

const horizonYears = (horizon: Horizon) => HORIZONS.find((h) => h.value === horizon)!.years

const YEAR_MS = 365 * 86_400_000

// What one unit grows to over `years` at today's APY. A vault's reward is a fixed amount its curator pays in, so it
// counts only until what's left runs out at today's pace, and doesn't compound. Today's picture, not a promise.
export function growth(route: Pick<Route, 'apy' | 'reward'>, years: number, now = Date.now()): number {
  const reward = route.reward
  if (!reward) return (1 + route.apy) ** years
  const left = Math.max(0, (Date.parse(reward.endsAt) - now) / YEAR_MS)
  return (1 + route.apy - reward.apy) ** years + reward.apy * Math.min(years, left)
}

export function horizonLong(horizon: Horizon): string {
  return HORIZONS.find((h) => h.value === horizon)!.long
}

// After the figure on a row: "/ yr", "in 6 mo", "in 1 mo"
export function horizonSuffix(horizon: Horizon): string {
  return horizon === '1y' ? '/ yr' : horizon === '6m' ? 'in 6 mo' : 'in 1 mo'
}

// What the route leaves over the horizon at today's APY: what the deposit is worth right after entry, grown at the APY,
// less the exit cost of selling back at today's price. Today's picture, never a promise. Null while a staking token's
// exit cost is still loading, since taking 0 would read optimistic.
export function estimatedReturn(
  route: Route,
  amount: number,
  quote: RouteQuote | undefined,
  horizon: Horizon,
): number | null {
  if (route.category === 'liquid-staking' && route.exitCost == null) return null
  const entered = quote?.value ? Number(quote.value) : amount
  const grown = entered * growth(route, horizonYears(horizon))
  return grown * (1 - (route.exitCost ?? 0)) - amount
}

// A signed amount earned. Too small for the token's usual decimals, it keeps two significant digits.
export function formatEarned(value: number, token: string): string {
  const abs = Math.abs(value)
  const tiny = abs >= 1e-6 && abs < (token === 'SOL' ? 0.0001 : 0.01)
  const digits = token === 'SOL' ? 4 : 2
  const fixed = abs.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return `${value < 0 ? '−' : '+'}${tiny ? abs.toPrecision(2) : fixed}`
}

// The route whose quote leaves the most over the horizon, when any have quotes
export function bestQuoteRoute(routes: Route[], amount: number, live: LiveQuotes, horizon: Horizon): Route | null {
  let best: Route | null = null
  let bestValue = -Infinity
  for (const route of routes) {
    const quote = live.byRoute[route.id]
    if (!quote?.quote) continue
    const value = estimatedReturn(route, amount, quote, horizon)
    if (value === null) continue
    if (value > bestValue) {
      best = route
      bestValue = value
    }
  }
  return best
}

// How long the money stays in: 1M, 6M, 1Y. Entry and exit costs weigh more the shorter it is.
export function HorizonToggle({
  value,
  onChange,
  fill,
}: {
  value: Horizon
  onChange: (horizon: Horizon) => void
  fill?: string
}) {
  return (
    <Segmented
      label="How long"
      fit
      size={32}
      fill={fill}
      options={HORIZONS.map((h) => ({ value: h.value, label: h.label }))}
      value={value}
      onChange={onChange}
    />
  )
}

// The live dot and countdown over the quotes, like a swap app's live indicator. The dot rings once per fetch.
export function LiveBadge({ live }: { live: LiveQuotes }) {
  const { c } = useTheme()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const loading = live.status === 'loading'
  const seconds = live.nextAt ? Math.max(0, Math.ceil((live.nextAt - now) / 1000)) : null
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
      // Seen, never read out by itself: as a live region it spoke every second. The best quote is said once instead.
      accessible
      accessibilityLabel={loading ? 'Fetching quotes' : 'Live quotes'}
    >
      <View
        style={{
          width: 8,
          height: 8,
          borderRadius: 4,
          backgroundColor: c.success,
          opacity: loading ? 0.5 : 1,
        }}
      />
      <Text
        maxFontSizeMultiplier={1.2}
        style={{ ...type.micro, fontFamily: fonts.medium, color: c.muted, fontVariant: ['tabular-nums'] }}
      >
        {loading ? 'Fetching quotes' : seconds !== null ? `Live · ${seconds}s` : 'Live'}
      </Text>
    </View>
  )
}
