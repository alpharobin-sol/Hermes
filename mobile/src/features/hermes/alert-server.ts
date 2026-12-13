import { createMMKV } from 'react-native-mmkv'

import { HERMES_API } from './api'

// Email and Telegram alerts: the two ways that run on Hermes's server, the same calls as the website's
// (frontend/lib/alerts.ts, backend/src/api/alerts.ts). Hermes keeps the address or the Telegram chat and the route ids
// they follow, never the wallet. The phone keeps only the token Hermes knows them by, and whether it is confirmed.
// The phone's own notifications need none of this: they stay in alerts.ts.

const storage = createMMKV({ id: 'hermes' })
const KEY_EMAIL = 'alerts.email'
const KEY_TELEGRAM = 'alerts.telegram'

// The server takes at most 40 ids a list
const MAX_IDS = 40
// The tokens: 24 random bytes, base64url
const TOKEN = /^[A-Za-z0-9_-]{32}$/

export const FALLBACK_ERROR = 'Hermes could not update alerts. Try again shortly.'

export interface AlertLists {
  routes: string[] // routes this phone follows
  held: string[] // routes its wallet holds, from Portfolio
}

export interface EmailAlerts {
  token: string
  address: string
  confirmed: boolean // the link in the email has been opened
}

export interface TelegramAlerts {
  token: string
  linked: boolean // the link has been opened in Telegram and Tala has the chat
}

export class AlertsError extends Error {}

function readJson(key: string): any {
  try {
    return JSON.parse(storage.getString(key) ?? 'null')
  } catch {
    return null
  }
}

export function readEmail(): EmailAlerts | null {
  const saved = readJson(KEY_EMAIL)
  return typeof saved?.token === 'string' && TOKEN.test(saved.token) && typeof saved?.address === 'string'
    ? { token: saved.token, address: saved.address, confirmed: saved.confirmed === true }
    : null
}

export function writeEmail(value: EmailAlerts | null) {
  if (value) storage.set(KEY_EMAIL, JSON.stringify(value))
  else storage.remove(KEY_EMAIL)
}

export function readTelegram(): TelegramAlerts | null {
  const saved = readJson(KEY_TELEGRAM)
  return typeof saved?.token === 'string' && TOKEN.test(saved.token)
    ? { token: saved.token, linked: saved.linked === true }
    : null
}

export function writeTelegram(value: TelegramAlerts | null) {
  if (value) storage.set(KEY_TELEGRAM, JSON.stringify(value))
  else storage.remove(KEY_TELEGRAM)
}

const body = (lists: AlertLists) => ({ routes: lists.routes.slice(0, MAX_IDS), held: lists.held.slice(0, MAX_IDS) })

async function call(path: string, payload?: unknown): Promise<{ status: number; json: any }> {
  let res: Response
  try {
    res = await fetch(`${HERMES_API}${path}`, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: { accept: 'application/json', ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    })
  } catch {
    throw new AlertsError("Hermes didn't answer. Check your connection and try again.")
  }
  const json = await res.json().catch(() => ({}))
  return { status: res.status, json }
}

// A write: the answer's own words when Hermes refuses
async function write(path: string, payload: unknown): Promise<any> {
  const { status, json } = await call(path, payload)
  if (status < 200 || status >= 300 || !json?.success) throw new AlertsError(json?.error || FALLBACK_ERROR)
  return json
}

// The ways alerts can arrive right now. Email and Telegram are off until Hermes has them set up.
export async function alertChannels(): Promise<{ email: boolean; telegram: boolean }> {
  const { status, json } = await call('/api/alerts/channels').catch(() => ({ status: 0, json: null }))
  return status === 200 && json?.success
    ? { email: !!json.email, telegram: !!json.telegram }
    : { email: false, telegram: false }
}

// ——— Email ———

/**
 * Hermes emails the address a link, and alerts start once it's opened, on any device. Again with the same token and
 * address, it sends the link again; a new address replaces the old one.
 */
export async function startEmail(
  token: string | null,
  address: string,
  lists: AlertLists,
): Promise<{ token: string; confirmed: boolean }> {
  const json = await write('/api/alerts/email/start', { token, email: address.trim(), ...body(lists) })
  if (typeof json.token !== 'string' || !TOKEN.test(json.token)) throw new AlertsError(FALLBACK_ERROR)
  return { token: json.token, confirmed: !!json.confirmed }
}

// Confirmed, waiting for the link, gone (stopped, or never confirmed within a day), or unknown (no answer)
export async function emailStatus(token: string): Promise<'confirmed' | 'waiting' | 'gone' | null> {
  const { status, json } = await call(`/api/alerts/email/${token}`).catch(() => ({ status: 0, json: null }))
  if (status === 404) return 'gone'
  return status === 200 && json?.success ? (json.confirmed ? 'confirmed' : 'waiting') : null
}

export async function saveEmailLists(token: string, lists: AlertLists): Promise<'saved' | 'gone'> {
  const { status, json } = await call('/api/alerts/email/save', { token, ...body(lists) })
  if (status === 404) return 'gone'
  if (status !== 200 || !json?.success) throw new AlertsError(json?.error || FALLBACK_ERROR)
  return 'saved'
}

// Hermes deletes the address
export async function stopEmail(token: string): Promise<void> {
  await write('/api/alerts/email/unsubscribe', { token })
}

// ——— Telegram ———

/**
 * A link that opens Tala in Telegram with this phone's token. With a token Hermes still has, the same link with new
 * lists.
 */
export async function startTelegram(
  token: string | null,
  lists: AlertLists,
): Promise<{ token: string; url: string; linked: boolean }> {
  const json = await write('/api/alerts/telegram', { token, ...body(lists) })
  if (typeof json.token !== 'string' || !TOKEN.test(json.token) || typeof json.url !== 'string') {
    throw new AlertsError(FALLBACK_ERROR)
  }
  return { token: json.token, url: json.url, linked: !!json.linked }
}

// Linked, waiting for Start in Telegram, gone (/stop sent, or never opened within a day), or unknown (no answer)
export async function telegramStatus(token: string): Promise<'linked' | 'waiting' | 'gone' | null> {
  const { status, json } = await call(`/api/alerts/telegram/${token}`).catch(() => ({ status: 0, json: null }))
  if (status === 404) return 'gone'
  return status === 200 && json?.success ? (json.linked ? 'linked' : 'waiting') : null
}

export async function saveTelegramLists(token: string, lists: AlertLists): Promise<'saved' | 'gone'> {
  const { status, json } = await call('/api/alerts/telegram/save', { token, ...body(lists) })
  if (status === 404) return 'gone'
  if (status !== 200 || !json?.success) throw new AlertsError(json?.error || FALLBACK_ERROR)
  return 'saved'
}

// Hermes deletes the link, and Tala tells the chat
export async function unlinkTelegram(token: string): Promise<void> {
  await write('/api/alerts/telegram/unlink', { token })
}
