import { getFullUrl } from "./yield-api"

// GET /v1/health: whether Hermes is working right now, and its uptime from its own record (backend/src/services/uptime.ts)

export interface UptimeDay {
  day: string // YYYY-MM-DD, UTC
  api: number | null // share of the day's 5-minute slots the API ran
  rates: number | null // share of listed routes with a live rate over the day, a missed slot counting as none
  deposits: number | null // share of the day deposits were open, a missed slot counting as closed
  slots: number
  expected: number
}

export interface Uptime {
  since: string | null
  slotMinutes: number
  days: UptimeDay[]
  total: { api: number | null; rates: number | null; deposits: number | null; days: number }
}

export interface Health {
  status: "normal" | "degraded" | "paused"
  api: { up: boolean; startedAt: string }
  rates: { live: number; listed: number; missing: string[] }
  history: { recording: boolean; lastRecorded: string | null; behind: boolean }
  deposits: { open: boolean; maintenance: boolean; reason: string | null }
  banner: { level: "info" | "warning" | "critical"; message: string; link: string | null; linkLabel: string | null } | null
  uptime: Uptime | null
}

export type HealthRead =
  | { state: "ok"; health: Health; asOf: string; method: string }
  // the API answers, but not with its health (an older API, or the answer couldn't be read)
  | { state: "partial"; asOf: string }
  | { state: "down"; asOf: string }

// Tagged as the site's own read, so the admin's API page counts it apart from outside callers
const read = (path: string) =>
  fetch(getFullUrl(path), { headers: { "x-hermes-client": "site" }, next: { revalidate: 60 }, signal: AbortSignal.timeout(10_000) })

/** Read on the server, kept a minute. Never throws: a failure is what the page reports. */
export async function readHealth(): Promise<HealthRead> {
  const asOf = new Date().toISOString()
  try {
    const res = await read("/v1/health")
    if (res.ok) {
      const body = await res.json()
      if (body?.data?.status) return { state: "ok", health: body.data as Health, asOf: body.meta?.asOf ?? asOf, method: body.meta?.method ?? "" }
    }
  } catch {
    // tried again below on the plain health check
  }
  try {
    const res = await read("/health")
    return { state: res.ok ? "partial" : "down", asOf }
  } catch {
    return { state: "down", asOf }
  }
}
