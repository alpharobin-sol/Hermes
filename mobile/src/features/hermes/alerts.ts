import * as BackgroundTask from 'expo-background-task'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { Platform } from 'react-native'
import { createMMKV } from 'react-native-mmkv'

import { Hermes, type LiquidityDrain, type PegToken, type Route, type StablePeg } from './api'
import { gapText, pctText } from './format'
import { exitTight, isTopRated } from './routes'
import { updateWidget } from './widget'

// Alerts run on the phone: every 15 minutes or so (Android decides when) the app reads Hermes's routes and its market
// prices and notifies about the routes you follow, the same signals as the website's alerts: a route leaving Top rated,
// its APY down 20% or more and at least half a point in a day, a lending reserve nearly all borrowed, a staking token
// selling 0.5% or more under its pool value. No server keeps your list or your wallet.
export const ALERT_TASK = 'hermes-route-check'
const CHANNEL = 'routes'
const storage = createMMKV({ id: 'hermes' })

const KEY_ON = 'alerts.on'
const KEY_WATCH = 'alerts.watch'
const KEY_SENT = 'alerts.sent'
const KEY_SEEN = 'alerts.seen' // each followed route's last reading: Top rated, and the APY a day back

export function alertsOn(): boolean {
  return storage.getBoolean(KEY_ON) ?? false
}

export function watched(): string[] {
  try {
    const list = JSON.parse(storage.getString(KEY_WATCH) ?? '[]')
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function setWatched(ids: string[]) {
  storage.set(KEY_WATCH, JSON.stringify([...new Set(ids)]))
}

export function toggleWatched(id: string): boolean {
  const list = watched()
  const on = !list.includes(id)
  setWatched(on ? [...list, id] : list.filter((x) => x !== id))
  return on
}

function readJson<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(storage.getString(key) ?? '') as T
  } catch {
    return fallback
  }
}

type Seen = Record<string, { topRated: boolean; apy: number; apyAt: number }>

// The app's targets are Android phones. The web preview skips the native parts.
const native = Platform.OS !== 'web'

if (native) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  })
}

async function ensureChannel() {
  if (Platform.OS !== 'android') return
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Route alerts',
    description: 'Changes to the routes you follow on Hermes',
    importance: AndroidImportance.HIGH,
  })
}

export interface Alert {
  routeId: string
  kind: 'top' | 'apy' | 'exit' | 'peg' | 'stable' | 'drain'
  title: string
  body: string
}

async function notify(alert: Alert, test = false) {
  await Notifications.scheduleNotificationAsync({
    content: { title: test ? `Test: ${alert.title}` : alert.title, body: alert.body, data: { id: alert.routeId } },
    trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
  })
}

function pegAlert(route: Route, token: PegToken): Alert {
  const under = token.gap !== null ? gapText(Math.abs(token.gap)).replace(/^[+−]/, '') : ''
  return {
    routeId: route.id,
    kind: 'peg',
    title: `${token.symbol} sells ${under} under its value`,
    body: `Market price from CoinGecko against the SOL in its pool. Open Hermes for the gap over time and your way out.`,
  }
}

// What fires now for the routes followed, from live data and the last reading kept on the phone
export function signals(
  routes: Route[],
  peg: PegToken[],
  ids: string[],
  seen: Seen,
  now = Date.now(),
  stables: StablePeg[] = [],
  drains: { routeId: string; symbol: string; drain: LiquidityDrain }[] = [],
): Alert[] {
  const out: Alert[] = []
  for (const route of routes) {
    if (!ids.includes(route.id)) continue
    const before = seen[route.id]
    if (before?.topRated && !isTopRated(route)) {
      out.push({
        routeId: route.id,
        kind: 'top',
        title: `${route.name} left Top rated`,
        body: route.safety
          ? `Its Safety Score is ${route.safety.score}. Open Hermes to see which part changed.`
          : 'Part of its Safety Score is missing right now. Open Hermes to see why.',
      })
    }
    if (before && now - before.apyAt <= 36 * 3600_000) {
      const drop = before.apy - route.apy
      if (drop >= 0.005 && drop >= before.apy * 0.2) {
        out.push({
          routeId: route.id,
          kind: 'apy',
          title: `${route.name} APY fell to ${pctText(route.apy)}`,
          body: `From ${pctText(before.apy)} a day ago. Open Hermes to compare routes.`,
        })
      }
    }
    if (exitTight(route)) {
      out.push({
        routeId: route.id,
        kind: 'exit',
        title: `Little of ${route.name} can leave right now`,
        body: 'The reserve is 95% or more borrowed or held back, so a withdrawal may wait.',
      })
    }
    const token = peg.find((t) => t.id === route.id)
    if (token && (token.state === 'watch' || token.state === 'below')) out.push(pegAlert(route, token))
    // A route that pays in a stablecoin trading under $1 (CoinGecko)
    const stable = stables.find((s) => s.symbol === route.token)
    if (stable && stable.gap !== null && (stable.state === 'watch' || stable.state === 'below')) {
      out.push({
        routeId: route.id,
        kind: 'stable',
        title: `${stable.symbol} trades ${gapText(Math.abs(stable.gap)).replace(/^[+−]/, '')} under $1`,
        body: `Your ${route.name} deposit is paid in ${stable.symbol}. Price data by CoinGecko.`,
      })
    }
    // A staking token's trading pools lost 35% or more of their liquidity in a day (GeckoTerminal, through Hermes)
    const drained = drains.find((d) => d.routeId === route.id)
    if (drained) {
      out.push({
        routeId: route.id,
        kind: 'drain',
        title: `${drained.symbol}: its trading pools are emptying`,
        body: `They hold ${Math.round(drained.drain.drop * 100)}% less than earlier today (GeckoTerminal). Selling ${drained.symbol} costs more until it comes back.`,
      })
    }
  }
  return out
}

// Keeps each followed route's Top rated state, and its APY once a day, for the next check
function remember(routes: Route[], ids: string[], seen: Seen, now = Date.now()): Seen {
  const next: Seen = {}
  for (const route of routes) {
    if (!ids.includes(route.id)) continue
    const before = seen[route.id]
    const fresh = !before || now - before.apyAt >= 24 * 3600_000
    next[route.id] = {
      topRated: isTopRated(route),
      apy: fresh ? route.apy : before.apy,
      apyAt: fresh ? now : before.apyAt,
    }
  }
  return next
}

// One check: each signal at most once a day per route and kind
export async function checkRoutes(): Promise<number> {
  if (!alertsOn()) return 0
  const ids = watched()
  if (ids.length === 0) return 0
  const [{ routes }, peg, stable, drains] = await Promise.all([
    Hermes.routes(),
    Hermes.pegList().catch(() => null),
    Hermes.stable().catch(() => null),
    Hermes.drains().catch(() => []),
  ])
  const seen = readJson<Seen>(KEY_SEEN, {})
  const today = new Date().toISOString().slice(0, 10)
  const sent = readJson<Record<string, string>>(KEY_SENT, {})
  let count = 0
  for (const alert of signals(routes, peg?.tokens ?? [], ids, seen, Date.now(), stable?.stables ?? [], drains)) {
    const key = `${alert.routeId}:${alert.kind}`
    if (sent[key] === today) continue
    await notify(alert)
    sent[key] = today
    count++
  }
  storage.set(KEY_SENT, JSON.stringify(Object.fromEntries(Object.entries(sent).filter(([, day]) => day === today))))
  storage.set(KEY_SEEN, JSON.stringify(remember(routes, ids, seen)))
  return count
}

if (native) {
  TaskManager.defineTask(ALERT_TASK, async () => {
    try {
      await checkRoutes()
      // The home screen widget refreshes on the same check
      await updateWidget()
      return BackgroundTask.BackgroundTaskResult.Success
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed
    }
  })
}

export type AlertsResult = 'on' | 'denied' | 'restricted'

export async function turnAlertsOn(): Promise<AlertsResult> {
  await ensureChannel()
  const current = await Notifications.getPermissionsAsync()
  const permission = current.granted ? current : await Notifications.requestPermissionsAsync()
  if (!permission.granted) return 'denied'
  const status = await BackgroundTask.getStatusAsync()
  storage.set(KEY_ON, true)
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return 'restricted'
  if (!(await TaskManager.isTaskRegisteredAsync(ALERT_TASK))) {
    await BackgroundTask.registerTaskAsync(ALERT_TASK, { minimumInterval: 15 })
  }
  return 'on'
}

export async function turnAlertsOff() {
  storage.set(KEY_ON, false)
  if (await TaskManager.isTaskRegisteredAsync(ALERT_TASK)) await BackgroundTask.unregisterTaskAsync(ALERT_TASK)
}

// Sends one alert now from live data, marked as a test, so you can see what an alert looks like
export async function sendTestAlert(route: Route, token?: PegToken) {
  await ensureChannel()
  const alert: Alert = token
    ? token.state === 'watch' || token.state === 'below'
      ? pegAlert(route, token)
      : {
          routeId: route.id,
          kind: 'peg',
          title: `${token.symbol} is at ${gapText(token.gap)} against its value`,
          body: `${route.name} pays ${pctText(route.apy)} today, Safety ${route.safety?.score ?? 'not scored'}.`,
        }
    : {
        routeId: route.id,
        kind: 'top',
        title: `${route.name} pays ${pctText(route.apy)} today`,
        body: `Safety ${route.safety?.score ?? 'not scored'}. This is what an alert from Hermes looks like.`,
      }
  await notify(alert, true)
}
