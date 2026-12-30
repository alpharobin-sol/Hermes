import type { Route } from './api'

// The words and rules Hermes uses for a route, the same as the website's (frontend/lib/route-copy.ts, top-rated.ts and
// components/app/safety.tsx), so the app and the site never disagree.

// The tokens with a route on Hermes. USDT routes are off Hermes for now (the owner's call, 6 Dec 2026). JupUSD,
// Jupiter's stablecoin, has its Jupiter Lend route since 18 Dec 2026.
export const TOKENS = ['SOL', 'USDC', 'JupUSD'] as const
export type DepositToken = (typeof TOKENS)[number]

export const TOKEN_NAMES: Record<DepositToken, string> = { SOL: 'Solana', USDC: 'USD Coin', JupUSD: 'Jupiter USD' }

export const MINTS: Record<DepositToken, string> = {
  SOL: 'So11111111111111111111111111111111111111112',
  USDC: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  JupUSD: 'JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD',
}

export const DECIMALS: Record<DepositToken, number> = { SOL: 9, USDC: 6, JupUSD: 6 }

// The route type as shown: a lending route with a curator is a vault
export function typeLabel(route: Route): string {
  if (route.protocol === 'hastra') return 'Private credit'
  if (route.protocol === 'onre') return 'Reinsurance'
  if (route.protocol === 'perena') return 'Yield stablecoin'
  if (route.curator) return 'Lending vault'
  return route.category === 'lending' ? 'Lending' : 'Liquid staking'
}

// Top rated: a Safety Score of 80 or more and a reserve not nearly all borrowed. The API decides, since the line can
// move in the admin and a route can be kept out after an exploit.
export function isTopRated(route: Route): boolean {
  if (typeof route.topRated === 'boolean') return route.topRated
  return !!route.safety && route.safety.score >= 80 && route.risk === 'low'
}

export function routePaused(route: Route): boolean {
  return route.status === 'paused' || route.status === 'delisted'
}

// Safety Score then APY. Unscored routes go last.
export function compareRoutes(a: Route, b: Route): number {
  return (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy
}

export function safetyText(route: Route): string {
  return route.safety ? `Safety ${route.safety.score}` : 'Not scored'
}

export function bestApyRoute(routes: Route[]): Route | null {
  return routes.reduce<Route | null>((best, route) => (!best || route.apy > best.apy ? route : best), null)
}

// What people call the route: the staking token for liquid staking, the protocol and token for lending
export function routeLabel(route: Route): string {
  if (route.category === 'liquid-staking' && route.receipt) return route.receipt
  return route.name.toLowerCase().includes(route.token.toLowerCase()) ? route.name : `${route.name} ${route.token}`
}

// The route's page on the website, at the name people search for (frontend/lib/route-copy.ts routeSlug): /routes/jitosol,
// /routes/kamino-lend-usdc
export function routeSlug(route: Route): string {
  return routeLabel(route)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

// Above this share borrowed, a lending reserve may not have liquidity for withdrawals
export const HIGH_UTILIZATION = 0.95

export function exitTight(route: Route): boolean {
  if (typeof route.utilization === 'number') return route.utilization >= HIGH_UTILIZATION
  return typeof route.withdrawable === 'number' && route.withdrawable <= 1 - HIGH_UTILIZATION
}

// How easily money leaves today: the exit cost for a staking token, what can leave or what is borrowed for lending
export function exitStat(route: Route): { value: string; label: string } | null {
  if (route.category === 'liquid-staking') {
    return typeof route.exitCost === 'number'
      ? { value: `${(route.exitCost * 100).toFixed(2)}%`, label: 'Exit cost' }
      : null
  }
  if (typeof route.utilization !== 'number' && typeof route.withdrawable === 'number') {
    return { value: `${Math.round(route.withdrawable * 100)}%`, label: 'Can leave now' }
  }
  if (typeof route.utilization === 'number') {
    return { value: `${Math.min(100, Math.round(route.utilization * 100))}%`, label: 'Borrowed' }
  }
  return null
}

// A share as a percent, one decimal under 1% so 0.44% never reads as 0%
export function sharePercent(share: number): number {
  const percent = share * 100
  return percent > 0 && percent < 1 ? Math.round(percent * 10) / 10 : Math.round(percent)
}

// What a tight exit means for the route: lending waits on borrowers, Perena's vault on Perena bringing funds back
export function tightExitNote(route: Route): string {
  if (route.protocol === 'perena' && typeof route.withdrawable === 'number') {
    return `Only ${sharePercent(route.withdrawable)}% of what Perena's vault holds can be withdrawn right now. A larger withdrawal waits until Perena brings funds back.`
  }
  return 'Almost all of this reserve is borrowed right now, so a withdrawal may wait until borrowers repay.'
}

// A live warning worth showing before signing: a reserve nearly all borrowed or held back
export function liveWarning(route: Route): string | null {
  if (typeof route.utilization === 'number' && route.utilization >= HIGH_UTILIZATION) {
    return `${Math.min(100, Math.round(route.utilization * 100))}% of this reserve is borrowed, so a withdrawal may wait until borrowers repay.`
  }
  if (typeof route.withdrawable === 'number' && route.withdrawable <= 1 - HIGH_UTILIZATION) {
    if (route.protocol === 'perena') return tightExitNote(route)
    return `Only ${sharePercent(route.withdrawable)}% of it can be withdrawn right now, so a withdrawal may wait.`
  }
  return null
}

// A recent incident that lowered the score, in one line, or null
export function incidentNote(route: Route): string | null {
  return route.safety?.deductions?.find((d) => d.key === 'incident' && d.points < 0)?.detail ?? null
}

// Plain labels for new users: what a route type is, where its yield comes from and how you get out
export function explainRoute(route: Route): { what: string; yieldFrom: string; out: string } {
  if (route.protocol === 'perena') {
    return {
      what: "Your USDC goes into Perena's USD* vault at its share price, in one transaction. USD* stays in your wallet and is worth a little more USDC each day.",
      yieldFrom: 'Where Perena puts the USDC: delta-neutral positions on exchanges, lending and tokenized assets.',
      out: 'Withdraw from Portfolio: the vault pays USDC at its price, less a 0.05% fee. Only the USDC the vault holds itself can leave at once; past that, Perena has to bring funds back first.',
    }
  }
  if (route.protocol === 'onre') {
    return {
      what: 'Your USDC buys ONyc from OnRe at its NAV, in one transaction. ONyc stays in your wallet and is worth a little more USDC each day.',
      yieldFrom:
        'Premiums from reinsurance that OnRe, a reinsurer licensed in Bermuda, writes, and the return on the collateral held behind it.',
      out: 'Sell ONyc for USDC on Jupiter from Portfolio. OnRe also redeems ONyc for USDC on request.',
    }
  }
  if (route.protocol === 'hastra') {
    return {
      what: "Your USDC becomes wYLDS, one for one, and is staked in Hastra's PRIME pool in the same transaction. PRIME stays in your wallet and is worth a little more wYLDS each time Hastra posts a new price.",
      yieldFrom:
        'Interest on home equity lines of credit that Figure makes on its Provenance blockchain, paid into the pool as wYLDS.',
      out: 'Sell PRIME for USDC on Jupiter from Portfolio. Hastra also redeems PRIME for wYLDS at once, and wYLDS for USDC on request.',
    }
  }
  if (route.curator) {
    return {
      what: `A Kamino vault lends your ${route.token} across several Kamino reserves. ${route.curator} picks the reserves and how much goes to each. You hold vault shares, which grow as interest comes in.`,
      yieldFrom:
        "The interest borrowers pay in those reserves, less the vault's fee. It moves as they borrow more or less.",
      out: 'Withdraw from Portfolio whenever the reserves have room.',
    }
  }
  if (route.category === 'lending') {
    return {
      what: `You lend your ${route.token} to borrowers through ${route.name}. ${
        route.receipt
          ? `You get ${route.receipt}, which grows as interest comes in.`
          : 'It sits in your own account there.'
      }`,
      yieldFrom: 'The interest borrowers pay. It moves up and down as they borrow more or less.',
      out: 'Withdraw from Portfolio whenever the reserve has room.',
    }
  }
  const receipt = route.receipt ?? 'a staking token'
  return {
    what: `You swap SOL for ${receipt}. It stays in your wallet, and each ${receipt} is worth a little more SOL every few days.`,
    yieldFrom: "Solana's staking rewards, paid to the validators the protocol stakes with.",
    out: 'Swap back to SOL at the market price any time, from Portfolio.',
  }
}

export function whatCanGoWrong(route: Route): string {
  const incident = incidentNote(route)
  let base: string
  if (route.protocol === 'perena') {
    base =
      "USD*'s yield comes from positions Perena runs, much of them off chain on exchanges, which Hermes can't check: a loss there, or an exchange failing, could lower what USD* is worth. Only a small part of the vault can be withdrawn at once, so a large withdrawal may wait. Perena can pause its vault."
  } else if (route.protocol === 'onre') {
    base =
      "ONyc's yield comes from reinsurance off chain: a large insured loss, such as a major hurricane, could lower what ONyc is worth. Its collateral is held off chain, which Hermes can't check, and OnRe can pause its program. ONyc can trade below its NAV on Jupiter, and OnRe's own redemption waits on a request."
  } else if (route.protocol === 'hastra') {
    base =
      "PRIME's yield comes from home equity loans off chain: borrowers who don't repay, or a fault at Figure or on Provenance, could lower what PRIME is worth. Hastra's price comes from a Chainlink feed, and Hastra can pause the pool or freeze accounts. PRIME can trade below its value on Jupiter, and wYLDS back to USDC waits on Hastra."
  } else if (route.curator) {
    base = `Your ${route.token} is lent through Kamino reserves that ${route.curator} picks. A withdrawal waits when those reserves are mostly borrowed. A bug or bad debt in Kamino, or a poor pick by the curator, could lose funds.`
  } else if (route.category === 'lending') {
    base = `Your ${route.token} is lent to borrowers. A withdrawal waits when most of the reserve is borrowed. A bug or bad debt in ${route.name} could lose funds.${route.token === 'JupUSD' ? " JupUSD is Jupiter's stablecoin and can trade below $1, and the route pays you back in JupUSD." : ''}`
  } else {
    base = `${route.receipt ?? 'The token'} can trade below its SOL value for a while, and a bug in ${route.name}'s program could lose funds. You can swap back to SOL at the market price at any time.`
  }
  return incident ? `${incident} ${base}` : base
}

// Deposits in dollars, short: $2.10B, $412M, $19.4M, $84,210
export function usdShort(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`
  if (value >= 1e8) return `$${Math.round(value / 1e6)}M`
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`
  if (value >= 1e4) return `$${Math.round(value / 1e3)}K`
  return `$${Math.round(value).toLocaleString('en-US')}`
}

export function ordinal(n: number): string {
  const suffix =
    n % 10 === 1 && n % 100 !== 11
      ? 'st'
      : n % 10 === 2 && n % 100 !== 12
        ? 'nd'
        : n % 10 === 3 && n % 100 !== 13
          ? 'rd'
          : 'th'
  return `${n}${suffix}`
}

// The routes the app lists: deposits open in-app and not delisted, in the token's routes
export function listedRoutes(routes: Route[], token: DepositToken): Route[] {
  return routes.filter((r) => r.token === token && r.deposit !== null && r.status !== 'delisted').sort(compareRoutes)
}

// Hermes sets no cap on USDC deposits, so one can be large beside a small lending route. Its rate was read before the
// deposit, and a deposit of 10% or more of what the route holds can lower it. Lending in a stablecoin only: the amount
// is about its value in dollars, as `tvl` is.
export const LARGE_SHARE = 0.1

export function largeShareNote(route: Route, amount: number): string | null {
  if (route.category !== 'lending' || route.token === 'SOL' || !(route.tvl > 0) || !(amount > 0)) return null
  const share = amount / route.tvl
  if (share < LARGE_SHARE) return null
  const size =
    share >= 2
      ? `${Math.round(share)} times what`
      : share >= 1
        ? 'more than everything'
        : `${Math.round(share * 100)}% of what`
  return `This is ${size} ${route.name} holds today. A deposit this large can lower its rate once it lands.`
}
