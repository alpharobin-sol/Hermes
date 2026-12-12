import type { GlobalControls, JupiterStats, ManualIncident, RpcProbe, Stamped, Suspect, UsageDay, UsageTotals } from "./api"

// GET /api/admin/overview: read once by the shell for the sidebar's counts and the status card, and by the Overview
// page, so the two never disagree.

export interface OverviewRoute {
  id: string
  protocol: string
  name: string
  token: string
  stage: "live" | "beta" | null
  status: "live" | "paused" | "delisted"
  reason: string | null
  excludeTopRated: boolean
  incident: ManualIncident | null
  hasRate: boolean
  suspect: Suspect | null
  topRated: boolean
  score: number | null
  apy: number | null
}

export interface Overview {
  controls: Stamped<GlobalControls>
  routes: OverviewRoute[]
  usage: { totals: UsageTotals; days: UsageDay[] }
  // Distinct wallets (the Users page). Null when the count couldn't be read.
  wallets: { on: boolean; today: number; week: number; month: number; allTime: number; since: string | null } | null
  health: { failing: string[]; rpc: RpcProbe[]; jupiter: JupiterStats; history: { enabled: boolean; lastSnapshot: string | null } }
  // The watch now: routes it paused and every open sign, on routes and on staking tokens across Solana ("sol:<mint>")
  watch?: {
    holds: { routeId: string; kind: string; reason: string; until: string }[]
    signs: { subject: string; name: string; kind: string; title: string; hold: boolean }[]
  }
}

export interface Attention {
  key: string
  tone: "warning" | "critical"
  text: string
  to: string // the admin page that fixes it
}

// What needs someone now, worst first
export function attentionItems(data: Overview): Attention[] {
  const { routes, controls, health } = data
  const items: Attention[] = []
  if (controls.value.maintenance) items.push({ key: "maint", tone: "critical", text: "Maintenance is on: quotes and deposits are off", to: "/controls" })
  else if (controls.value.depositsPaused)
    items.push({ key: "pause", tone: "critical", text: `Every deposit is paused: ${controls.value.pauseReason ?? "no reason given"}`, to: "/controls" })
  for (const hold of data.watch?.holds ?? []) {
    const r = routes.find((route) => route.id === hold.routeId)
    items.push({ key: `w-${hold.routeId}`, tone: "critical", text: `${r ? `${r.name} ${r.token}` : hold.routeId}: deposits paused by the watch, ${hold.reason}`, to: "/intelligence" })
  }
  for (const sign of data.watch?.signs ?? []) {
    if (sign.hold && !sign.subject.startsWith("sol:")) continue
    const where = sign.subject.startsWith("sol:") ? `${sign.name}, across Solana` : sign.subject.startsWith("prog:") ? `${sign.name}, program` : sign.name
    items.push({ key: `g-${sign.subject}-${sign.kind}`, tone: "warning", text: `${where}: ${sign.title}`, to: "/intelligence" })
  }
  for (const probe of health.rpc) {
    if (!probe.ok && probe.error !== "Not set") items.push({ key: `rpc-${probe.name}`, tone: "critical", text: `${probe.name} isn't answering: ${probe.error}`, to: "/data" })
  }
  if (!health.history.enabled) items.push({ key: "db", tone: "critical", text: "Rate history isn't recording. Check DATABASE_URL", to: "/data" })
  for (const r of routes) {
    if (!r.stage) continue
    const name = `${r.name} ${r.token}`
    if (r.suspect) items.push({ key: `s-${r.id}`, tone: "critical", text: `${name}: rate hidden as suspect, ${r.suspect.why}`, to: "/data" })
    if (r.incident) items.push({ key: `i-${r.id}`, tone: "warning", text: `${name}: incident flagged, ${r.incident.note}`, to: "/safety" })
    if (r.status === "paused") items.push({ key: `p-${r.id}`, tone: "warning", text: `${name}: deposits paused, ${r.reason}`, to: "/routes" })
    if (r.status !== "delisted" && !r.hasRate) items.push({ key: `r-${r.id}`, tone: "warning", text: `${name}: no live rate, so it is off the site`, to: "/data" })
  }
  for (const name of health.failing) items.push({ key: `f-${name}`, tone: "warning", text: `Failing source: ${sourceName(name, routes)}`, to: "/data" })
  return items.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "critical" ? -1 : 1))
}

// "deposit history for project0-usdc" reads "deposit history for Project 0 USDC"
export function sourceName(name: string, routes: { id: string; name: string; token: string }[]): string {
  const match = / for ([a-z0-9-]+)$/.exec(name)
  const route = match ? routes.find((r) => r.id === match[1]) : null
  return route ? name.replace(/ for [a-z0-9-]+$/, ` for ${route.name} ${route.token}`) : name
}
