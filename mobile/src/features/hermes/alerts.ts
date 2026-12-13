import * as BackgroundTask from 'expo-background-task'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { AppState, Platform } from 'react-native'
import { createMMKV } from 'react-native-mmkv'

import {
  FALLBACK_ERROR,
  emailStatus,
  readEmail,
  readTelegram,
  saveEmailLists,
  saveTelegramLists,
  startEmail,
  startTelegram,
  stopEmail,
  telegramStatus,
  unlinkTelegram,
  writeEmail,
  writeTelegram,
  type AlertLists,
  type EmailAlerts,
  type TelegramAlerts,
} from './alert-server'
import { Hermes, type LiquidityDrain, type PegToken, type Route, type StablePeg } from './api'
import { gapText, pctText } from './format'
import { exitTight, isTopRated } from './routes'
import { updateWidget } from './widget'

// Alerts reach you three ways, as on the website: on this phone, by email, or on Telegram through Tala.
// On this phone they run on the phone itself: every 15 minutes or so (Android decides when) the app reads Hermes's
// routes and its market prices and notifies about the routes you follow or hold, the same signals as the website's
// alerts: a route leaving Top rated, its APY down 20% or more and at least half a point in a day, a lending reserve
// nearly all borrowed, a staking token selling 0.5% or more under its pool value. No server keeps that list.
// Email and Telegram run on Hermes's server (alert-server.ts), which then keeps the address or the chat and the same
// route ids, kept in step here whenever the list changes. Never the wallet.
export const ALERT_TASK = 'hermes-route-check'
const CHANNEL = 'routes'
const storage = createMMKV({ id: 'hermes' })

const KEY_ON = 'alerts.on'
const KEY_WATCH = 'alerts.watch'
const KEY_HELD = 'alerts.held' // the routes the wallet holds, while Portfolio's bell follows them
const KEY_FOLLOW = 'alerts.positions' // true while the held list follows the wallet's positions
const KEY_PENDING = 'alerts.pending' // routes picked for email or Telegram whose link isn't opened yet
const KEY_SENT = 'alerts.sent'
const KEY_SEEN = 'alerts.seen' // each followed route's last reading: Top rated, and the APY a day back

export type { AlertLists } from './alert-server'

// ——— What the app shows, kept in step for React (useAlertState in alert-channels.tsx) ———

export interface AlertState {
  device: boolean // this phone's notifications are on
  watched: string[]
  held: string[]
  following: boolean // the held list follows the wallet's positions
  pending: AlertLists // waiting for an email link to be opened or Telegram to be started
  email: EmailAlerts | null
  telegram: TelegramAlerts | null
  reached: boolean // at least one way reaches you: this phone, a confirmed email or a linked Telegram
  syncError: string | null // the last time email or Telegram couldn't take a change
}

const listeners = new Set<() => void>()
let snapshot: AlertState | null = null
let syncError: string | null = null

function changed() {
  snapshot = null
  for (const listener of listeners) listener()
}

export function onAlertsChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// The same object until something changes, as useSyncExternalStore needs
export function alertState(): AlertState {
  if (!snapshot) {
    const email = readEmail()
    const telegram = readTelegram()
    const device = alertsOn()
    snapshot = {
      device,
      watched: watched(),
      held: held(),
      following: followingPositions(),
      pending: readPending(),
      email,
      telegram,
      reached: device || !!email?.confirmed || !!telegram?.linked,
      syncError,
    }
  }
  return snapshot
}

// Whether a new alert can reach you yet. When it can't, the bell asks how first (AlertChannels).
export function alertsReachYou(): boolean {
  return alertState().reached
}

export function alertsOn(): boolean {
  return storage.getBoolean(KEY_ON) ?? false
}

function readList(key: string): string[] {
  try {
    const list = JSON.parse(storage.getString(key) ?? '[]')
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function watched(): string[] {
  return readList(KEY_WATCH)
}

// Every change to the list reaches email and Telegram too, so callers need nothing more
export function setWatched(ids: string[]) {
  storage.set(KEY_WATCH, JSON.stringify([...new Set(ids)]))
  changed()
  queueSync()
}

export function toggleWatched(id: string): boolean {
  const list = watched()
  const on = !list.includes(id)
  setWatched(on ? [...list, id] : list.filter((x) => x !== id))
  if (!on) dropPending(id)
  return on
}

// Stop alerts for one route, followed now or waiting on a link
export function unwatch(id: string) {
  dropPending(id)
  setWatched(watched().filter((x) => x !== id))
}

// ——— The wallet's positions (Portfolio's bell), as on the website ———

export function held(): string[] {
  return readList(KEY_HELD)
}

export function followingPositions(): boolean {
  return storage.getBoolean(KEY_FOLLOW) ?? false
}

function setHeld(ids: string[]) {
  storage.set(KEY_HELD, JSON.stringify([...new Set(ids)]))
  changed()
  queueSync()
}

// Alerts for every route the wallet holds: Portfolio's "Alert me about my positions"
export function followPositions(ids: string[]) {
  storage.set(KEY_FOLLOW, true)
  setHeld(ids)
}

export function stopFollowingPositions() {
  storage.set(KEY_FOLLOW, false)
  const pending = readPending()
  if (pending.held.length) writePending({ routes: pending.routes, held: [] })
  setHeld([])
}

// Portfolio read the wallet's positions. A partial read (a source didn't answer) only adds, as on the website.
export function syncHeld(ids: string[], complete: boolean) {
  if (!followingPositions()) return
  const current = held()
  const next = complete ? [...new Set(ids)] : [...new Set([...current, ...ids])]
  if (next.length !== current.length || next.some((id) => !current.includes(id))) setHeld(next)
}

// ——— Routes waiting for a way to reach you ———

// What a bell asks for: a route, or the wallet's positions
export interface AlertPick {
  routes?: string[]
  held?: string[]
}

function readPending(): AlertLists {
  const saved = (() => {
    try {
      return JSON.parse(storage.getString(KEY_PENDING) ?? 'null')
    } catch {
      return null
    }
  })()
  const ids = (list: unknown) => (Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [])
  return { routes: ids(saved?.routes), held: ids(saved?.held) }
}

function writePending(lists: AlertLists) {
  if (lists.routes.length || lists.held.length) storage.set(KEY_PENDING, JSON.stringify(lists))
  else storage.remove(KEY_PENDING)
  changed()
}

function dropPending(id: string) {
  const pending = readPending()
  if (pending.routes.includes(id)) writePending({ routes: pending.routes.filter((x) => x !== id), held: pending.held })
}

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])]

// Positions replace the held list, the way Portfolio's bell does on the website
function withPick(lists: AlertLists, pick: AlertPick): AlertLists {
  return { routes: union(lists.routes, pick.routes ?? []), held: pick.held ?? lists.held }
}

// A way to reach you is on: the picked routes join the lists
function applyPick(pick: AlertPick) {
  if (pick.routes?.length) setWatched(union(watched(), pick.routes))
  if (pick.held?.length) followPositions(pick.held)
}

function applyPending() {
  const pending = readPending()
  if (!pending.routes.length && !pending.held.length) return
  writePending({ routes: [], held: [] })
  applyPick({ routes: pending.routes, held: pending.held.length ? pending.held : undefined })
}

// Nothing waits on a link anymore: the picks go with it
function prunePending() {
  const email = readEmail()
  const telegram = readTelegram()
  if (!(email && !email.confirmed) && !(telegram && !telegram.linked)) writePending({ routes: [], held: [] })
}

// What Hermes's server keeps for this phone: the lists, and the picks waiting on a link
function serverLists(): AlertLists {
  const pending = readPending()
  return withPick(
    { routes: watched(), held: held() },
    { routes: pending.routes, held: pending.held.length ? pending.held : undefined },
  )
}

// ——— Email and Telegram, kept in step ———

let syncTimer: ReturnType<typeof setTimeout> | null = null

function queueSync() {
  if (!readEmail() && !readTelegram()) return
  if (syncTimer) clearTimeout(syncTimer)
  syncTimer = setTimeout(() => {
    syncTimer = null
    syncAlertChannels().catch(() => {})
  }, 400)
}

/**
 * Sends this phone's lists to its email address and its Telegram link, if it has them. One Hermes no longer has
 * (the address unsubscribed, the chat sent /stop) is forgotten. Throws when Hermes can't take the change.
 */
export async function syncAlertChannels(): Promise<void> {
  const lists = serverLists()
  const email = readEmail()
  const telegram = readTelegram()
  try {
    await Promise.all([
      email
        ? saveEmailLists(email.token, lists).then((saved) => {
            if (saved === 'gone' && readEmail()?.token === email.token) writeEmail(null)
          })
        : null,
      telegram
        ? saveTelegramLists(telegram.token, lists).then((saved) => {
            if (saved === 'gone' && readTelegram()?.token === telegram.token) writeTelegram(null)
          })
        : null,
    ])
    syncError = null
  } catch (error) {
    syncError = error instanceof Error ? error.message : FALLBACK_ERROR
    throw error
  } finally {
    prunePending()
    changed()
  }
}

/**
 * Email alerts for this address. Hermes emails it a link; once the link is opened, the picked route (or positions)
 * joins the list. An address confirmed before carries on at once.
 */
export async function startEmailAlerts(address: string, pick: AlertPick = {}): Promise<{ confirmed: boolean }> {
  const current = readEmail()
  const same = current?.address.trim().toLowerCase() === address.trim().toLowerCase()
  const started = await startEmail(same ? current!.token : null, address, withPick(serverLists(), pick))
  writeEmail({ token: started.token, address: address.trim(), confirmed: started.confirmed })
  if (started.confirmed) applyPick(pick)
  else writePending(withPick(readPending(), pick))
  changed()
  return { confirmed: started.confirmed }
}

// Whether the link in the email has been opened, here or on another device. Once it has, the picks join the lists.
export async function checkEmail(): Promise<'confirmed' | 'waiting' | 'gone' | null> {
  const email = readEmail()
  if (!email) return 'gone'
  const status = await emailStatus(email.token)
  if (readEmail()?.token !== email.token) return status
  if (status === 'gone') {
    writeEmail(null)
    prunePending()
  } else if (status === 'confirmed' && !email.confirmed) {
    writeEmail({ ...email, confirmed: true })
    applyPending()
  } else if (status === 'waiting' && email.confirmed) {
    writeEmail({ ...email, confirmed: false })
  }
  changed()
  return status
}

/**
 * A link that opens Tala in Telegram. Once the user taps Start there, the picked route (or positions) joins the list.
 */
let telegramStarting: Promise<{ url: string; linked: boolean }> | null = null

export function startTelegramAlerts(pick: AlertPick = {}): Promise<{ url: string; linked: boolean }> {
  // One link at a time: a second ask while the first is on its way gets the same link
  telegramStarting ??= (async () => {
    const started = await startTelegram(readTelegram()?.token ?? null, withPick(serverLists(), pick))
    writeTelegram({ token: started.token, linked: started.linked })
    if (started.linked) applyPick(pick)
    else writePending(withPick(readPending(), pick))
    changed()
    return { url: started.url, linked: started.linked }
  })().finally(() => {
    telegramStarting = null
  })
  return telegramStarting
}

export async function checkTelegram(): Promise<'linked' | 'waiting' | 'gone' | null> {
  const telegram = readTelegram()
  if (!telegram) return 'gone'
  const status = await telegramStatus(telegram.token)
  if (readTelegram()?.token !== telegram.token) return status
  if (status === 'gone') {
    writeTelegram(null)
    prunePending()
  } else if (status === 'linked' && !telegram.linked) {
    writeTelegram({ ...telegram, linked: true })
    applyPending()
  } else if (status === 'waiting' && telegram.linked) {
    writeTelegram({ ...telegram, linked: false })
  }
  changed()
  return status
}

// Both at once: when Settings opens, and when the app comes back to the screen
let lastRefresh = 0
export async function refreshAlertChannels(): Promise<void> {
  lastRefresh = Date.now()
  await Promise.all([readEmail() ? checkEmail() : null, readTelegram() ? checkTelegram() : null])
}

// Stops the emails. Hermes deletes the address.
export async function stopEmailAlerts(): Promise<void> {
  const email = readEmail()
  if (email) await stopEmail(email.token)
  writeEmail(null)
  prunePending()
  changed()
}

// Stops Telegram alerts. Hermes deletes the link and Tala tells the chat.
export async function unlinkTelegramAlerts(): Promise<void> {
  const telegram = readTelegram()
  if (telegram) await unlinkTelegram(telegram.token)
  writeTelegram(null)
  prunePending()
  changed()
}

/**
 * Turns every alert off, as Settings' "Turn off all alerts" does on the website: this phone's notifications, the
 * email address and the Telegram link (Hermes deletes both), and the lists. A way Hermes couldn't reach stays, so it
 * can be tried again; its error comes back.
 */
export async function turnAllAlertsOff(): Promise<string | null> {
  let error: string | null = null
  // The phone's own alerts are off once the switch is: a check left registered finds nothing to do
  await turnAlertsOff().catch(() => {})
  await stopEmailAlerts().catch((err) => {
    error = err instanceof Error ? err.message : FALLBACK_ERROR
  })
  await unlinkTelegramAlerts().catch((err) => {
    error = err instanceof Error ? err.message : FALLBACK_ERROR
  })
  storage.remove(KEY_WATCH)
  storage.remove(KEY_HELD)
  storage.remove(KEY_FOLLOW)
  storage.remove(KEY_PENDING)
  syncError = null
  changed()
  return error
}

// Back on screen, from Telegram or the inbox: check what's waiting at once, and the rest at most once a minute
if (Platform.OS !== 'web' || typeof document !== 'undefined') {
  AppState.addEventListener('change', (next) => {
    if (next !== 'active') return
    const email = readEmail()
    const telegram = readTelegram()
    const waiting = (email && !email.confirmed) || (telegram && !telegram.linked)
    if ((email || telegram) && (waiting || Date.now() - lastRefresh > 60_000)) refreshAlertChannels().catch(() => {})
  })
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
  // The routes followed and, while Portfolio's bell is on, the routes the wallet holds
  const ids = union(watched(), followingPositions() ? held() : [])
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
  // A way to reach you is on: routes waiting on an email link or Telegram join the list now
  applyPending()
  changed()
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return 'restricted'
  if (!(await TaskManager.isTaskRegisteredAsync(ALERT_TASK))) {
    await BackgroundTask.registerTaskAsync(ALERT_TASK, { minimumInterval: 15 })
  }
  return 'on'
}

// This phone's notifications for a bell's pick: the route (or positions) joins the list once Android allows them
export async function turnDeviceAlertsOn(pick: AlertPick = {}): Promise<AlertsResult> {
  const result = await turnAlertsOn()
  if (result !== 'denied') applyPick(pick)
  return result
}

// Whether Android lets Hermes notify. Null where the phone can't say (the web preview).
export async function notificationsAllowed(): Promise<boolean | null> {
  if (!native) return null
  try {
    return (await Notifications.getPermissionsAsync()).granted
  } catch {
    return null
  }
}

// This phone's notifications off. Email and Telegram keep going.
export async function turnAlertsOff() {
  storage.set(KEY_ON, false)
  changed()
  if (!native) return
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
