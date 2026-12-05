import { INFLOW_KINDS, type UsageDay } from "./api"
import { lastDays, shortDay } from "./format"
import type { Column } from "@/components/admin/charts"

export const PROTOCOL_LABEL: Record<string, string> = {
  blazestake: "BlazeStake",
  sanctum: "Sanctum",
  jito: "Jito",
  jupiter: "Jupiter",
  marinade: "Marinade",
  helius: "Helius",
  drift: "Drift",
  jpool: "JPool",
  bybit: "Bybit",
  binance: "Binance",
  project0: "Project 0",
  "jupiter-lend": "Jupiter Lend",
  kamino: "Kamino",
}

export const protocolLabel = (id: string) => PROTOCOL_LABEL[id] ?? id

const inflow = (row: UsageDay) => INFLOW_KINDS.has(row.kind)

// Value routed into protocols per day, every day in the range (zero where nothing landed)
export function valuePerDay(rows: UsageDay[], days: number): Column[] {
  const byDay = new Map<string, number>()
  for (const row of rows) if (inflow(row)) byDay.set(row.day, (byDay.get(row.day) ?? 0) + row.volumeUsd)
  return lastDays(days).map((day) => ({ key: day, label: shortDay(day), title: shortDay(day), value: byDay.get(day) ?? 0 }))
}

// Value routed per protocol (Titan's volume by venue)
export function valueByProtocol(rows: UsageDay[], protocolOf: (routeId: string) => string | undefined) {
  const by = new Map<string, { usd: number; confirmed: number }>()
  for (const row of rows) {
    if (!inflow(row)) continue
    const protocol = protocolOf(row.routeId) ?? row.routeId
    const entry = by.get(protocol) ?? { usd: 0, confirmed: 0 }
    entry.usd += row.volumeUsd
    entry.confirmed += row.confirmed
    by.set(protocol, entry)
  }
  return [...by.entries()].map(([protocol, value]) => ({ protocol, ...value }))
}

export function funnel(rows: UsageDay[]) {
  const total = { built: 0, signed: 0, confirmed: 0, failed: 0 }
  for (const row of rows) {
    if (row.kind === "move-out") continue // the withdrawal half of a Reroute: its deposit half counts the move
    total.built += row.built
    total.signed += row.signed
    total.confirmed += row.confirmed
    total.failed += row.failed
  }
  return total
}

export interface RouteUsage {
  routeId: string
  token: string
  built: number
  signed: number
  confirmed: number
  failed: number
  volume: number
  volumeUsd: number
  nearCap: number
  largest: number
  withdrawn: number
}

export function byRoute(rows: UsageDay[]): RouteUsage[] {
  const by = new Map<string, RouteUsage>()
  for (const row of rows) {
    if (row.kind === "move-out") continue
    const entry =
      by.get(row.routeId) ??
      ({ routeId: row.routeId, token: row.token, built: 0, signed: 0, confirmed: 0, failed: 0, volume: 0, volumeUsd: 0, nearCap: 0, largest: 0, withdrawn: 0 } as RouteUsage)
    entry.built += row.built
    entry.signed += row.signed
    entry.failed += row.failed
    if (row.kind === "withdraw") {
      entry.withdrawn += row.volume
    } else {
      entry.confirmed += row.confirmed
      entry.volume += row.volume
      entry.volumeUsd += row.volumeUsd
      entry.nearCap += row.nearCap
      entry.largest = Math.max(entry.largest, row.largest)
    }
    by.set(row.routeId, entry)
  }
  return [...by.values()].sort((a, b) => b.volumeUsd - a.volumeUsd || b.built - a.built)
}
