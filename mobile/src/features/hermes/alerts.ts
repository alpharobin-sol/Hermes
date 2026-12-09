import * as BackgroundTask from 'expo-background-task'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { Platform } from 'react-native'
import { createMMKV } from 'react-native-mmkv'

import { Hermes, type PegToken } from './api'
import { gapText, solText } from './format'

// Peg alerts run on the phone: every 15 minutes or so (Android decides when) the app reads Hermes's peg data and
// notifies when a token you watch sells 0.5% or more under its pool value. No server keeps your list or your wallet.
export const PEG_TASK = 'hermes-peg-check'
const CHANNEL = 'peg'
const storage = createMMKV({ id: 'hermes' })

const KEY_ON = 'alerts.on'
const KEY_WATCH = 'alerts.watch'
const KEY_SENT = 'alerts.sent'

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

function sentToday(): Record<string, string> {
  try {
    return JSON.parse(storage.getString(KEY_SENT) ?? '{}')
  } catch {
    return {}
  }
}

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
    name: 'Peg alerts',
    description: 'When a staking token you watch sells under its pool value',
    importance: AndroidImportance.HIGH,
  })
}

function alertText(token: PegToken): { title: string; body: string } {
  const under = token.gap !== null ? gapText(Math.abs(token.gap)).replace(/^[+−]/, '') : ''
  return {
    title: `${token.symbol} sells ${under} under its value`,
    body: `Market ${solText(token.market)}, pool value ${solText(token.value)}. Open Hermes to see why and your way out.`,
  }
}

async function notify(token: PegToken, title?: string) {
  const text = alertText(token)
  await Notifications.scheduleNotificationAsync({
    content: { title: title ?? text.title, body: text.body, data: { id: token.id } },
    trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
  })
}

// One check: a watched token in watch or below, at most once a day per token and state
export async function checkPeg(): Promise<number> {
  if (!alertsOn()) return 0
  const ids = watched()
  if (ids.length === 0) return 0
  const peg = await Hermes.pegList()
  const today = new Date().toISOString().slice(0, 10)
  const sent = sentToday()
  let count = 0
  for (const token of peg.tokens) {
    if (!ids.includes(token.id)) continue
    if (token.state !== 'watch' && token.state !== 'below') continue
    const key = `${token.id}:${token.state}`
    if (sent[key] === today) continue
    await notify(token)
    sent[key] = today
    count++
  }
  // Keep only today's marks
  storage.set(KEY_SENT, JSON.stringify(Object.fromEntries(Object.entries(sent).filter(([, day]) => day === today))))
  return count
}

if (native) {
  TaskManager.defineTask(PEG_TASK, async () => {
    try {
      await checkPeg()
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
  if (!(await TaskManager.isTaskRegisteredAsync(PEG_TASK))) {
    await BackgroundTask.registerTaskAsync(PEG_TASK, { minimumInterval: 15 })
  }
  return 'on'
}

export async function turnAlertsOff() {
  storage.set(KEY_ON, false)
  if (await TaskManager.isTaskRegisteredAsync(PEG_TASK)) await BackgroundTask.unregisterTaskAsync(PEG_TASK)
}

// Sends one alert now from live data, marked as a test, so you can see what an alert looks like
export async function sendTestAlert(token: PegToken) {
  await ensureChannel()
  const text = alertText(token)
  const title =
    token.state === 'watch' || token.state === 'below'
      ? `Test: ${text.title}`
      : `Test: ${token.symbol} is at ${gapText(token.gap)} against its value`
  await notify(token, title)
}
