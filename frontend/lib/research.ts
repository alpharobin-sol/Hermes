import data from "@/lib/research-data.json"

// The numbers behind the blog's research: Hermes's own public readings of ten routes, one a day, from 23 October to
// 31 December 2026 (lib/research-data.json; the same rows as a CSV at RESEARCH_CSV). Frozen, so a paper's figures never
// move under its words. Three days, 1 to 3 December, have no reading.

export const RESEARCH_CSV = "/research/solana-yields-2026-q4.csv"

export interface ResearchRoute {
  id: string
  name: string
  token: string
  kind: string
  apy: (number | null)[] // percent
  deposits: (number | null)[] // in the route's token
  score: (number | null)[] // the day's lowest
}

export const ROUTES: ResearchRoute[] = data.routes
const DAY = 86_400_000
export const DAYS = Array.from({ length: ROUTES[0].apy.length }, (_, i) => new Date(Date.parse(`${data.from}T00:00:00Z`) + i * DAY).toISOString().slice(0, 10))

export const researchRoute = (id: string) => ROUTES.find((r) => r.id === id)!
export const STAKING = ROUTES.filter((r) => r.kind === "staking")
export const LENDING = ROUTES.filter((r) => r.kind === "lending")
export const USDC_LENDING = LENDING.filter((r) => r.token === "USDC")

export function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b)
  const m = v.length >> 1
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

export const readings = (values: (number | null)[]) => values.filter((v): v is number => v !== null)

// How far each rate had moved `gap` days later, in points, for every pair of days that both have a reading
export function changes(routes: ResearchRoute[], gap: number): number[] {
  return routes.flatMap((r) => r.apy.flatMap((v, i) => (v !== null && r.apy[i + gap] != null ? [Math.abs(r.apy[i + gap]! - v)] : [])))
}

export const shareWithin = (moves: number[], points: number) => moves.filter((m) => m <= points).length / moves.length

// Every day a route's deposits fell by `share` or more against the day before, with the rate on both days
export function outflowDays(routes: ResearchRoute[], share = 0.05) {
  return routes
    .flatMap((r) =>
      r.deposits.flatMap((now, i) => {
        const before = i > 0 ? r.deposits[i - 1] : null
        if (now === null || before === null || now / before - 1 > -share) return []
        return [{ day: DAYS[i], route: r, fell: now / before - 1, from: r.apy[i - 1]!, to: r.apy[i]! }]
      })
    )
    .sort((a, b) => a.day.localeCompare(b.day) || a.fell - b.fell)
}

// How a day's change in deposits goes with the same day's change in the rate: -1 opposite, 0 nothing, 1 together
export function depositsAgainstRate(r: ResearchRoute): number {
  const pairs: [number, number][] = []
  for (let i = 1; i < DAYS.length; i++) {
    const [d0, d1, a0, a1] = [r.deposits[i - 1], r.deposits[i], r.apy[i - 1], r.apy[i]]
    if (d0 !== null && d1 !== null && a0 !== null && a1 !== null) pairs.push([d1 / d0 - 1, a1 - a0])
  }
  const mean = (k: 0 | 1) => pairs.reduce((s, p) => s + p[k], 0) / pairs.length
  const [mx, my] = [mean(0), mean(1)]
  const sum = (f: (p: [number, number]) => number) => pairs.reduce((s, p) => s + f(p), 0)
  return sum((p) => (p[0] - mx) * (p[1] - my)) / Math.sqrt(sum((p) => (p[0] - mx) ** 2) * sum((p) => (p[1] - my) ** 2))
}

// A day without a reading earns the last rate read
const filled = (r: ResearchRoute, from: number) => {
  let last = 0
  return r.apy.slice(from).map((v) => (last = v ?? last))
}
const grow = (apy: number) => (1 + apy / 100) ** (1 / 365)

// What holding one route from `from` to the last day earned, in percent
export const hold = (r: ResearchRoute, from = 0) => (filled(r, from).reduce((v, apy) => v * grow(apy), 1) - 1) * 100

// What moving to the highest rate earned: every `every` days it looks at the day before's rates and moves to the top
// one, paying `cost` (a share of the balance) each time
export function chase(routes: ResearchRoute[], every: number, cost: number, from = 0) {
  const rates = routes.map((r) => filled(r, from))
  const top = (i: number) => rates.reduce((best, r, k) => (r[i] > rates[best][i] ? k : best), 0)
  let at = top(0)
  let value = 1
  let moves = 0
  for (let i = 0; i < rates[0].length; i++) {
    if (i > 0 && i % every === 0 && top(i - 1) !== at) {
      at = top(i - 1)
      value *= 1 - cost
      moves++
    }
    value *= grow(rates[at][i])
  }
  return { earned: (value - 1) * 100, moves }
}
