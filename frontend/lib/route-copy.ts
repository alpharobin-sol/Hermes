import type { YieldRoute } from "@/lib/api/yield-api"

// The words Hermes uses for a route, in one place so the app and the route pages say the same thing.
// Kept outside client components so the server can render them too.

export const CATEGORY_LABELS: Record<YieldRoute["category"], string> = {
  "liquid-staking": "Liquid staking",
  lending: "Lending",
}

// The route type as shown: a lending route with a curator is a vault
export function typeLabel(route: YieldRoute): string {
  if (route.protocol === "hastra") return "Private credit"
  if (route.protocol === "onre") return "Reinsurance"
  if (route.protocol === "perena") return "Yield stablecoin"
  return route.curator ? "Lending vault" : CATEGORY_LABELS[route.category]
}

// Above this share borrowed, a lending reserve may not have liquidity for withdrawals
export const HIGH_UTILIZATION = 0.95

export function borrowedPercent(route: YieldRoute): number | null {
  return typeof route.utilization === "number" ? Math.min(100, Math.round(route.utilization * 100)) : null
}

// Lending sources that report what can leave right now instead of what is borrowed (Jupiter Lend, vaults)
export function withdrawablePercent(route: YieldRoute): number | null {
  if (typeof route.utilization === "number" || typeof route.withdrawable !== "number") return null
  // Under 1%, one decimal, so 0.44% never reads as 0%
  const percent = route.withdrawable * 100
  return percent > 0 && percent < 1 ? Math.round(percent * 10) / 10 : Math.round(percent)
}

// What a tight exit means for the route: lending waits on borrowers, Perena's vault on Perena bringing funds back
export function tightExitNote(route: YieldRoute): string {
  if (route.protocol === "perena") {
    const share = withdrawablePercent(route)
    return `Only ${share ?? "a small part"}${share !== null ? "%" : ""} of what Perena's vault holds can be withdrawn right now. A larger withdrawal waits until Perena brings funds back.`
  }
  return "Almost all of this reserve is borrowed right now, so a withdrawal may wait until borrowers repay."
}

// Little can be withdrawn right now: 95% or more of the reserve is borrowed or held back
export function exitTight(route: YieldRoute): boolean {
  if (typeof route.utilization === "number") return route.utilization >= HIGH_UTILIZATION
  return typeof route.withdrawable === "number" && route.withdrawable <= 1 - HIGH_UTILIZATION
}

// What the minute watch sees on a route, in one line: a hold on new deposits, or a sign it is watching
export function watchNote(route: YieldRoute): { text: string; tone: "critical" | "warning" } | null {
  const watch = route.watch
  if (!watch) return null
  if (watch.depositsPaused && watch.reason) {
    return { text: `Hermes paused new deposits into ${route.name}: ${watch.reason.replace(/\.$/, "")}. Withdrawals stay open.`, tone: "critical" }
  }
  const event = watch.events[0]
  return event ? { text: `${event.title}. Hermes is watching it.`, tone: "warning" } : null
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "")
  } catch {
    return url
  }
}

// Where a route's APY and TVL come from, in words: "the chain", "Kamino"
export const sourceName = (route: YieldRoute) => (route.source === "On-chain" ? "the chain" : route.source)

// The window an APY measured from past values covers, the one the protocol's own app shows: " over the last 10 epochs"
// An APY as a percentage, two decimals: "6.54%"
export const percent = (apy: number) => `${(apy * 100).toFixed(2)}%`

export const apyWindowText = (route: YieldRoute) => (route.apyWindow ? ` over ${route.apyWindow}` : "")

// The day a vault's reward runs out at today's pace: "11 Jan 2027"
export const rewardEnds = (route: YieldRoute) =>
  route.reward ? new Date(route.reward.endsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : ""

// Under a vault's APY when part of it is a reward: "7.30% of it a reward until 11 Jan 2027"
export const rewardShort = (route: YieldRoute) =>
  route.reward ? `${(route.reward.apy * 100).toFixed(2)}% of it a reward until ${rewardEnds(route)}` : ""

// A vault's own reward, when part of its APY is one: " Of it, 7.30% is a reward Nysa pays into the vault, enough until
// 11 Jan 2027 at today's pace." Empty when there is none.
export function rewardNote(route: YieldRoute): string {
  if (!route.reward) return ""
  const who = route.curator ?? "the vault's curator"
  return ` Of it, ${(route.reward.apy * 100).toFixed(2)}% is a reward ${who} pays into the vault, enough until ${rewardEnds(route)} at today's pace.`
}

// Plain labels for new users: what a route type is, where its yield comes from and how you get out
export function explainRoute(route: YieldRoute): { what: string; yieldFrom: string; out: string } {
  if (route.protocol === "perena") {
    return {
      what: "Your USDC goes into Perena's USD* vault at its share price, in one transaction. USD* stays in your wallet and is worth a little more USDC each day.",
      yieldFrom: "Where Perena puts the USDC: delta-neutral positions on exchanges, lending and tokenized assets.",
      out: "Withdraw from Portfolio: the vault pays USDC at its price, less a 0.05% fee. Only the USDC the vault holds itself can leave at once; past that, Perena has to bring funds back first.",
    }
  }
  if (route.protocol === "onre") {
    return {
      what: 'Your USDC buys ONyc from OnRe at its NAV, in one transaction. ONyc stays in your wallet and is worth a little more USDC each day.',
      yieldFrom: 'Premiums from reinsurance that OnRe, a reinsurer licensed in Bermuda, writes, and the return on the collateral held behind it.',
      out: 'Sell ONyc for USDC on Jupiter from Portfolio. OnRe also redeems ONyc for USDC on request.',
    }
  }
  if (route.protocol === "hastra") {
    return {
      what: "Your USDC becomes wYLDS, one for one, and is staked in Hastra's PRIME pool in the same transaction. PRIME stays in your wallet and is worth a little more wYLDS each time Hastra posts a new price.",
      yieldFrom: "Interest on home equity lines of credit that Figure makes on its Provenance blockchain, paid into the pool as wYLDS.",
      out: "Sell PRIME for USDC on Jupiter from your Portfolio. Hastra also redeems PRIME for wYLDS at once, and wYLDS for USDC on request.",
    }
  }
  if (route.curator) {
    return {
      what: `A Kamino vault lends your ${route.token} across several Kamino reserves. ${route.curator} picks the reserves and how much goes to each. You hold vault shares, which grow as interest comes in.`,
      yieldFrom: route.reward
        ? `The interest borrowers pay in those reserves, less the vault's fee, and for now a reward ${route.curator} pays into the vault, enough until ${rewardEnds(route)} at today's pace. The interest moves as they borrow more or less.`
        : "The interest borrowers pay in those reserves, less the vault's fee. It moves as they borrow more or less.",
      out: `Withdraw from your Portfolio or at ${hostOf(route.website)} whenever the reserves have room.`,
    }
  }
  if (route.category === "lending") {
    return {
      what: `You lend your ${route.token} to borrowers through ${route.name}. ${
        route.receipt ? `You get ${route.receipt}, which grows as interest comes in.` : "It sits in your own account there."
      }`,
      yieldFrom: "The interest borrowers pay. It moves up and down as they borrow more or less.",
      out: `Withdraw at ${hostOf(route.website)} whenever the reserve has room.`,
    }
  }
  const receipt = route.receipt ?? "a staking token"
  return {
    what: `You swap SOL for ${receipt}. It stays in your wallet, and each ${receipt} is worth a little more SOL every few days.`,
    yieldFrom: "Solana's staking rewards, paid to the validators the protocol stakes with.",
    out: "Swap back to SOL at the market price any time.",
  }
}

// A plain line on how the route can lose money and how to get out, from what Hermes knows about it now
export function whatCanGoWrong(route: YieldRoute): string {
  // A recent incident that lowered the score leads the line
  const incident = incidentNote(route)
  return (incident ? `${incident} ` : "") + baseRisk(route)
}

// A recent incident that lowered the route's score, in one line ("Drift Trade, Apr 2026: $295M taken. Not returned."),
// or null. The deposit dialog shows it before signing; the rest of what can go wrong lives on the route page and in Docs.
export function incidentNote(route: YieldRoute): string | null {
  return route.safety?.deductions?.find((deduction) => deduction.key === "incident" && deduction.points < 0)?.detail ?? null
}

function baseRisk(route: YieldRoute): string {
  if (route.protocol === "perena") {
    return "USD*'s yield comes from positions Perena runs, much of them off chain on exchanges, which Hermes can't check: a loss there, or an exchange failing, could lower what USD* is worth. Only a small part of the vault can be withdrawn at once, so a large withdrawal may wait. Perena can pause its vault."
  }
  if (route.protocol === "onre") {
    return "ONyc's yield comes from reinsurance off chain: a large insured loss, such as a major hurricane, could lower what ONyc is worth. Its collateral is held off chain, which Hermes can't check, and OnRe can pause its program. ONyc can trade below its NAV on Jupiter, and OnRe's own redemption waits on a request."
  }
  if (route.protocol === "hastra") {
    return "PRIME's yield comes from home equity loans off chain: borrowers who don't repay, or a fault at Figure or on Provenance, could lower what PRIME is worth. Hastra's price comes from a Chainlink feed, and Hastra can pause the pool or freeze accounts. PRIME can trade below its value on Jupiter, and wYLDS back to USDC waits on Hastra."
  }
  if (route.curator) {
    const now = typeof route.withdrawable === "number" ? ` Right now ${Math.round(route.withdrawable * 100)}% of it can leave.` : ""
    return `Your ${route.token} is lent through Kamino reserves that ${route.curator} picks. A withdrawal waits when those reserves are mostly borrowed.${now} A bug or bad debt in Kamino, or a poor pick by the curator, could lose funds.`
  }
  if (route.category === "lending") {
    const now = typeof route.withdrawable === "number" ? ` Right now ${Math.round(route.withdrawable * 100)}% of it can leave.` : ""
    // JupUSD is Jupiter's own stablecoin: the route pays back in it, so its price against $1 is a risk of its own
    const peg = route.token === "JupUSD" ? " JupUSD is Jupiter's stablecoin and can trade below $1, and the route pays you back in JupUSD." : ""
    return `Your ${route.token} is lent to borrowers. A withdrawal waits when most of the reserve is borrowed.${now} A bug or bad debt in ${route.name} could lose funds.${peg}`
  }
  return `${route.receipt ?? "The token"} can trade below its SOL value for a while, and a bug in ${route.name}'s program could lose funds. You can swap back to SOL at the market price at any time.`
}

// What people search for: the staking token for liquid staking ("JitoSOL"), the protocol and token for lending
// ("Kamino Lend USDC"), the vault's own name when it already says the token ("Steakhouse USDC")
export function routeLabel(route: YieldRoute): string {
  if (route.category === "liquid-staking" && route.receipt) return route.receipt
  // A route named for its token already: "Hastra PRIME"
  if (route.receipt && route.name.includes(route.receipt)) return route.name
  return route.name.toLowerCase().includes(route.token.toLowerCase()) ? route.name : `${route.name} ${route.token}`
}

// The route page's address: /routes/jitosol, /routes/kamino-lend-usdc
export function routeSlug(route: YieldRoute): string {
  return routeLabel(route)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
}

export const routePath = (route: YieldRoute) => `/routes/${routeSlug(route)}`

// A route's mark in its medallion. Two letters, so routes that share a first letter (Jito, JPool, Jupiter) don't look
// alike: the capitals of a name made of parts (JPool JP, Jupiter Lend JL, Project 0 P0), otherwise its first two
// letters (Jito Ji, Bybit By). A token in capitals, like USDC in Steakhouse USDC, isn't part of the mark.
export function routeMark(name: string): string {
  const words = name.split(/\s+/).filter((word) => word && (/\d/.test(word) || word !== word.toUpperCase()))
  const capitals = words.flatMap((word) => word.match(/[A-Z0-9]/g) ?? [])
  return capitals.length >= 2 ? capitals.slice(0, 2).join("") : (words[0] ?? name).slice(0, 2)
}

// Deposits in dollars, short: $2.10B, $412M, $19.4M, $84,210
export function usd(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`
  if (value >= 1e8) return `$${Math.round(value / 1e6)}M`
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`
  return `$${Math.round(value).toLocaleString("en-US")}`
}

// How easily money leaves today: the exit cost for a staking token, what can leave or what is borrowed for lending
export function exitStat(route: YieldRoute): { value: string; label: string } | null {
  // Hastra's PRIME, though a lending route, leaves by a sale on Jupiter like a staking token
  if (route.category === "liquid-staking" || route.protocol === "hastra" || route.protocol === "onre") {
    return typeof route.exitCost === "number"
      ? { value: `${(route.exitCost * 100).toFixed(2)}%`, label: `lost selling back to ${route.token} today` }
      : null
  }
  const withdrawable = withdrawablePercent(route)
  if (withdrawable !== null) return { value: `${withdrawable}%`, label: "can be withdrawn right now" }
  const borrowed = borrowedPercent(route)
  if (borrowed !== null) return { value: `${borrowed}%`, label: "of the reserve is borrowed" }
  return null
}

// 1st, 2nd, 3rd, 4th: a route's rank among its token's routes
export function ordinal(n: number): string {
  const suffix = n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"
  return `${n}${suffix}`
}

// Hermes sets no cap on USDC deposits, so one can be large beside a small lending route. Its rate was read before the
// deposit, and a deposit of 10% or more of what the route holds can lower it. Lending in a stablecoin only: the amount
// is about its value in dollars, as `tvl` is.
export const LARGE_SHARE = 0.1

export function largeShareNote(route: YieldRoute, amount: number): string | null {
  if (route.category !== "lending" || route.token === "SOL" || !(route.tvl > 0) || !(amount > 0)) return null
  const share = amount / route.tvl
  if (share < LARGE_SHARE) return null
  const size =
    share >= 2 ? `${Math.round(share)} times what` : share >= 1 ? "more than everything" : `${Math.round(share * 100)}% of what`
  return `This is ${size} ${route.name} holds today. A deposit this large can lower its rate once it lands.`
}
