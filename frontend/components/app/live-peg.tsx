"use client"

import { useEffect, useRef, useState } from "react"
import { MarketDataAPI, type LivePeg } from "@/lib/api/market-data-api"
import { LiveDot } from "@/components/site/live-dot"
import { cn } from "@/lib/utils"
import { pegMarketFact } from "./coingecko-market"
import type { MarketFact } from "./market"

// A staking token's market price against its value, kept live while it is on screen. It starts from the price the page
// rendered with (CoinGecko's minute price), then asks the API every 5 seconds while the cell is in view and the tab is
// open. The API holds CoinGecko's price stream for the tokens people are watching (services/peg-stream.ts), so the
// answer is about 10 seconds old at most; until the stream has the token, or if it is paused, the minute price answers
// and the cell reads as before. Nothing is asked while the cell is off screen, so no one pays for a price no one sees.

const POLL_MS = 5_000

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" })

export function LivePegFact({ fact, routeId }: { fact: MarketFact; routeId: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState<LivePeg | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let inView = false
    let timer: ReturnType<typeof setInterval> | undefined
    let controller: AbortController | undefined
    const ask = async () => {
      controller?.abort()
      const mine = new AbortController()
      controller = mine
      try {
        const peg = await MarketDataAPI.live(routeId, { signal: mine.signal })
        if (!mine.signal.aborted) setLive(peg)
      } catch {
        // keep the last price: the next round asks again
      }
    }
    const start = () => {
      if (timer) return
      void ask()
      timer = setInterval(ask, POLL_MS)
    }
    const stop = () => {
      if (timer) clearInterval(timer)
      timer = undefined
      controller?.abort()
    }
    const update = () => (inView && document.visibilityState === "visible" ? start() : stop())
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      update()
    })
    observer.observe(el)
    document.addEventListener("visibilitychange", update)
    return () => {
      observer.disconnect()
      document.removeEventListener("visibilitychange", update)
      stop()
    }
  }, [routeId])

  const shown = live ? pegMarketFact(live, live.symbol) : fact
  const streaming = live?.source === "stream" && !live.marketStale
  return (
    <div ref={ref} className="flex min-w-0 flex-col gap-1 rounded-field bg-plate px-4 py-3">
      <dt className="flex items-center justify-between gap-2">
        <span className="label-caps text-micro">{shown.label}</span>
        {streaming && (
          <span className="flex items-center gap-1.5 text-micro font-semibold text-muted-foreground">
            <LiveDot />
            Live
          </span>
        )}
      </dt>
      <dd
        className={cn(
          "m-0 text-lead font-semibold tabular-nums",
          shown.tone === "critical" && "text-destructive",
          shown.tone === "warning" && "text-warning"
        )}
      >
        {shown.value}
      </dd>
      <dd className="m-0 text-small text-muted-foreground">{shown.note}</dd>
      {streaming && live?.marketAt && (
        <dd className="m-0 text-micro text-muted-foreground tabular-nums">CoinGecko&apos;s price stream, {clock(live.marketAt)}</dd>
      )}
    </div>
  )
}
