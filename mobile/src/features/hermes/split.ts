import type { Route } from './api'
import { compareRoutes, DECIMALS, isTopRated, routePaused, type DepositToken } from './routes'

// TOP RATED SPLIT, as on the website: one deposit spread evenly across the two or three highest-scoring top rated
// routes for the token, in the app's order (Safety Score, then APY). Each part is an ordinary deposit that Hermes
// builds and simulates. The wallet signs every part in one approval and sends them, so nothing passes through Hermes.
// While in beta the whole split stays within one deposit's cap. The API checks all of it again before it builds.

export type SplitSize = 2 | 3

// The lowest Safety Score a split takes when a token has fewer than two top rated routes
export const SPLIT_FALLBACK_MIN = 60

// The routes a split can go into, in the app's default order: top rated ones when the token has two or more, else
// the best-scoring routes from 60 up that aren't high risk (as on the website)
export function splitCandidates(routes: Route[]): Route[] {
  const open = routes.filter((route) => route.deposit !== null && !routePaused(route))
  const top = open.filter(isTopRated)
  if (top.length >= 2) return top.sort(compareRoutes)
  return open
    .filter((route) => !!route.safety && route.safety.score >= SPLIT_FALLBACK_MIN && route.risk !== 'high')
    .sort(compareRoutes)
}

export function splitTopRated(routes: Route[]): boolean {
  return routes.length > 0 && routes.every(isTopRated)
}

// Even parts in the token's smallest unit, the last taking what rounding leaves, so the parts add up to exactly what
// was typed. Empty when the amount isn't a number or is too small to cut.
export function splitAmounts(amount: string, parts: number, token: DepositToken): string[] {
  const decimals = DECIMALS[token]
  const clean = amount.replace(/,/g, '').trim()
  if (!/^\d*\.?\d*$/.test(clean) || !/\d/.test(clean)) return []
  const [whole, fraction = ''] = clean.split('.')
  const scale = 10 ** decimals
  const units = Number(whole || '0') * scale + Number((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0')
  if (!(units > 0) || !Number.isSafeInteger(units)) return []
  const each = Math.floor(units / parts)
  if (each <= 0) return []
  const toUi = (value: number) => {
    const digits = String(value).padStart(decimals + 1, '0')
    const frac = digits.slice(-decimals).replace(/0+$/, '')
    return frac ? `${digits.slice(0, -decimals)}.${frac}` : digits.slice(0, -decimals)
  }
  return Array.from({ length: parts }, (_, i) => toUi(i === parts - 1 ? units - each * (parts - 1) : each))
}

// SOL the split keeps back: every part counted as a first deposit, added up. The API counts it more closely (a
// temporary wrapped SOL account is closed before the next part opens one), so what the app allows the API takes.
export function splitReserve(routes: Route[]): number {
  return Math.ceil(routes.reduce((sum, route) => sum + (route.solReserveFirst ?? route.solReserve ?? 0), 0) * 1e4) / 1e4
}

// The whole split's beta cap: one deposit's, the smallest among its routes
export function splitCap(routes: Route[]): number | null {
  const caps = routes
    .map((route) => (route.deposit === 'beta' ? route.depositCap : null))
    .filter((cap): cap is number => cap != null)
  return caps.length > 0 ? Math.min(...caps) : null
}
