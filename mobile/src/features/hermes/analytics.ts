import Constants from 'expo-constants'
import { useFocusEffect } from 'expo-router'
import * as Updates from 'expo-updates'
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { AppState, Platform } from 'react-native'
import { createMMKV } from 'react-native-mmkv'

import { HERMES_API } from './api'

/**
 * In-app events for the admin's intelligence pages, the same as the website's (frontend/lib/analytics.ts).
 *
 * What someone does in the app that tells Hermes how people choose a route: the token, the sort, the route they open,
 * the amount they type, the quotes they ask for, the review screens they leave. Apps have no cookies, so the app asks
 * nothing first (owner's call, 14 Dec 2026): it sends these until Analytics is turned off in Settings, as the Privacy
 * page says. With the connected wallet's address once there is one. Never a balance, a signature, a key, the wallet
 * app's name or anything typed. An amount someone types goes out only as its band (amountBand: 0.1, 1, 10, 100 ...),
 * never the number itself, since nobody agreed to it first (19 Dec 2026). Transactions themselves are recorded by the API when it builds them, so
 * none of this is needed for a deposit to work: tracking never throws, never waits and never holds up a tap.
 *
 * The API checks every event against its own list (backend/src/services/events.ts): an event or a field it doesn't
 * know is refused. Keep the two in step, and in step with the website's list.
 */

export type Kind = 'deposit' | 'split' | 'pay' | 'withdraw' | 'reroute'

export interface EventProps {
  wallet_connected: Record<string, never>
  wallet_disconnected: Record<string, never>
  page_viewed: { page: 'app' | 'portfolio' | 'settings' }
  opportunity_list_viewed: { token: string; view: 'top_rated' | 'all' | 'match'; sort: 'safety' | 'apy' | 'match' }
  opportunity_viewed: { route: string }
  protocol_detail_viewed: { route: string; part: 'details' | 'why' }
  asset_selected: { token: string }
  sort_changed: { sort: 'safety' | 'apy' | 'match' }
  filter_applied: { filter: 'view' | 'horizon'; value: string }
  risk_preference_selected: { risk: string; horizon: string; liquidity: string }
  strategy_selected: { strategy: 'single' | 'split' | 'pay_with'; parts?: number; pay?: string }
  amount_entered: { token: string; amount: number }
  quote_received: { token: string; amount: number; best?: string; quoted: number }
  quote_requested: { kind: Kind; route?: string }
  quote_rejected: { kind: Kind; route?: string }
  portfolio_viewed: { positions: number }
  alerts_enabled: { channel: 'push' | 'email' | 'telegram'; scope: 'route' | 'positions'; route?: string }
}

export type EventName = keyof EventProps

interface Queued {
  id: string
  name: EventName
  v: 1
  at: number
  session: string | null
  wallet: string | null
  surface: string
  props: Record<string, unknown>
}

const storage = createMMKV({ id: 'hermes' })
const KEY_ANALYTICS = 'analytics'
const SESSION_IDLE_MS = 30 * 60 * 1000
const FLUSH_MS = 4000
const MAX_QUEUE = 50
const MAX_BATCH = 20
// The app's version as the API keeps it (letters, digits, dots and dashes, up to 20), with the over-the-air update it
// runs, if any: 1.0.3, or 1.0.3-1a2b3c4d once an update has replaced the code the APK shipped with
const UPDATE = Updates.isEnabled && !Updates.isEmbeddedLaunch && Updates.updateId ? Updates.updateId.slice(0, 8) : null
const VERSION =
  [Constants.expoConfig?.version ?? '', UPDATE]
    .filter(Boolean)
    .join('-')
    .replace(/[^\w.-]/g, '')
    .slice(0, 20) || null

let wallet: string | null = null
let surface: string | null = null
let session: { id: string; last: number } | null = null
let queue: Queued[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let listening = false
const listeners = new Set<() => void>()

/**
 * Whether the app sends these events: on until Analytics is turned off in Settings.
 */
export function analyticsOn(): boolean {
  try {
    return storage.getString(KEY_ANALYTICS) !== 'off'
  } catch {
    return true
  }
}

// The update check (expo-updates, on each launch) counts installs by a random id. With Analytics off it says so, and
// Hermes counts nothing from it.
function tellUpdateCheck(on: boolean): void {
  if (Platform.OS === 'web' || !Updates.isEnabled) return
  void Updates.setExtraParamAsync('analytics', on ? null : 'off').catch(() => undefined)
}

// Said again at each start, for a choice made before the app said it
tellUpdateCheck(analyticsOn())

/**
 * Turns the events on or off. Off drops whatever waits to be sent, at once.
 */
export function setAnalyticsOn(on: boolean): void {
  try {
    storage.set(KEY_ANALYTICS, on ? 'on' : 'off')
  } catch {
    // The choice still holds for this run
  }
  tellUpdateCheck(on)
  if (!on) {
    queue = []
    if (timer) clearTimeout(timer)
    timer = null
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * The Analytics switch for Settings: whether it is on, and how to change it.
 */
export function useAnalyticsSetting(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, analyticsOn, analyticsOn)
  return [on, setAnalyticsOn]
}

function randomId(): string {
  try {
    const uuid = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto?.randomUUID?.()
    if (uuid) return uuid
  } catch {
    // Falls back below
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 8)}`
}

// One id while the app is in use: a new one after 30 idle minutes, so a visit is a session. Kept in memory only.
function sessionId(): string {
  const now = Date.now()
  if (!session || now - session.last >= SESSION_IDLE_MS) session = { id: randomId(), last: now }
  else session.last = now
  return session.id
}

function send(batch: Queued[]): void {
  try {
    void fetch(`${HERMES_API}/api/analytics/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'android', version: VERSION, events: batch }),
    }).catch(() => undefined)
  } catch {
    // Tracking never breaks the app
  }
}

function flush(): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (!analyticsOn()) {
    queue = []
    return
  }
  while (queue.length > 0) send(queue.splice(0, MAX_BATCH))
}

// What waits goes out as the app leaves the screen, since Android may stop it there
function listen(): void {
  if (listening) return
  listening = true
  try {
    AppState.addEventListener('change', (next) => {
      if (next !== 'active') flush()
    })
  } catch {
    // Then the 4-second timer alone sends them
  }
}

/**
 * The connected wallet's address, or null once it disconnects.
 */
export function setAnalyticsWallet(address: string | null): void {
  wallet = address
}

// The wallet last counted as connected, so reopening the app with the same wallet isn't a new connection
const KEY_CONNECTED = 'analytics.connected'

/**
 * The connected wallet goes with each event, and a connection or a disconnection is an event of its own. Called once,
 * at the app's root, with Mobile Wallet Adapter's account. Never the wallet app's name.
 */
export function useWalletAnalytics(address: string | null): void {
  const previous = useRef<string | null>(null)

  useEffect(() => {
    const before = previous.current
    previous.current = address
    if (address === before) return
    if (before) {
      track('wallet_disconnected', {})
      try {
        storage.remove(KEY_CONNECTED)
      } catch {
        // Only decides whether the next connection counts
      }
    }
    setAnalyticsWallet(address)
    if (!address) return
    try {
      if (storage.getString(KEY_CONNECTED) === address) return
      storage.set(KEY_CONNECTED, address)
    } catch {
      // Counted below all the same
    }
    track('wallet_connected', {})
  }, [address])
}

/**
 * Record an in-app event, unless Analytics is off. Never throws and never waits.
 */
/**
 * The band an amount falls in: the power of ten at or below it (0.37 reads 0.1, 25 reads 10, 4,200 reads 1,000), 0
 * for nothing. Enough to see how much people consider, not what one person typed.
 */
export function amountBand(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0
  return Math.min(1e9, Number((10 ** Math.floor(Math.log10(amount) + 1e-9)).toPrecision(1)))
}

export function track<K extends EventName>(name: K, props: EventProps[K]): void {
  try {
    if (!analyticsOn()) return
    listen()
    const clean: Record<string, unknown> = {}
    for (const [key, raw] of Object.entries(props)) {
      // A typed amount leaves the phone only as its band
      const value = key === 'amount' && typeof raw === 'number' ? amountBand(raw) : raw
      if (value !== undefined && value !== null && !(typeof value === 'number' && !Number.isFinite(value)))
        clean[key] = value
    }
    queue.push({
      id: randomId(),
      name,
      v: 1,
      at: Date.now(),
      session: sessionId(),
      wallet,
      surface: surface ?? '/app',
      props: clean,
    })
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE)
    if (!timer) timer = setTimeout(flush, FLUSH_MS)
  } catch {
    // Tracking never breaks the app
  }
}

/**
 * A tab's page, as the website names it (/app, /app/portfolio, /app/settings): events come from it while it is on
 * screen, and it is viewed each time another tab gives way to it. A review screen opened from it keeps its page, as
 * the website's dialogs do, so coming back from one is no new view.
 */
export function useAnalyticsPage(page: EventProps['page_viewed']['page']): void {
  useFocusEffect(
    useCallback(() => {
      const path = page === 'app' ? '/app' : `/app/${page}`
      if (surface === path) return
      surface = path
      track('page_viewed', { page })
    }, [page]),
  )
}

// The statuses a review screen reaches only once the wallet has signed and something went out
const SIGNED = new Set([
  'landing',
  'done',
  'partial',
  'confirming',
  'finishing',
  'step2-ready',
  'step2-signing',
  'step2-confirming',
  'step2-error',
  'next-ready',
  'next-signing',
  'next-confirming',
  'next-error',
  'success',
  'unknown',
])

/**
 * A review screen's events, as the website's dialogs send them: a quote asked for when it opens, and the quote left
 * behind when it closes before the wallet signed anything. What happens after signing is the API's own record.
 */
export function useQuoteTracking(kind: Kind, route: string | undefined, status: string): void {
  const signed = useRef(false)
  const routeRef = useRef(route)

  useEffect(() => {
    routeRef.current = route
  }, [route])

  useEffect(() => {
    if (SIGNED.has(status)) signed.current = true
  }, [status])

  useEffect(() => {
    const opened = routeRef.current
    track('quote_requested', { kind, route: opened })
    return () => {
      if (!signed.current) track('quote_rejected', { kind, route: opened })
    }
  }, [kind])
}
