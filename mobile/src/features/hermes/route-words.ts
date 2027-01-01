import type { Route } from './api'
import { isTopRated, sharePercent } from './routes'

// The website's longer words for a route (frontend/lib/route-copy.ts and its route pages), where they differ from the
// app's shorter lines in routes.ts. Used in a route's Details on Home.

export const TOP_RATED_MIN_SCORE = 80

export const UNSCORED =
  'A route gets a score once every part has live data. Until then it shows with its TVL risk and stays out of Top rated.'

// Where the route stands against Top rated
export function ratedSentence(route: Route): string {
  if (!route.safety) return UNSCORED
  if (isTopRated(route)) return `It is top rated: ${TOP_RATED_MIN_SCORE} or more, and Hermes opens on routes like it.`
  return route.safety.score >= TOP_RATED_MIN_SCORE
    ? 'It scores 80 or more, but its reserve is nearly all borrowed, so it sits outside Top rated.'
    : `Top rated needs ${TOP_RATED_MIN_SCORE} or more, so Hermes shows it under All routes.`
}

// How easily money leaves today, with the site's longer words under the number
export function exitStat(route: Route): { value: string; label: string } | null {
  // Hastra's PRIME, though a lending route, leaves by a sale on Jupiter like a staking token
  if (route.category === 'liquid-staking' || route.protocol === 'hastra' || route.protocol === 'onre') {
    return typeof route.exitCost === 'number'
      ? { value: `${(route.exitCost * 100).toFixed(2)}%`, label: `lost selling back to ${route.token} today` }
      : null
  }
  if (typeof route.utilization !== 'number' && typeof route.withdrawable === 'number') {
    return { value: `${sharePercent(route.withdrawable)}%`, label: 'can be withdrawn right now' }
  }
  if (typeof route.utilization === 'number') {
    return { value: `${Math.min(100, Math.round(route.utilization * 100))}%`, label: 'of the reserve is borrowed' }
  }
  return null
}
