import type { DepthPoint, MarketChange, YieldRoute } from "@/lib/api/yield-api"
import { routeLabel } from "@/lib/route-copy"
import { cn } from "@/lib/utils"
import { LivePegFact } from "./live-peg"

// A route's market today and the changes to its terms (Engine I, 7 Dec 2026): room left under a deposit limit, what
// borrowers may take against their collateral and where they are liquidated, the borrow limit, a withdrawal cap and
// the protocol's cut, read live by the API (services/market.ts). The backing check lives in the Safety Score's
// deductions, so it shows here only while a route has no score. Shared by the picked route on a laptop (client) and the
// route pages (server), so it holds no hooks.

// Drops trailing zeros after a decimal point: "1.50" reads 1.5, "200" stays 200
const trim = (text: string) => (text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text)

// 10M, 7.41M, 90K, 1,250: the same short amounts the API words its changes in
export function compactAmount(value: number): string {
  const abs = Math.abs(value)
  const short = (n: number) => trim(n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2))
  if (abs >= 1e9) return `${short(value / 1e9)}B`
  if (abs >= 1e6) return `${short(value / 1e6)}M`
  if (abs >= 1e4) return `${short(value / 1e3)}K`
  return value.toLocaleString("en-US", { maximumFractionDigits: abs >= 100 ? 0 : 2 })
}

const percent = (share: number) => `${trim((share * 100).toFixed(2))}%`

// The cap's period: "Per day. 1M SOL can still leave today."
const periodWord = (hours: number): string | null => (hours === 24 ? "day" : hours === 1 ? "hour" : hours === 168 ? "week" : null)

const BACKING_WORD = { ok: "Checked", waiting: "Waiting", short: "Short", loss: "Loss" } as const

export interface MarketFact {
  label: string
  value: string
  note: string
  tone?: "warning" | "critical"
  live?: { routeId: string } // a staking token's market price, kept live on screen (live-peg.tsx)
}

export function marketFacts(route: YieldRoute): MarketFact[] {
  const market = route.market
  if (!market) return []
  const { terms } = market
  const token = route.token
  const facts: MarketFact[] = []

  if (terms.depositLimit !== null && terms.depositRoom !== null) {
    const full = terms.depositRoom <= 0
    const near = !full && terms.depositRoom < terms.depositLimit * 0.05
    facts.push({
      label: "Room to deposit",
      value: full ? "Full" : `${compactAmount(terms.depositRoom)} ${token}`,
      note: full
        ? `At its ${compactAmount(terms.depositLimit)} ${token} limit: no deposits until some leave or the limit rises`
        : `Left under its ${compactAmount(terms.depositLimit)} ${token} deposit limit`,
      tone: full ? "critical" : near ? "warning" : undefined,
    })
  }

  if (terms.borrowers) {
    const { ltv, liquidation, collateral, against } = terms.borrowers
    const kinds = collateral === 1 ? "" : `, the highest of ${collateral} kinds of collateral`
    facts.push({
      label: "Borrowers' highest LTV",
      value: percent(ltv),
      note: `${against ? `Against ${against}${kinds}` : `Of ${collateral} kinds of collateral`}. Liquidated at ${percent(liquidation)}.`,
    })
  }

  if (terms.borrowLimit !== null) {
    facts.push({
      label: "Borrow limit",
      value: `${compactAmount(terms.borrowLimit)} ${token}`,
      note: "The most borrowers can take from it",
    })
  }

  if (terms.withdrawalCap) {
    const { capacity, left, hours } = terms.withdrawalCap
    facts.push({
      label: "Withdrawal cap",
      value: `${compactAmount(capacity)} ${token}`,
      note: periodWord(hours)
        ? `Per ${periodWord(hours)}. ${compactAmount(left)} ${token} can still leave ${periodWord(hours) === "day" ? "today" : `this ${periodWord(hours)}`}.`
        : `Per ${trim(hours.toFixed(1))} hours. ${compactAmount(left)} ${token} can still leave in this period.`,
      tone: left <= 0 ? "critical" : undefined,
    })
  }

  if (terms.fee) {
    const who = route.category === "liquid-staking" ? "Pool's cut" : route.curator ? "Vault's cut" : `${route.name}'s cut`
    facts.push({
      label: who,
      value: percent(terms.fee.share),
      note: terms.fee.of === "rewards" ? "Of the staking rewards, already out of the APY" : "Of the interest, already out of the APY",
    })
  }

  // With a score, the backing check is one of its deductions. Without one, it shows here.
  if (market.backing && !route.safety) {
    const { status, detail } = market.backing
    facts.push({
      label: "Backing",
      value: BACKING_WORD[status],
      note: detail,
      tone: status === "short" || status === "loss" ? "critical" : status === "waiting" ? "warning" : undefined,
    })
  }

  return facts
}

// Where the terms were read, for the line under them
export function marketSources(route: YieldRoute): string {
  const lower = (source: string) => source.replace(/^The /, "the ").replace(/, on chain/, " on chain")
  const all: string[] = []
  for (const source of [...(route.market?.sources ?? []), ...(!route.safety && route.market?.backing ? [route.market.backing.source] : [])]) {
    if (!all.includes(lower(source))) all.push(lower(source))
  }
  return all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}` : (all[0] ?? "")
}

export function MarketFacts({ facts, className }: { facts: MarketFact[]; className?: string }) {
  return (
    <dl className={cn("m-0 grid gap-2", className)}>
      {facts.map((fact) =>
        fact.live ? (
          <LivePegFact key={fact.label} fact={fact} routeId={fact.live.routeId} />
        ) : (
        <div key={fact.label} className="flex min-w-0 flex-col gap-1 rounded-field bg-plate px-4 py-3">
          <dt className="label-caps text-micro">{fact.label}</dt>
          <dd
            className={cn(
              "m-0 text-lead font-semibold tabular-nums",
              fact.tone === "critical" && "text-destructive",
              fact.tone === "warning" && "text-warning"
            )}
          >
            {fact.value}
          </dd>
          <dd className="m-0 text-small text-muted-foreground">{fact.note}</dd>
        </div>
        )
      )}
    </dl>
  )
}

const changeDay = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })

// The changes to a route's terms Hermes has recorded, newest first. null: the record can't be read right now.
export function MarketChanges({
  route,
  changes,
  since,
  className,
}: {
  route: YieldRoute
  changes: MarketChange[] | null
  since: string | null
  className?: string
}) {
  if (!changes) {
    return <p className={cn("rounded-field bg-plate px-4 py-3 text-small text-muted-foreground", className)}>The record of changes is unavailable right now.</p>
  }
  if (changes.length === 0) {
    const from = since && Date.now() - Date.parse(since) < 90 * 86_400_000 ? ` since Hermes began keeping them on ${changeDay(since)}` : " in the last 90 days"
    return (
      <p className={cn("rounded-field bg-plate px-4 py-3 text-small text-muted-foreground", className)}>
        No changes to {routeLabel(route)}&apos;s terms{from}.
      </p>
    )
  }
  return (
    <ol className={cn("m-0 flex list-none flex-col gap-2 p-0", className)}>
      {changes.map((change, index) => (
        <li key={`${change.at}-${change.label}-${index}`} className="flex min-w-0 flex-col gap-0.5 rounded-field bg-plate px-4 py-3">
          <span className="text-micro text-muted-foreground tabular-nums">{changeDay(change.at)}</span>
          <span className="text-small font-medium">{change.label}</span>
          <span className="text-small tabular-nums text-muted-foreground [overflow-wrap:anywhere]">
            {change.before} <span aria-label="to">→</span> <span className="text-foreground">{change.after}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

// ---------- Swap depth ----------

// The share a swap loses against the pool value: "0.04%", "<0.01%", "−0.02%" when the market pays more
function depthCost(point: DepthPoint | undefined): { text: string; tone?: "warning" | "critical" } {
  if (!point || point.cost === null) return { text: "No route", tone: "critical" }
  const cost = point.cost
  const abs = Math.abs(cost)
  const text = abs < 0.0001 ? "<0.01%" : `${cost < 0 ? "−" : ""}${trim((abs * 100).toFixed(2))}%`
  return { text, tone: cost >= 0.05 ? "critical" : cost >= 0.01 ? "warning" : undefined }
}

// The largest size that costs under 1% both ways, for the line over the table
export function depthSummary(route: YieldRoute): string | null {
  const depth = route.depth
  if (!depth) return null
  let largest: number | null = null
  for (const point of depth.in) {
    const out = depth.out.find((other) => other.size === point.size)
    if (point.cost !== null && out?.cost != null && point.cost < 0.01 && out.cost < 0.01) largest = point.size
    else break
  }
  const token = route.receipt ?? "the token"
  return largest === null
    ? `Even the smallest swap of ${token} costs 1% or more one way.`
    : `Under 1% both ways up to ${compactAmount(largest)} ${route.token} in or ${compactAmount(largest)} ${token} out.`
}

// What a Jupiter swap costs at each size, buying the token with SOL and selling it back, against its pool value
export function SwapDepth({ route, className }: { route: YieldRoute; className?: string }) {
  const depth = route.depth
  if (!depth) return null
  const token = route.receipt ?? "the token"
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="rounded-field bg-plate px-4 py-3">
        <table className="w-full border-collapse text-small tabular-nums">
          <caption className="sr-only">
            What a Jupiter swap of each size costs against {token}&apos;s value in its pool, buying with {route.token} and selling back to {route.token}
          </caption>
          <thead>
            <tr className="label-caps text-micro text-muted-foreground">
              <th scope="col" className="pb-1 text-left font-semibold">Size</th>
              <th scope="col" className="pb-1 text-right font-semibold">Buying</th>
              <th scope="col" className="pb-1 text-right font-semibold">Selling</th>
            </tr>
          </thead>
          <tbody>
            {depth.in.map((point) => {
              const buy = depthCost(point)
              const sell = depthCost(depth.out.find((other) => other.size === point.size))
              const tone = (t?: "warning" | "critical") => cn(t === "critical" && "text-destructive", t === "warning" && "text-warning")
              return (
                <tr key={point.size}>
                  <th scope="row" className="py-1 text-left font-medium">
                    {compactAmount(point.size)}
                  </th>
                  <td className={cn("py-1 text-right", tone(buy.tone))}>{buy.text}</td>
                  <td className={cn("py-1 text-right", tone(sell.tone))}>{sell.text}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-micro text-muted-foreground">
        Size is {route.token} paid when buying and {token} sold when selling. Each cost is what the swap loses against {token}&apos;s value in its
        pool, price impact and any discount together. Below zero: the market pays more than the pool.
      </p>
    </div>
  )
}

// ---------- Collateral (12 Dec 2026, after the Hylo exploit) ----------

// $65.1M, $88K, $1,250
const dollars = (value: number) => `$${compactAmount(value)}`

// A price as people read it: $0.998, $76.25, $47,846
function price(value: number): string {
  if (value >= 1000) return `$${Math.round(value).toLocaleString("en-US")}`
  if (value >= 10) return `$${value.toFixed(2)}`
  if (value >= 0.01) return `$${value.toFixed(3)}`
  // A meme token's price: two significant figures, never "$0.000"
  return `$${value.toLocaleString("en-US", { maximumSignificantDigits: 2 })}`
}

// How the protocol's price sits against the market's: "+0.02%", "−0.05%", "+29%"
function gap(protocolPrice: number, marketPrice: number): string {
  const diff = protocolPrice / marketPrice - 1
  const abs = Math.abs(diff)
  const text = abs < 0.0001 ? "0%" : abs >= 0.1 ? `${Math.round(abs * 100)}%` : `${trim((abs * 100).toFixed(2))}%`
  return abs < 0.0001 ? text : `${diff < 0 ? "−" : "+"}${text}`
}

// One line over the table: how much collateral, how many kinds, and what Hermes flags
export function collateralSummary(route: YieldRoute): string | null {
  const collateral = route.collateral
  if (!collateral) return null
  const flagged = collateral.items.filter((item) => item.flag).length
  const kinds = `${collateral.kinds} ${collateral.kinds === 1 ? "kind" : "kinds"}`
  return `${dollars(collateral.depositedUsd)} of collateral in ${kinds} may back loans of the ${route.token} ${route.name} lends.${
    flagged ? ` Hermes flags ${flagged === 1 ? "one" : flagged} of them.` : " None is off its price."
  }`
}

// What borrowers post against the reserve, how much of it, and its price on the market and at the protocol. Hylo lost
// 9.86M hyUSD on 11 Dec when it valued hyloSOL at a price the market didn't pay: a lending market that values
// collateral above the market can lend more than the collateral covers.
export function Collateral({ route, limit = 6, className }: { route: YieldRoute; limit?: number; className?: string }) {
  const collateral = route.collateral
  if (!collateral || collateral.items.length === 0) return null
  const shown = collateral.items.filter((item, index) => index < limit || item.flag)
  const largest = Math.min(limit, collateral.items.length)
  const flaggedBeyond = shown.length > largest
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="rounded-field bg-plate px-4 py-3">
        <table className="w-full border-collapse text-small tabular-nums">
          <caption className="sr-only">
            Collateral borrowers post where it can back loans of the {route.token} {route.name} lends, with its price on the market and at{" "}
            {collateral.protocol}
          </caption>
          <thead>
            <tr className="label-caps text-micro text-muted-foreground">
              <th scope="col" className="pb-1 text-left font-semibold">Token</th>
              <th scope="col" className="pb-1 text-right font-semibold">Posted</th>
              <th scope="col" className="pb-1 text-right font-semibold">Price</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => (
              <tr key={item.mint} className="align-top">
                <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                  <span className={cn(item.flag && "text-warning")}>{item.symbol}</span>
                  {item.flag && <span className="mt-0.5 block text-micro font-normal text-muted-foreground">{item.flag}</span>}
                </th>
                <td className="py-1.5 text-right">
                  {dollars(item.depositedUsd)}
                  <span className="block text-micro text-muted-foreground">
                    {item.share >= 1 ? `${trim(item.share.toFixed(1))}× the reserve` : `${percent(item.share)} of the reserve`}
                  </span>
                </td>
                <td className="py-1.5 pl-3 text-right">
                  {item.price !== null ? price(item.price) : "–"}
                  {item.price !== null && item.protocolPrice !== null && (
                    <span className={cn("block text-micro", item.flag && item.protocolPrice > item.price ? "text-warning" : "text-muted-foreground")}>
                      {collateral.protocol} {gap(item.protocolPrice, item.price)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-micro text-muted-foreground">
        {collateral.kinds > largest ? `The largest ${largest} of ${collateral.kinds}${flaggedBeyond ? ", and every one Hermes flags" : ""}. ` : ""}
        Posted is what borrowers hold where it can back these loans, at the market&apos;s price, against the {route.token} in the reserve.
        Price is the market&apos;s (Jupiter), and beside it how {collateral.protocol} values it. Hermes flags collateral well off its peg or valued above the market, and pauses new deposits when flagged
        collateral is a large share of the reserve.
      </p>
    </div>
  )
}
