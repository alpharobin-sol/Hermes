"use client"

import type { WhoHolds as Holders } from "@/lib/api/market-data-api"
import { LineChart, niceRange } from "@/components/charts/chart-kit"
import { signedPercent } from "./coingecko-market"

// Who holds a staking token: the largest 10 with CoinGecko's names for them, how much of the supply they keep, and how
// much sits in accounts no key controls (a pool, a vault, a lending reserve), which only their programs can move. Hermes
// reads each holder's account on chain to tell a program from a wallet. The holder count's last 30 days sit beside them.
// Shown on the route pages and in the app's picked route, when CoinGecko's top holders answer (its Analyst plan).

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`
const pct = (share: number) => `${(share * 100).toFixed(share < 0.001 ? 3 : 2)}%`

const KIND = { program: "Program", wallet: "Wallet" } as const

export function WhoHolds({
  holders,
  symbol,
  heading = "h3",
  className,
}: {
  holders: Holders
  symbol: string
  heading?: "h2" | "h3"
  className?: string
}) {
  const top = holders.top
  if (!top?.length) return null
  const Heading = heading
  const kept = top.reduce((sum, row) => sum + (row.share ?? 0), 0)
  const trend = holders.trend && holders.trend.points.length >= 5 ? holders.trend : null
  const range = trend ? niceRange(trend.points.map((p) => p.count)) : null

  return (
    <div className={`@container min-w-0 [--chart-1:#b5651d] dark:[--chart-1:#c98a3a]${className ? ` ${className}` : ""}`}>
      <Heading className="text-lead font-semibold">Who holds {symbol}</Heading>
      <p className="mt-1 text-small text-muted-foreground">
        {holders.count.toLocaleString("en-US")} wallets hold {symbol}
        {trend ? `, ${signedPercent(trend.change)} in ${trend.days} days` : ""}. The largest {top.length} keep {pct(kept)}
        {holders.programShare != null && holders.programShare > 0
          ? `, ${pct(holders.programShare)} of it in accounts no key controls: pools, vaults and lending reserves, which only their programs can move`
          : ""}
        .
      </p>
      <div className={`mt-4 grid grid-cols-1 gap-6 ${trend ? "@3xl:grid-cols-2" : ""}`}>
        {trend && range && (
          <div className="min-w-0">
            <LineChart
              data={trend.points.map((p) => ({ at: p.at, value: p.count }))}
              format={(v) => `${Math.round(v).toLocaleString("en-US")} holders`}
              axisFormat={(v) => (v >= 10_000 ? `${Math.round(v / 1000)}K` : Math.round(v).toLocaleString("en-US"))}
              height={180}
              min={range.min}
              max={range.max}
              label={`${symbol} holders each day over ${trend.days} days`}
              tag
              tagFormat={(v) => (v >= 10_000 ? `${(v / 1000).toFixed(1)}K` : Math.round(v).toLocaleString("en-US"))}
              area={false}
              tableHead={["Day", "Holders"]}
              when={day}
            />
          </div>
        )}
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full border-collapse text-small">
            <caption className="sr-only">The largest {top.length} holders of {symbol}</caption>
            <thead>
              <tr className="text-left">
                <th scope="col" className="label-caps pb-2 pr-3 text-micro font-semibold">
                  Holder
                </th>
                <th scope="col" className="label-caps pb-2 pr-3 text-micro font-semibold">
                  Kind
                </th>
                <th scope="col" className="label-caps pb-2 text-right text-micro font-semibold">
                  Share
                </th>
              </tr>
            </thead>
            <tbody>
              {top.map((row) => (
                <tr key={`${row.rank}-${row.owner}`} className="border-t border-hairline align-top">
                  <td className="py-2 pr-3">
                    <span className="mr-2 tabular-nums text-muted-foreground">{row.rank}</span>
                    <a
                      href={`https://solscan.io/account/${row.owner}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-words underline decoration-hairline underline-offset-2 hover:decoration-current"
                      title={row.owner}
                    >
                      {row.name ?? short(row.owner)}
                    </a>
                  </td>
                  <td className="py-2 pr-3 text-muted-foreground">{row.kind ? KIND[row.kind] : "—"}</td>
                  <td className="py-2 text-right tabular-nums">{row.share != null ? pct(row.share) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-micro text-muted-foreground">
            Names from CoinGecko. A program account has no private key, so it is a pool, a vault or a protocol, not a person. A
            wallet has a key: a person, a fund or an exchange.
          </p>
        </div>
      </div>
    </div>
  )
}
