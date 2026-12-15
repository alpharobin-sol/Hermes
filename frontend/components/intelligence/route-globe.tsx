"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { ActivityAPI, type GlobePool, type PoolLink, type RouteActivity } from "@/lib/api/intelligence-api"
import { change, countryName, DASH, share, sol, usd } from "@/lib/intelligence-format"
import { GlobeCanvas } from "./globe-canvas"
import type { GlobeTarget, Layer } from "./globe-view"

// A route's globe in its Details (owner's ask, 15 Dec 2026: "I want the globe to also exist inside of the app, when users
// click details"). A staking route with its own validators shows where its stake runs, country by country; every route
// shows the markets of the token it gives or takes, on the abstract globe. The full view is the Solana activity page.

const seen = new Map<string, { at: number; value: RouteActivity | null }>()
const KEEP_MS = 60_000

function useRouteActivity(id: string) {
  const [state, setState] = useState<{ id: string | null; data: RouteActivity | null }>({ id: null, data: null })
  useEffect(() => {
    const hit = seen.get(id)
    if (hit && Date.now() - hit.at < KEEP_MS) {
      setState({ id, data: hit.value })
      return
    }
    const controller = new AbortController()
    ActivityAPI.route(id, "7d", { signal: controller.signal })
      .catch(() => null)
      .then((data) => {
        if (controller.signal.aborted) return
        seen.set(id, { at: Date.now(), value: data })
        setState({ id, data })
      })
    return () => controller.abort()
  }, [id])
  return { loading: state.id !== id, data: state.id === id ? state.data : null }
}

// Fixed empties, so the globe isn't handed a new list on every render
const NO_POOLS: GlobePool[] = []
const NO_LINKS: PoolLink[] = []

export function RouteGlobe({ routeId, routeName }: { routeId: string; routeName: string }) {
  const { loading, data } = useRouteActivity(routeId)
  const stake = data?.stakeScope === "route" ? data.stake : null
  const markets = data?.markets ?? null
  const hasMarkets = Boolean(markets && markets.meta.status !== "unavailable" && markets.globe.pools.length > 0)
  const [picked, setPicked] = useState<Layer | null>(null)
  const layer: Layer = picked ?? (stake ? "stake" : "markets")
  const [selected, setSelected] = useState<GlobeTarget | null>(null)

  const stakeMap = useMemo(() => new Map((stake?.countries ?? []).map((c) => [c.code, c.share])), [stake])
  const dexOrder = useMemo(() => (markets?.dexes ?? []).map((d) => d.dexId), [markets])
  const dexNames = useMemo(() => new Map((markets?.dexes ?? []).map((d) => [d.dexId, d.dex])), [markets])

  if (loading) {
    return (
      <div className="px-4 pb-6 pt-3 @md:px-5 @2xl:px-6">
        <h3 className="text-lead font-semibold">Where it runs and trades</h3>
        <span aria-hidden="true" className="mt-4 block h-[300px] animate-pulse rounded-field bg-hairline" />
      </div>
    )
  }
  if (!data || (!stake && !hasMarkets)) return null

  const symbol = markets?.token.symbol ?? markets?.token.mint.slice(0, 4) ?? ""
  const showStake = layer === "stake" && stake
  const country = selected?.kind === "country" ? stake?.countries.find((c) => c.code === selected.code) : null
  const pool = selected?.kind === "pool" ? markets?.pools.find((p) => p.address === selected.address) : null
  const fullView = showStake ? `/intelligence?route=${encodeURIComponent(routeId)}` : `/intelligence?layer=markets&window=7d&asset=${markets?.token.mint ?? ""}`

  return (
    <div className="px-4 pb-6 pt-3 @md:px-5 @2xl:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lead font-semibold">{showStake ? `Where ${routeName}’s stake runs` : `Where ${symbol} trades`}</h3>
          <p className="mt-1 text-small text-muted-foreground">
            {showStake
              ? "Its validators’ stake by the country each server is hosted in."
              : "The pools Hermes tracks for it, by DEX and size. Abstract: not a map of places."}
          </p>
        </div>
        {stake && hasMarkets && (
          <div role="radiogroup" aria-label="Globe" className="segmented pill-28">
            {(["stake", "markets"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={layer === value}
                onClick={() => {
                  setPicked(value)
                  setSelected(null)
                }}
                className={cn("pill text-small font-medium transition-colors", layer === value ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                <span>{value === "stake" ? "Stake" : "Markets"}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="dark mt-4 overflow-hidden rounded-field bg-[#0c0605] text-foreground">
        <GlobeCanvas
          className="h-[300px] @lg:h-[340px] @2xl:h-[380px]"
          label={showStake ? `A globe of ${routeName}'s stake by country` : `An abstract globe of the pools Hermes tracks for ${symbol}`}
          layer={showStake ? "stake" : "markets"}
          stake={stakeMap}
          pools={markets?.globe.pools ?? NO_POOLS}
          links={markets?.globe.links ?? NO_LINKS}
          dexOrder={dexOrder}
          dexNames={dexNames}
          selected={selected}
          onSelect={setSelected}
          renderHover={(target) =>
            target.kind === "country" ? (
              <div>
                <p className="text-body font-semibold">{countryName(target.code)}</p>
                <p className="mt-2 text-title font-semibold tabular-nums text-ink">{share(stake?.countries.find((c) => c.code === target.code)?.share ?? null)}</p>
                <p className="text-small text-muted-foreground">of {routeName}’s stake</p>
              </div>
            ) : (
              <div>
                <p className="truncate text-body font-semibold">{markets?.pools.find((p) => p.address === target.address)?.name ?? markets?.globe.pools.find((p) => p.address === target.address)?.name ?? DASH}</p>
                <p className="mt-2 text-title font-semibold tabular-nums text-ink">{usd(markets?.globe.pools.find((p) => p.address === target.address)?.liquidityUsd)}</p>
                <p className="text-small text-muted-foreground">liquidity</p>
              </div>
            )
          }
        />
      </div>

      {showStake && stake ? (
        <dl className="mt-4 grid grid-cols-2 gap-3 @lg:grid-cols-4">
          <Cell label="Staked" value={sol(stake.totalStakeSol)} />
          <Cell label="Validators" value={String(stake.validators)} />
          <Cell label={country ? countryName(country.code) : "Largest country"} value={country ? share(country.share) : stake.countries[0] ? `${countryName(stake.countries[0].code)} ${share(stake.countries[0].share)}` : DASH} accent />
          <Cell label="Top 3 countries" value={share(stake.concentration.top3Share)} />
        </dl>
      ) : markets ? (
        <dl className="mt-4 grid grid-cols-2 gap-3 @lg:grid-cols-4">
          <Cell label={pool ? (pool.name ?? "Pool") : "Liquidity"} value={usd(pool ? pool.observed.liquidityUsd : markets.overview.liquidityUsd)} accent />
          <Cell label="Volume, 7 days" value={usd(pool ? pool.metrics.volumeUsd : markets.overview.volumeUsd)} />
          <Cell label="7-day change" value={change(pool ? pool.metrics.volumeChangePct : markets.overview.volumeChangePct)} />
          <Cell label="Pools and DEXs" value={`${markets.overview.pools} · ${markets.overview.dexes}`} />
        </dl>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-micro text-muted-foreground">
          {showStake ? (
            <>
              From Solana’s validator list.{" "}
              <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
                IP Geolocation by DB-IP
              </a>
            </>
          ) : (
            <>
              <a href={data.attribution.price.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
                Price data by CoinGecko
              </a>
              {" · "}
              <a href={data.attribution.onchain.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
                {data.attribution.onchain.text}
              </a>
            </>
          )}
        </p>
        <Link href={fullView} className="btn-soft pill-32 text-small">
          <span>Open Solana activity</span>
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  )
}

function Cell({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="min-w-0 rounded-field bg-plate px-3 py-2.5">
      <dt className="truncate text-small text-muted-foreground">{label}</dt>
      <dd className={cn("m-0 truncate text-body font-semibold tabular-nums", accent && "text-ink")}>{value}</dd>
    </div>
  )
}
