"use client"

import { getFullUrl } from "@/lib/api/yield-api"

// The admin's session, kept in this tab only (sessionStorage): closing the tab signs out. The API stores only a hash
// of the token, and checks the admin's role on every request.

export type Role = "owner" | "operator" | "viewer"
export const RANK: Record<Role, number> = { viewer: 0, operator: 1, owner: 2 }
export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", operator: "Operator", viewer: "Read-only" }

export interface AdminSession {
  id: string
  email: string
  role: Role
  expiresAt: string
  token: string
}

const KEY = "hermes.admin.session"
const EVENT = "hermes-admin-session"

export function readSession(): AdminSession | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const session = JSON.parse(raw) as AdminSession
    if (!session.token || Date.parse(session.expiresAt) < Date.now()) return null
    return session
  } catch {
    return null
  }
}

export function writeSession(session: AdminSession | null) {
  try {
    if (session) sessionStorage.setItem(KEY, JSON.stringify(session))
    else sessionStorage.removeItem(KEY)
  } catch {
    // A private window without storage: the session lives until the page reloads
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: session }))
}

export function onSessionChange(handler: (session: AdminSession | null) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<AdminSession | null>).detail)
  window.addEventListener(EVENT, listener)
  return () => window.removeEventListener(EVENT, listener)
}

export class AdminApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export async function adminFetch<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const session = readSession()
  let res: Response
  try {
    res = await fetch(getFullUrl(`/api/admin${path}`), {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
      cache: "no-store",
    })
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error
    throw new AdminApiError("The API didn't answer. It may be asleep or down.", 0)
  }
  let json: { success?: boolean; data?: T; error?: string } | null = null
  try {
    json = await res.json()
  } catch {
    // An empty or HTML answer
  }
  if (res.status === 401 && session) writeSession(null)
  if (!res.ok || !json?.success) {
    // The API answers every admin path with "Route not found" while the admin is off
    const off = res.status === 404 && (!json?.error || json.error === "Route not found")
    const message = off
      ? "The admin is off on the API. Check ADMIN_EMAILS (email:owner) and ADMIN_SECRET (32 characters or more) on Render: its log names what is missing at startup."
      : json?.error || `Request failed (${res.status})`
    throw new AdminApiError(message, res.status)
  }
  return json.data as T
}

// A report from the admin API (Excel or CSV), saved as a file. The session goes in the Authorization header, so a
// plain link can't carry it: the file is fetched, then handed to the browser under the name the API gives. Answers
// that name and the number of rows.
export async function adminDownload(path: string, fallbackName: string): Promise<{ name: string; rows: number }> {
  const session = readSession()
  let res: Response
  try {
    res = await fetch(getFullUrl(`/api/admin${path}`), {
      headers: session ? { Authorization: `Bearer ${session.token}` } : {},
      cache: "no-store",
    })
  } catch {
    throw new AdminApiError("The API didn't answer. It may be asleep or down.", 0)
  }
  if (res.status === 401 && session) writeSession(null)
  if (!res.ok) {
    let message = `Download failed (${res.status})`
    try {
      const json = (await res.json()) as { error?: string }
      if (json?.error) message = json.error
    } catch {
      // Not JSON
    }
    throw new AdminApiError(message, res.status)
  }
  const named = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1]
  const name = named && /^[\w.-]+$/.test(named) ? named : fallbackName
  const blob = await res.blob()
  const rows = Number(res.headers.get("X-Rows"))
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return { name, rows: Number.isFinite(rows) ? rows : 0 }
}

// ---------- Shapes the admin API returns ----------

export type RouteStatus = "live" | "paused" | "delisted"

export interface ManualIncident {
  note: string
  link: string | null
  at: string
}

export interface RouteControl {
  status: RouteStatus
  reason: string | null
  excludeTopRated: boolean
  cap: number | null
  incident: ManualIncident | null
  trustRate: boolean
}

export interface Stamped<T> {
  value: T
  updatedAt: string | null
  updatedBy: string | null
}

export interface Banner {
  level: "info" | "warning" | "critical"
  message: string
  link: string | null
  linkLabel: string | null
}

export interface Scoring {
  topRatedMin: number
  moderateMin: number
  reserveRule: number
  weights: { size: number; trackRecord: number; outflows: number; exit: number }
  incident: { recentUnreturned: number; recentReturned: number; olderUnreturned: number }
  spreadMax: number
  manualIncident: number
}

export interface Outliers {
  enabled: boolean
  factor: number
  minJump: number
  ceiling: number
}

// Null: no cap
export type Caps = { SOL: number | null; USDC: number | null; USDT: number | null }

export interface GlobalControls {
  depositsPaused: boolean
  pauseReason: string | null
  maintenance: boolean
  maintenanceMessage: string | null
  banner: Banner | null
  betaCaps: Caps | null
  scoring: Scoring
  outliers: Outliers
}

export interface SafetyPart {
  key: string
  label: string
  points: number
  max: number
  detail: string
  source: string
}

export interface SafetyDeduction {
  key: string
  label: string
  points: number
  detail: string
  source: string
  link?: string
}

export interface PublicRoute {
  id: string
  name: string
  token: string
  apy: number
  tvl: number
  risk: "low" | "moderate" | "high"
  safety: { score: number; parts: SafetyPart[]; deductions?: SafetyDeduction[] } | null
  source: string
  apyWindow?: string | null
  updatedAt: string
  utilization?: number | null
  withdrawable?: number | null
  deposit: "live" | "beta" | null
  depositCap: number | null
  topRated: boolean
  market?: { backing: { status: "ok" | "waiting" | "short" | "loss"; detail: string; source: string } | null } | null
}

export interface Suspect {
  apy: number
  median: number | null
  why: string
  since: string
}

export interface AdminRoute {
  id: string
  protocol: string
  name: string
  category: string
  token: string
  receipt: string | null
  stage: "live" | "beta" | null
  control: Stamped<RouteControl>
  route: PublicRoute | null
  suspect: Suspect | null
  median: number | null
  rateAgeMs: number | null
  website: string | null
  source: string | null
  trackedSince: string | null
  incidentNames: string[]
  direct: string | null
}

export interface UsageDay {
  day: string
  kind: "deposit" | "split" | "withdraw" | "move" | "move-out" | "gift" | "claim"
  routeId: string
  fromRouteId: string
  token: string
  built: number
  signed: number
  confirmed: number
  failed: number
  volume: number
  volumeUsd: number
  priced: number
  nearCap: number
  largest: number
}

export interface UsageFailure {
  day: string
  kind: string
  routeId: string
  stage: "quote" | "build" | "simulation" | "refused"
  reason: string
  count: number
}

export interface UsageTotals {
  volumeUsd: number
  confirmed: number
  since: string | null
}

export interface SourceHealth {
  name: string
  ttlMs: number
  maxStaleMs: number
  lastSuccessAt: number | null
  lastFailureAt: number | null
  lastError: string | null
  successes: number
  failures: number
}

export interface RpcProbe {
  name: string
  host: string | null
  ok: boolean
  latencyMs: number | null
  slot: number | null
  error: string | null
}

export interface JupiterStats {
  ok: number
  limited: number
  failed: number
  lastOkAt: number | null
  lastErrorAt: number | null
  lastError: string | null
  queue: {
    active: number
    waiting: number
    // Swap API V2's queue: calls started in the last minute against the key's budget (null: no budget)
    swap?: { lastMinute: number; perMinute: number | null; background: number }
  }
}

export interface AuditRow {
  id: number
  at: string
  actor: string
  role: string | null
  action: string
  target: string | null
  before: unknown
  after: unknown
  ip: string | null
  hash: string
}

// GET /api/admin/users: distinct wallets, from sketches that keep no wallet (backend services/wallets.ts)
export type WalletAction = "connected" | "portfolio" | "built" | "deposited" | "withdrew" | "rerouted"

export interface WalletStats {
  on: boolean // false while the API has no ADMIN_SECRET or database
  since: string | null // the first day counted
  today: number
  week: number // the last 7 days, today included
  month: number // the last 30 days
  stickiness: number | null // the average day's active wallets over 30 days, as a share of the month's
  allTime: { active: number; actions: Record<WalletAction, number>; landed: number }
  range: {
    days: number
    active: number
    landed: number // wallets with a deposit, withdrawal or Reroute that landed
    actions: { action: WalletAction; wallets: number; times: number; first: number }[]
  }
  days: { day: string; active: number; new: number; times: number }[]
  weeks: { from: string; to: string; active: number; new: number; back: number | null; before: number | null }[]
}

// GET /api/admin/android: installs of Hermes for Android (backend services/android-installs.ts)
export interface AndroidStats {
  on: boolean // false while the API has no ADMIN_SECRET or database
  since: string | null // the first install counted
  installs: { total: number; today: number; range: number; active7: number; active30: number }
  versions: { version: string; installs: number; active30: number }[]
  days: { day: string; installs: number; phones: number }[] // phones: an estimate, every version
  phonesToday: number
  github: { version: string; downloads: number; publishedAt: string }[] | null // null when GitHub didn't answer
}

// GET /api/admin/android/transactions: what the app built, landed and failed (backend services/android-transactions.ts)
export interface AndroidTransactions {
  on: boolean
  since: string | null // the first transaction recorded from the app
  totals: {
    built: number
    signed: number
    landed: number
    failed: number // on chain, or never landed
    waiting: number
    refused: number // never built
    stopped: number // built, stopped before the chain
    declined: number
    successRate: number | null
    wallets: number
  }
  days: { day: string; built: number; signed: number; landed: number; failed: number }[]
  money: { depositUsd: number; withdrawalUsd: number; rerouteUsd: number; netUsd: number }
  allTime: { depositUsd: number; withdrawalUsd: number; netUsd: number; wallets: number }
  tokens: { token: string; deposited: number; withdrawn: number; net: number; netUsd: number }[]
  reasons: { at: "refused" | "sending" | "chain"; result: string; cause: string; reason: string; count: number }[]
  routes: { routeId: string; built: number; landed: number; failed: number; refused: number; stopped: number }[]
}

// The route inflows count as value routed: a deposit, a split's part, a Reroute's deposit
export const INFLOW_KINDS = new Set(["deposit", "split", "move"])
