"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { AlertCircle, ArrowRight } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, routePaused } from "@/lib/top-rated"
import { HORIZONS, HorizonToggle, type Horizon } from "@/components/app/live-quotes"
import { AmountField } from "@/components/app/compare/query-bar"
import { RouteColumnHeads, RouteLinkRow } from "@/components/app/compare/route-list"
import { projectedNet, useNow } from "@/components/app/compare/figures"
import { saveAmount } from "@/components/app/compare/compare-url"
import { BASE_TOKENS } from "@/components/app/tokens"

// The landing page's comparison: no wallet, an amount, a horizon, and the top rated routes for the token with what
// each would leave after costs. The rows are Compare's own. A row opens Compare on that route with the same amount.
// There's no live swap quote here, so a staking route's entry is taken at its rate; Compare quotes it live.

const SHOWN = 5
const DEFAULT_AMOUNT: Record<string, string> = { SOL: "10", USDC: "1000", JupUSD: "1000" }

const bySafety = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy

export function HomeCompare({ routes }: { routes: YieldRoute[] | null }) {
  const tokens = useMemo(() => BASE_TOKENS.filter((token) => routes?.some((route) => route.token === token.symbol)), [routes])
  const [symbol, setSymbol] = useState(tokens[0]?.symbol ?? "SOL")
  const [amounts, setAmounts] = useState<Record<string, string>>(DEFAULT_AMOUNT)
  const [horizon, setHorizon] = useState<Horizon>("1y")
  const now = useNow()

  const token = tokens.find((t) => t.symbol === symbol) ?? BASE_TOKENS[0]
  const amountText = amounts[symbol] ?? ""
  const amount = Number(amountText)
  const invalid = amountText !== "" && !(amount > 0)
  const horizonLong = HORIZONS.find((h) => h.value === horizon)!.long

  const forToken = (routes ?? []).filter((route) => route.token === symbol && !routePaused(route))
  const shown = forToken.filter(isTopRated).sort(bySafety).slice(0, SHOWN)
  const nets = shown.map((route) => projectedNet(route, amount, undefined, horizon))
  // The tag goes to the most left after costs among the rows shown, as in Compare
  const values = nets.map((net) => (net.kind === "amount" ? net.value : net.kind === "rate" ? net.share : null))
  const best = Math.max(...values.map((value) => value ?? -Infinity))
  const bestIndex = Number.isFinite(best) ? values.indexOf(best) : -1

  const onAmount = (value: string) => {
    if (/^\d*\.?\d*$/.test(value)) setAmounts((prev) => ({ ...prev, [symbol]: value }))
  }
  // Compare opens with the same amount: it reads it back from this tab's session
  const keepAmount = () => {
    if (amount > 0) saveAmount(symbol, amountText)
  }

  return (
    <section aria-labelledby="compare-title" className="panel @container overflow-hidden shadow-plaque">
      <div className="flex flex-col gap-5 border-b border-hairline p-4 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex flex-col gap-1">
            <h2 id="compare-title" className="text-title font-semibold">
              Compare without a wallet
            </h2>
            <p className="text-small text-muted-foreground">Top rated routes, with what each would leave after costs.</p>
          </div>
          {tokens.length > 1 && (
            <div role="radiogroup" aria-label="Token" className="segmented pill-36">
              {tokens.map((option) => (
                <button
                  key={option.symbol}
                  type="button"
                  role="radio"
                  aria-checked={option.symbol === symbol}
                  onClick={() => setSymbol(option.symbol)}
                  className={cn(
                    "pill pill-32 gap-2 text-small font-semibold transition-colors",
                    option.symbol === symbol ? "bg-card text-foreground dark:bg-secondary" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={option.icon} alt="" width={16} height={16} className="size-4 rounded-full" />
                  {option.symbol}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="grid gap-4 @2xl:grid-cols-[minmax(0,1fr)_auto] @2xl:items-start @2xl:gap-6">
          <AmountField
            id="home-amount"
            label="Amount"
            amount={amountText}
            onAmount={onAmount}
            invalid={invalid}
            tokenSlot={<span className="shrink-0 text-body font-semibold text-muted-foreground">{token.symbol}</span>}
            balanceOf={token}
            isConnected={false}
            balanceKnown={false}
            onQuickAmount={() => {}}
            isQuickActive={() => false}
          />
          <div className="flex flex-col gap-2">
            <span className="label-caps flex min-h-6 items-baseline">Held for</span>
            <HorizonToggle value={horizon} onChange={setHorizon} />
            <span className="text-small text-muted-foreground">At today&apos;s rates. Rates move.</span>
          </div>
        </div>
      </div>

      {routes === null ? (
        <p role="status" className="m-0 flex items-start gap-2.5 p-4 text-body text-muted-foreground md:p-6">
          <AlertCircle className="mt-1 size-4 shrink-0 text-warning" aria-hidden="true" />
          <span>
            Live rates are unavailable right now, so no figures are shown. No figure here is a zero.{" "}
            <Link href="/app" className="font-medium text-teal underline underline-offset-2">
              Try Compare
            </Link>{" "}
            in a minute.
          </span>
        </p>
      ) : shown.length === 0 ? (
        <p className="m-0 p-4 text-body text-muted-foreground md:p-6">No top rated {symbol} routes right now.</p>
      ) : (
        <div>
          <RouteColumnHeads amount={amount > 0 ? amount : 0} horizonLong={horizonLong} className="pe-9 md:pe-10" />
          {shown.map((route, index) => (
            <RouteLinkRow
              key={route.id}
              route={route}
              href={`/app?token=${symbol}&route=${encodeURIComponent(route.id)}${horizon === "1y" ? "" : `&horizon=${horizon}`}`}
              tag={index === bestIndex ? "Best quote" : null}
              net={nets[index]}
              horizon={horizon}
              now={now}
              entryNote=", before entry quote"
              onOpen={keepAmount}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-hairline bg-plate px-4 py-3 md:px-6">
        <p className="m-0 max-w-[620px] text-small text-muted-foreground">
          Today&apos;s APY over {horizonLong}, with today&apos;s exit cost taken off. Compare adds a live entry quote for your
          amount and the full review before you sign.
        </p>
        {routes !== null && (
          <Link href={`/app?token=${symbol}&view=all`} onClick={keepAmount} className="inline-flex items-center gap-1.5 text-body font-semibold hover:text-teal">
            All {forToken.length} {symbol} routes
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </div>
    </section>
  )
}
