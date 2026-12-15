import { cn } from "@/lib/utils"
import { DataPoweredBy } from "./coingecko-credit"
import type { MarketFact } from "./market"
import type { PegToken, RouteMarketData, StablePeg } from "@/lib/api/market-data-api"

// CoinGecko's market data beside a route, as plain facts with their source: for a staking token its market price
// against its value in its pool, its worst close in a year under its own earlier high (a floor on how far it traded
// under its value, since that value only rises), what holding it earned on the market and who holds it; for a USDC
// route, USDC against $1. No hooks, so the route pages render it on the server and the app's picked route on the client.

// "−0.16%": a true minus sign, two decimals
export function signedPercent(share: number | null): string {
  if (share === null || !Number.isFinite(share)) return "—"
  const pct = Math.abs(share) < 0.00005 ? 0 : share * 100
  return `${pct > 0 ? "+" : pct < 0 ? "−" : ""}${Math.abs(pct).toFixed(2)}%`
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })

const usdText = (value: number) =>
  value >= 1e6 ? `$${(value / 1e6).toFixed(2)}M` : `$${Math.round(value).toLocaleString("en-US")}`

const PEG_WATCH = -0.005
const PEG_BELOW = -0.01

function tone(gap: number | null): MarketFact["tone"] {
  if (gap === null) return undefined
  if (gap <= PEG_BELOW) return "critical"
  if (gap <= PEG_WATCH) return "warning"
  return undefined
}

// A staking token's market price against the SOL behind it. Shared with the live cell (live-peg.tsx), which redraws it
// from each answer of the API's price stream.
export function pegMarketFact(peg: PegToken, symbol: string): MarketFact {
  return peg.marketStale
    ? {
        label: "Market price",
        value: "Stale",
        note: `CoinGecko's last price is over 6 hours old: almost no one trades ${symbol} now, so Hermes doesn't judge it`,
      }
    : {
        label: "Market price",
        value: signedPercent(peg.gap),
        note:
          peg.market !== null && peg.value !== null
            ? `${peg.market.toFixed(4)} SOL on the market, ${peg.value.toFixed(4)} SOL behind it in its pool`
            : "Against the SOL behind it in its pool",
        tone: tone(peg.gap),
        live: { routeId: peg.id },
      }
}

export function coingeckoFacts(data: RouteMarketData, symbol: string): MarketFact[] {
  const facts: MarketFact[] = []
  const { peg, record, stable } = data

  if (peg) facts.push(pegMarketFact(peg, symbol))

  const year = record?.record
  if (year) {
    facts.push({
      label: "Worst close in a year",
      value: signedPercent(year.worstDip),
      note: `Under its own earlier high${year.worstAt ? `, on ${day(year.worstAt)}` : ""}. ${
        year.daysUnder1pct === 0
          ? "Never 1% or more under"
          : `${year.daysUnder1pct} ${year.daysUnder1pct === 1 ? "day" : "days"} 1% or more under`
      } since ${day(year.from)}`,
      tone: tone(year.worstDip),
    })
    if (year.earned) {
      facts.push({
        label: "Earned on the market",
        value: `${(year.earned.yearly * 100).toFixed(2)}% a year`,
        note: `${signedPercent(year.earned.change)} in SOL over ${year.earned.days} days, from ${year.pool.name} on ${year.pool.dex}${
          year.pool.thin ? ", a pool with few trades" : ""
        }`,
      })
    }
  }

  if (record?.holders) {
    const trend = record.holders.trend
    const change = trend ? `${signedPercent(trend.change)} in ${trend.days} days. ` : ""
    facts.push({
      label: "Holders",
      value: record.holders.count.toLocaleString("en-US"),
      note:
        record.holders.top10 !== null
          ? `${change}The largest 10 keep ${Math.round(record.holders.top10 * 100)}%, pools and exchanges among them`
          : `${change}Wallets holding it`,
    })
  }

  if (stable) {
    facts.push({
      label: `${stable.symbol} against $1`,
      value: stable.price !== null ? `$${stable.price.toFixed(4)}` : "—",
      note: `${signedPercent(stable.gap)} now. This route pays in ${stable.symbol}, and Hermes warns from 0.5% under`,
      tone: tone(stable.gap),
    })
    if (stable.worst90d) {
      facts.push({
        label: "Worst hour in 90 days",
        value: signedPercent(stable.worst90d.gap),
        note: `On ${day(stable.worst90d.at)}, from CoinGecko's hourly prices`,
        tone: tone(stable.worst90d.gap),
      })
    }
  }
  return facts
}

// A warning before a deposit into a route paid in a stablecoin trading under $1
export function stableWarningText(stable: StablePeg | null): string | null {
  if (!stable || stable.gap === null || stable.gap > PEG_WATCH) return null
  return `${stable.symbol} trades at $${stable.price?.toFixed(4)}, ${signedPercent(stable.gap).replace("−", "")} under $1 (CoinGecko). This route pays in ${stable.symbol}.`
}

// The credits CoinGecko's attribution guide asks for, next to the data: "Data powered by" beside CoinGecko's logo, and
// GeckoTerminal by name beside its onchain data
export function CoinGeckoCredits({
  data,
  className,
  size,
}: {
  data: RouteMarketData
  className?: string
  size?: "micro" | "small"
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1", className ?? "text-small text-muted-foreground")}>
      <DataPoweredBy url={data.attribution?.url} size={size} />
      {data.record?.record || data.record?.holders ? <GeckoTerminalCredit url={data.record.onchainAttribution.url} /> : null}
    </div>
  )
}

// "On-chain data provided by GeckoTerminal", the name linked to GeckoTerminal
export function GeckoTerminalCredit({ url }: { url: string }) {
  return (
    <span>
      On-chain data provided by{" "}
      <a href={url} target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-2">
        GeckoTerminal
      </a>
    </span>
  )
}
