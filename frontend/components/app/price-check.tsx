"use client"

import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"
import { MarketCheckAPI, type MarketPrice } from "@/lib/api/market-check-api"
import { DataPoweredBy, noteMarketSource } from "./coingecko-credit"

// The price check before every swap Hermes builds: what leaves the wallet and what lands, both valued at CoinGecko's
// prices. A swap within 0.5% of them is fair; from 0.5% under it says so, and from 1% under it warns. Fees aside.

export const PRICE_WATCH = -0.005
export const PRICE_WARN = -0.01

export interface PriceSide {
  mint: string
  symbol: string
  amount: number // UI units
}

// CoinGecko's prices, kept 30 seconds for the visit: a dialog's quote refreshes, the prices need not
const seen = new Map<string, { at: number; price: MarketPrice | null }>()
const KEEP_MS = 30_000

function usePrices(mints: string[]): { prices: Record<string, MarketPrice | null> | null } {
  const key = [...new Set(mints)].sort().join(",")
  const [state, setState] = useState<{ key: string; prices: Record<string, MarketPrice | null> } | null>(null)
  useEffect(() => {
    if (!key) return
    const wanted = key.split(",")
    const fresh = wanted.every((mint) => {
      const hit = seen.get(mint)
      return hit && Date.now() - hit.at < KEEP_MS
    })
    if (fresh) {
      setState({ key, prices: Object.fromEntries(wanted.map((mint) => [mint, seen.get(mint)!.price])) })
      return
    }
    const controller = new AbortController()
    MarketCheckAPI.prices(wanted, { signal: controller.signal })
      .then(({ prices, attribution }) => {
        noteMarketSource(attribution?.url)
        const at = Date.now()
        for (const mint of wanted) seen.set(mint, { at, price: prices[mint] ?? null })
        setState({ key, prices: Object.fromEntries(wanted.map((mint) => [mint, prices[mint] ?? null])) })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ key, prices: Object.fromEntries(wanted.map((mint) => [mint, null])) })
      })
    return () => controller.abort()
  }, [key])
  return { prices: state?.key === key ? state.prices : null }
}

/**
 * What lands against what leaves, at CoinGecko's prices: +0.10% is worth more, −0.62% worth less. Null when either
 * token has no live price (a jl token, a token no one trades now) or both are the same token.
 */
export function priceGap(from: PriceSide, to: PriceSide, prices: Record<string, MarketPrice | null>): number | null {
  if (from.mint === to.mint || !(from.amount > 0) || !(to.amount > 0)) return null
  const a = prices[from.mint]
  const b = prices[to.mint]
  if (!a || !b || a.stale || b.stale) return null
  const paid = from.amount * a.usd
  const got = to.amount * b.usd
  return paid > 0 ? got / paid - 1 : null
}

export function priceCheckText(gap: number): string {
  const pct = Math.abs(gap * 100).toFixed(2)
  if (gap > PRICE_WATCH && gap < -PRICE_WATCH) return `Within ${Math.max(0.01, Math.abs(gap * 100)).toFixed(2)}% of`
  return gap < 0 ? `${pct}% under` : `${pct}% over`
}

/**
 * A row in a dialog's details: "Price check   Within 0.08% of the market price", with "Data powered by" and CoinGecko's
 * logo right under the number, as CoinGecko's guide asks. Left out when the check can't be made.
 */
export function PriceCheck({ from, to }: { from: PriceSide | null; to: PriceSide | null }) {
  const { prices } = usePrices(from && to && from.mint !== to.mint ? [from.mint, to.mint] : [])
  if (!from || !to || !prices) return null
  const gap = priceGap(from, to, prices)
  if (gap === null) return null
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-muted-foreground">Price check</dt>
      <dd className="m-0 flex flex-col items-end gap-1 text-right">
        <span className={cn("font-medium", gap <= PRICE_WARN ? "text-destructive" : gap <= PRICE_WATCH && "text-warning")}>
          {priceCheckText(gap)} the market price
        </span>
        <DataPoweredBy className="text-micro text-muted-foreground" />
      </dd>
    </div>
  )
}
