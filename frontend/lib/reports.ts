import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { routeLabel } from "@/lib/route-copy"

const percent = (n: number) => `${(n * 100).toFixed(2)}%`

// The weekly Solana yield report, worked out from Hermes's own rate history: one reading a day per route (each the
// median of its day), Monday to Sunday UTC. Nothing is typed in: a week is built from the readings Hermes kept, so it
// covers the weeks inside the history's 90 days, and a route with fewer than 4 days of readings in a week is left out.

const DAY = 24 * 60 * 60 * 1000
const MIN_DAYS = 4

export interface WeekRow {
  route: YieldRoute
  apy: number // the week's average of its daily APYs
  prevApy: number | null // the week before, for the move
  score: number | null // the week's median of its daily Safety Scores (each day's lowest)
  deposits: number | null // in the route's token, at the week's last reading
  days: number
}

export interface Week {
  start: string // YYYY-MM-DD, a Monday
  end: string // the Sunday
  rows: WeekRow[]
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10)

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}

function mondayOf(t: number): number {
  const d = new Date(t)
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  return midnight - ((d.getUTCDay() + 6) % 7) * DAY
}

// Every finished week the history covers, newest first. Throws when the routes can't be read, so Next keeps the last
// good page; a route whose history fails is left out of every week.
export async function loadWeeks(): Promise<Week[]> {
  const routes = await YieldAPI.getRoutes(undefined, { revalidate: 3600, signal: AbortSignal.timeout(10_000) })
  const histories = await Promise.all(
    routes.map((route) =>
      YieldAPI.getHistory(route.id, 90, { revalidate: 3600, signal: AbortSignal.timeout(10_000) })
        .then((history) => ({ route, points: history.points }))
        .catch(() => null)
    )
  )
  const thisMonday = mondayOf(Date.now())
  const weeks: Week[] = []
  for (let start = thisMonday - 7 * DAY; start > thisMonday - 14 * 7 * DAY; start -= 7 * DAY) {
    const rows: WeekRow[] = []
    for (const entry of histories) {
      if (!entry) continue
      const within = (from: number) => entry.points.filter((p) => { const t = Date.parse(p.at); return t >= from && t < from + 7 * DAY })
      const these = within(start)
      if (these.length < MIN_DAYS) continue
      const before = within(start - 7 * DAY)
      const avg = (ps: typeof these) => ps.reduce((sum, p) => sum + p.apy, 0) / ps.length
      const scores = these.map((p) => p.score).filter((s): s is number => typeof s === "number")
      rows.push({
        route: entry.route,
        apy: avg(these),
        prevApy: before.length >= MIN_DAYS ? avg(before) : null,
        score: median(scores),
        deposits: these[these.length - 1].deposits,
        days: these.length,
      })
    }
    if (rows.length === 0) break
    weeks.push({ start: day(start), end: day(start + 6 * DAY), rows })
  }
  return weeks
}

export function weekLabel(week: Week): string {
  const f = (s: string, year: boolean) =>
    new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" })
  return `${f(week.start, false)} to ${f(week.end, true)}`
}

// Top rated for the week: a median score of 80 or more
export const TOP_WEEK = 80

// The week in one line: the highest APY among routes that scored 80 or more all week, per token
export function headline(week: Week): string {
  const parts = ["SOL", "USDC"].flatMap((token) => {
    const top = week.rows.filter((r) => r.route.token === token && r.score !== null && r.score >= TOP_WEEK).sort((a, b) => b.apy - a.apy)[0]
    return top ? [`${token}: ${routeLabel(top.route)} ${percent(top.apy)}`] : []
  })
  return parts.length > 0 ? `Highest APY with a Safety Score of ${TOP_WEEK}+ · ${parts.join(" · ")}` : `No route held a Safety Score of ${TOP_WEEK}+ that week`
}

