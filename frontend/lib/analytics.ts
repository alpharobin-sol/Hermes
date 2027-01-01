"use client"

import { readConsent } from "./consent"
import { getFullUrl } from "./api/yield-api"

/**
 * In-app events for the admin's intelligence pages (owner's call, 14 Dec 2026: keep addresses, with consent).
 *
 * What a visitor does in the app that tells Hermes how people choose a route: the token, the sort, the route they
 * open, the amount they type, the quotes they ask for, the dialogs they leave. Sent only after Accept All (the same
 * answer that turns on Cloudflare Web Analytics), with the connected wallet's address once there is one. Never a balance, a
 * signature, a key or anything typed but an amount. Transactions themselves are recorded by the API when it builds them
 * (a service record for every wallet), so none of this is needed for a deposit to work: tracking never throws, never
 * waits and never holds up a click.
 *
 * The API checks every event against its own list (backend/src/services/events.ts): an event or a field it doesn't
 * know is refused. Keep the two in step.
 */

export type Kind = "deposit" | "split" | "pay" | "withdraw" | "reroute"

export interface EventProps {
  wallet_connected: { walletApp?: string }
  wallet_disconnected: Record<string, never>
  visit_started: { referrer?: string; ref?: string; utmSource?: string; utmMedium?: string; utmCampaign?: string; landing: string }
  page_viewed: { page: "app" | "portfolio" | "settings" }
  opportunity_list_viewed: { token: string; view: "top_rated" | "all" | "match"; sort: "safety" | "apy" | "match" }
  opportunity_viewed: { route: string }
  protocol_detail_viewed: { route: string; part: "details" | "why" }
  asset_selected: { token: string }
  sort_changed: { sort: "safety" | "apy" | "match" }
  filter_applied: { filter: "view" | "horizon"; value: string }
  risk_preference_selected: { risk: string; horizon: string; liquidity: string }
  strategy_selected: { strategy: "single" | "split" | "pay_with"; parts?: number; pay?: string }
  amount_entered: { token: string; amount: number }
  quote_received: { token: string; amount: number; best?: string; quoted: number }
  quote_requested: { kind: Kind; route?: string }
  quote_rejected: { kind: Kind; route?: string }
  portfolio_viewed: { positions: number }
  alerts_enabled: { channel: "push" | "email" | "telegram"; scope: "route" | "positions"; route?: string }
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

const SESSION_KEY = "hermes.session"
const SESSION_IDLE_MS = 30 * 60 * 1000
const FLUSH_MS = 4000
const MAX_QUEUE = 50
const MAX_BATCH = 20

let wallet: string | null = null
let queue: Queued[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let listening = false

function allowed(): boolean {
  try {
    return readConsent()?.analytics === true
  } catch {
    return false
  }
}

function randomId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  }
}

// One id per tab while it is in use: a new one after 30 idle minutes, so a visit is a session
function sessionId(): string | null {
  try {
    const now = Date.now()
    const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null") as { id: string; last: number } | null
    const id = saved && now - saved.last < SESSION_IDLE_MS ? saved.id : randomId()
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ id, last: now }))
    return id
  } catch {
    return null
  }
}

function send(batch: Queued[]): void {
  try {
    // text/plain keeps it a simple request, so the browser sends no preflight and keepalive works as the tab closes
    void fetch(getFullUrl("/api/analytics/events"), {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ source: "web", version: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null, events: batch }),
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // Tracking never breaks the app
  }
}

function flush(): void {
  if (timer) clearTimeout(timer)
  timer = null
  while (queue.length > 0) send(queue.splice(0, MAX_BATCH))
}

function listen(): void {
  if (listening || typeof window === "undefined") return
  listening = true
  window.addEventListener("pagehide", flush)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush()
  })
}

/**
 * The connected wallet's address, or null once it disconnects. Set by the wallet provider.
 */
export function setAnalyticsWallet(address: string | null): void {
  wallet = address
}

/**
 * Record an in-app event, if the visitor accepted analytics. Never throws and never waits.
 */
export function track<K extends EventName>(name: K, props: EventProps[K]): void {
  try {
    if (typeof window === "undefined" || !allowed()) return
    listen()
    const clean: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(props)) {
      if (value !== undefined && value !== null && !(typeof value === "number" && !Number.isFinite(value))) clean[key] = value
    }
    queue.push({
      id: randomId(),
      name,
      v: 1,
      at: Date.now(),
      session: sessionId(),
      wallet,
      surface: window.location.pathname.slice(0, 80),
      props: clean,
    })
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE)
    if (!timer) timer = setTimeout(flush, FLUSH_MS)
  } catch {
    // Tracking never breaks the app
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Where a visit came from (29 Dec 2026). The first page of a visit is noted in memory only (nothing is stored before an
// answer), and sent once as visit_started when analytics is allowed: the referring site's domain alone (never its
// path), the ref and UTM tags, and the path the visit landed on (never the query or what follows #).

let firstTouch: EventProps["visit_started"] | null = null
let touchSent: string | null = null
const tag = (value: string | null) => (value ? value.trim().slice(0, 60).replace(/[^\w .+-]/g, "") || undefined : undefined)

export function noteFirstTouch(): void {
  if (typeof window === "undefined" || firstTouch) return
  try {
    const url = new URL(window.location.href)
    let referrer: string | undefined
    try {
      const host = document.referrer ? new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, "") : ""
      if (host && host !== url.hostname.replace(/^www\./, "")) referrer = host.slice(0, 80)
    } catch {
      referrer = undefined
    }
    firstTouch = {
      referrer,
      ref: tag(url.searchParams.get("ref"))?.replace(/ /g, ""),
      utmSource: tag(url.searchParams.get("utm_source")),
      utmMedium: tag(url.searchParams.get("utm_medium")),
      utmCampaign: tag(url.searchParams.get("utm_campaign")),
      landing: (url.pathname.replace(/[^\w./-]/g, "") || "/").slice(0, 120),
    }
  } catch {
    firstTouch = { landing: "/" }
  }
}

// Sends the visit's first page once per visit, if the visitor accepted analytics. Safe to call often.
export function sendFirstTouch(): void {
  try {
    if (!firstTouch || typeof window === "undefined" || !allowed()) return
    const session = sessionId()
    if (!session || touchSent === session) return
    touchSent = session
    track("visit_started", firstTouch)
  } catch {
    // Tracking never breaks the app
  }
}
