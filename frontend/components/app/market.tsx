import type { MarketChange, YieldRoute } from "@/lib/api/yield-api"
import { routeLabel } from "@/lib/route-copy"
import { cn } from "@/lib/utils"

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
    const who = route.category === "liquid-staking" ? "Pool's cut" : route.curator ? "Vault's cut" : `${route.protocol}'s cut`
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
      {facts.map((fact) => (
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
      ))}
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
