"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ArrowUpRight, ChevronDown, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { LineChart } from "@/components/charts/chart-kit"
import { StatusChip } from "@/components/ui/status-chip"
import { LiveDot } from "@/components/site/live-dot"
import {
  ACTIVITY_WINDOWS,
  ActivityAPI,
  type ActivityWindow,
  type Dashboard,
  type GlobePool,
  type PoolLink,
  type PoolRow,
  type StakeAnswer,
  type StakeGeography,
} from "@/lib/api/intelligence-api"
import { ago, change, count, countryName, DASH, day, price, share, shortAddress, sol, usd, when, WINDOW_LABEL } from "@/lib/intelligence-format"
import { DataPoweredBy } from "@/components/app/coingecko-credit"
import { GlobeCanvas } from "./globe-canvas"
import type { GlobeTarget, Layer } from "./globe-view"

// The Solana activity page's explorer: the globe in its stage with the panels around it, then the stake table and the
// market sections, all on one state (layer, window, DEX, token, route, selection) kept in the address so a view can be
// shared. Every figure comes from the API; the page only draws and sorts what it was given.

export interface ExplorerInitial {
  layer: Layer
  window: ActivityWindow
  dex: string | null
  asset: string | null
  route: string | null
}

const POOL_TABS = [
  { key: "liquidity", label: "Deepest" },
  { key: "volume", label: "Most traded" },
  { key: "growth", label: "Fastest growing" },
  { key: "new", label: "New" },
] as const
type PoolTab = (typeof POOL_TABS)[number]["key"]

// Fixed empties, so a globe with nothing to draw yet isn't handed a new list on every render
const NO_POOLS: GlobePool[] = []
const NO_LINKS: PoolLink[] = []

function Segmented<T extends string>({ label, value, options, onChange, size = "pill-32" }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; size?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("segmented", size)}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn("pill text-small font-medium transition-colors", active ? "bg-card text-foreground dark:bg-secondary" : "text-muted-foreground hover:text-foreground")}
          >
            <span>{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <label className="relative inline-flex min-w-0">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 min-w-0 max-w-[200px] cursor-pointer appearance-none truncate rounded-full border-0 bg-secondary py-0 pl-3.5 pr-8 text-small font-medium text-foreground transition-colors hover:bg-hairline"
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    </label>
  )
}

/** A row in a detail panel: what it is, its value, and who supplied it (CoinGecko) or worked it out (Hermes) */
function Fact({ label, value, by, strong }: { label: string; value: ReactNode; by?: "CoinGecko" | "Hermes" | "Solana"; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="min-w-0 text-small text-muted-foreground">
        {label}
        {by && <span className="label-caps ml-1.5 text-muted-foreground/70">{by}</span>}
      </dt>
      <dd className={cn("shrink-0 text-right tabular-nums", strong ? "text-body font-semibold" : "text-small")}>{value}</dd>
    </div>
  )
}

function Rank({ rank }: { rank: number }) {
  return (
    <span className={cn("grid size-7 shrink-0 place-items-center rounded-full text-micro font-semibold tabular-nums", rank === 1 ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground")}>
      #{rank}
    </span>
  )
}

// A still field of stars behind the globe, drawn in CSS so it costs nothing and never moves
const STARS = {
  backgroundImage: [
    "radial-gradient(1px 1px at 12% 18%, rgba(255,236,204,0.55), transparent)",
    "radial-gradient(1px 1px at 78% 12%, rgba(255,236,204,0.45), transparent)",
    "radial-gradient(1px 1px at 34% 72%, rgba(255,236,204,0.4), transparent)",
    "radial-gradient(1px 1px at 88% 64%, rgba(255,236,204,0.5), transparent)",
    "radial-gradient(1px 1px at 56% 38%, rgba(255,236,204,0.3), transparent)",
    "radial-gradient(1.5px 1.5px at 22% 48%, rgba(190,240,238,0.5), transparent)",
    "radial-gradient(1px 1px at 66% 86%, rgba(255,236,204,0.35), transparent)",
    "radial-gradient(1px 1px at 8% 82%, rgba(255,236,204,0.3), transparent)",
    "radial-gradient(ellipse 60% 50% at 50% 50%, rgba(26,181,183,0.10), transparent 70%)",
  ].join(","),
  backgroundSize: "320px 320px, 280px 280px, 360px 360px, 300px 300px, 240px 240px, 420px 420px, 380px 380px, 260px 260px, 100% 100%",
} as const

const poolName = (row: Pick<PoolRow, "name" | "base" | "quote">) => row.name ?? `${row.base.symbol ?? "?"} / ${row.quote.symbol ?? "?"}`

export function Explorer({ initial, initialDashboard, initialStake }: { initial: ExplorerInitial; initialDashboard: Dashboard | null; initialStake: StakeAnswer | null }) {
  const [layer, setLayer] = useState<Layer>(initial.layer)
  const [window, setWindow] = useState<ActivityWindow>(initial.window)
  const [dex, setDex] = useState(initial.dex ?? "")
  const [asset, setAsset] = useState(initial.asset ?? "")
  const [route, setRoute] = useState(initial.route ?? "")
  const [board, setBoard] = useState<Dashboard | null>(initialDashboard)
  const [stakeAnswer, setStakeAnswer] = useState<StakeAnswer | null>(initialStake)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(initialDashboard ? null : "Solana activity didn’t load.")
  const [stakeError, setStakeError] = useState<string | null>(initialStake ? null : "Stake by country didn’t load.")
  const [selected, setSelected] = useState<GlobeTarget | null>(null)
  const [poolTab, setPoolTab] = useState<PoolTab>("liquidity")
  const [allCountries, setAllCountries] = useState(false)
  const first = useRef(true)

  // The view lives in the address, so it can be shared
  useEffect(() => {
    const params = new URLSearchParams()
    if (layer !== "stake") params.set("layer", layer)
    if (window !== "24h") params.set("window", window)
    if (dex) params.set("dex", dex)
    if (asset) params.set("asset", asset)
    if (route) params.set("route", route)
    const next = `${location.pathname}${params.size ? `?${params}` : ""}`
    if (next !== `${location.pathname}${location.search}`) history.replaceState(null, "", next)
  }, [layer, window, dex, asset, route])

  const loadBoard = useCallback(async () => {
    setLoading(true)
    try {
      setBoard(await ActivityAPI.dashboard({ window, dex: dex || undefined, asset: asset || undefined }))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Solana activity didn’t load.")
    } finally {
      setLoading(false)
    }
  }, [window, dex, asset])

  const loadStake = useCallback(async () => {
    try {
      setStakeAnswer(await ActivityAPI.stake(route || undefined))
      setStakeError(null)
    } catch (e) {
      setStakeError(e instanceof Error ? e.message : "Stake by country didn’t load.")
    }
  }, [route])

  useEffect(() => {
    if (first.current && initialDashboard && window === "24h" && !dex && !asset) return
    void loadBoard()
  }, [loadBoard, initialDashboard, window, dex, asset])

  useEffect(() => {
    if (first.current && initialStake && !route) return
    void loadStake()
  }, [loadStake, initialStake, route])

  useEffect(() => {
    first.current = false
    // Read again every 5 minutes while the tab is in view: the data moves every 20 minutes at most
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadBoard()
        void loadStake()
      }
    }, 5 * 60_000)
    return () => clearInterval(timer)
  }, [loadBoard, loadStake])

  const geo: StakeGeography | null = (route && stakeAnswer?.route) || stakeAnswer?.solana || null
  const stakeMap = useMemo(() => new Map((geo?.countries ?? []).map((c) => [c.code, c.share])), [geo])
  const countryRow = (code: string) => geo?.countries.find((c) => c.code === code) ?? null

  const poolRows = useMemo(() => {
    const map = new Map<string, PoolRow>()
    for (const list of Object.values(board?.pools ?? {})) for (const row of list) map.set(row.address, row)
    return map
  }, [board])
  const globePools = board?.globe.pools ?? NO_POOLS
  const dexOrder = useMemo(() => (board?.dexes ?? []).map((d) => d.dexId), [board])
  const dexNames = useMemo(() => new Map((board?.options.dexes ?? []).map((d) => [d.id, d.name])), [board])

  // A pool picked on the globe or in a table: its full row, read when the board doesn't already carry it
  const [poolDetail, setPoolDetail] = useState<PoolRow | null>(null)
  useEffect(() => {
    if (selected?.kind !== "pool") return setPoolDetail(null)
    const known = poolRows.get(selected.address)
    if (known) return setPoolDetail(known)
    let live = true
    ActivityAPI.pool(selected.address, window)
      .then((detail) => live && setPoolDetail(detail.pool))
      .catch(() => live && setPoolDetail(null))
    return () => {
      live = false
    }
  }, [selected, poolRows, window])

  const switchLayer = (next: Layer) => {
    setLayer(next)
    setSelected(null)
  }

  const renderHover = (target: GlobeTarget) => {
    if (target.kind === "country") {
      const row = countryRow(target.code)
      return (
        <div>
          <div className="flex items-center gap-2">
            {row && <Rank rank={row.rank} />}
            <p className="min-w-0 truncate text-body font-semibold">{countryName(target.code)}</p>
          </div>
          {row ? (
            <>
              <p className="mt-3 text-heading font-semibold tabular-nums text-teal">{share(row.share)}</p>
              <p className="text-small text-muted-foreground">of {geo?.scope === "route" ? `${geo.route?.name}’s` : "Solana’s"} placed stake</p>
              <p className="mt-2 text-small tabular-nums">
                {sol(row.stakeSol)} · {row.validators} validator{row.validators === 1 ? "" : "s"}
              </p>
            </>
          ) : (
            <p className="mt-2 text-small text-muted-foreground">No stake placed here.</p>
          )}
        </div>
      )
    }
    const pool = globePools.find((p) => p.address === target.address)
    const row = poolRows.get(target.address)
    if (!pool) return null
    return (
      <div>
        <p className="truncate text-body font-semibold">{row ? poolName(row) : pool.name ?? shortAddress(pool.address)}</p>
        <p className="text-small text-muted-foreground">{dexNames.get(pool.dexId) ?? pool.dexId}</p>
        <p className="mt-3 text-heading font-semibold tabular-nums text-teal">{usd(pool.liquidityUsd)}</p>
        <p className="text-small text-muted-foreground">liquidity</p>
        <p className="mt-2 text-small tabular-nums">
          {usd(pool.volumeUsd)} traded, {WINDOW_LABEL[window]}
          {pool.volumeChangePct !== null && ` · ${change(pool.volumeChangePct)}`}
        </p>
      </div>
    )
  }

  const status = board?.meta.status
  const filtersOn = Boolean(dex || asset)

  return (
    <div className="flex flex-col gap-10 md:gap-14">
      {/* ---------- The stage ---------- */}
      <section aria-label="Globe" className="dark overflow-hidden rounded-panel bg-[#120906] text-foreground">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-5">
          <Segmented
            label="Layer"
            value={layer}
            onChange={switchLayer}
            options={[
              { value: "stake", label: "Stake" },
              { value: "markets", label: "Markets" },
            ]}
          />
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {layer === "stake" ? (
              <Select label="Whose stake" value={route} onChange={(value) => { setRoute(value); setSelected(null) }}>
                <option value="">All of Solana</option>
                {(stakeAnswer?.routes ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                    {r.receipt ? ` (${r.receipt})` : ""}
                  </option>
                ))}
              </Select>
            ) : (
              <>
                <Segmented
                  label="Window"
                  value={window}
                  onChange={setWindow}
                  options={ACTIVITY_WINDOWS.map((w) => ({ value: w, label: w.toUpperCase() }))}
                />
                <Select label="DEX" value={dex} onChange={(value) => { setDex(value); setSelected(null) }}>
                  <option value="">Every DEX</option>
                  {(board?.options.dexes ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
                <Select label="Token" value={asset} onChange={(value) => { setAsset(value); setSelected(null) }}>
                  <option value="">Every token</option>
                  {(board?.options.assets ?? []).map((a) => (
                    <option key={a.mint} value={a.mint}>
                      {a.symbol ?? shortAddress(a.mint)}
                    </option>
                  ))}
                </Select>
                {filtersOn && (
                  <button type="button" onClick={() => { setDex(""); setAsset(""); setSelected(null) }} className="btn-soft pill pill-32 text-small">
                    <X className="size-4" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <div className="relative grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)_320px] xl:grid-cols-[300px_minmax(0,1fr)_340px]">
          {/* Left: the overview */}
          <div className="order-2 px-4 pb-4 sm:px-6 lg:order-1 lg:py-6 lg:pr-0">
            {layer === "stake" ? <StakeOverview geo={geo} error={stakeError} routeApplicable={stakeAnswer?.routeApplicable ?? true} /> : <MarketOverview board={board} error={error} window={window} />}
          </div>

          {/* The globe, between the panels on a computer */}
          <div className="order-1 lg:order-2">
            <div
              className="relative h-[340px] min-[420px]:h-[400px] md:h-[480px] lg:h-[600px]"
              style={{ ...STARS, opacity: loading ? 0.7 : 1, transition: "opacity 200ms" }}
            >
              <GlobeCanvas
                className="absolute inset-0"
                label={layer === "stake" ? "A globe of Solana's stake by country" : "An abstract globe of Hermes's tracked pools by DEX"}
                layer={layer}
                stake={stakeMap}
                pools={globePools}
                links={board?.globe.links ?? NO_LINKS}
                dexOrder={dexOrder}
                dexNames={dexNames}
                selected={selected}
                onSelect={setSelected}
                renderHover={renderHover}
              />
              <Legend layer={layer} />
            </div>
          </div>

          {/* Right: what's picked, or the top five */}
          <div className="order-3 px-4 pb-5 sm:px-6 lg:py-6 lg:pl-0">
            {layer === "stake" ? (
              <CountryPanel geo={geo} selected={selected?.kind === "country" ? selected.code : null} onSelect={(code) => setSelected(code ? { kind: "country", code } : null)} />
            ) : (
              <PoolPanel
                board={board}
                window={window}
                row={poolDetail}
                selected={selected?.kind === "pool" ? selected.address : null}
                onSelect={(address) => setSelected(address ? { kind: "pool", address } : null)}
              />
            )}
          </div>
        </div>
        <Credits layer={layer} board={board} geo={geo} />
      </section>

      {/* ---------- Under the stage ---------- */}
      <StakeTable geo={geo} error={stakeError} all={allCountries} onAll={() => setAllCountries(true)} selected={selected} onSelect={(code) => { setLayer("stake"); setSelected({ kind: "country", code }); scrollToStage() }} />

      <section aria-labelledby="markets-title" className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-[720px]">
            <p className="eyebrow">Markets</p>
            <h2 id="markets-title" className="mt-2 text-balance font-display text-display-sm font-medium">
              Activity across the tracked pools
            </h2>
            <p className="mt-2 text-body text-muted-foreground">
              Over {WINDOW_LABEL[window]}
              {dex && `, on ${dexNames.get(dex) ?? dex}`}
              {asset && `, with ${board?.options.assets.find((a) => a.mint === asset)?.symbol ?? shortAddress(asset)}`}. {board?.meta.dataset ?? "Hermes’s tracked dataset"}.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Segmented label="Window" value={window} onChange={setWindow} options={ACTIVITY_WINDOWS.map((w) => ({ value: w, label: w.toUpperCase() }))} />
          </div>
        </div>

        {error && !board ? (
          <Problem message={error} onRetry={loadBoard} />
        ) : !board ? null : status === "unavailable" ? (
          <Problem message={board.meta.reason ?? "Solana activity isn’t available right now."} />
        ) : (
          <>
            {(status === "stale" || status === "partial") && (
              <div className="flex flex-wrap items-center gap-3 rounded-row bg-plate px-4 py-3">
                <StatusChip tone="warning" icon={status === "stale" ? "expired" : "progress"}>
                  {status === "stale" ? "Stale" : "Partial"}
                </StatusChip>
                <p className="text-small text-muted-foreground">
                  {board.meta.reason} Last read {when(board.meta.lastObservedAt)}.
                </p>
              </div>
            )}
            {error && <Problem message={`${error} Showing the last figures that loaded.`} onRetry={loadBoard} />}
            <MarketStats board={board} window={window} />
            <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
              <VolumeChart board={board} />
              <DexBars board={board} window={window} onPick={(id) => { setDex(id); setSelected(null) }} />
            </div>
            <PoolTable
              board={board}
              window={window}
              tab={poolTab}
              onTab={setPoolTab}
              onPick={(address) => {
                setLayer("markets")
                setSelected({ kind: "pool", address })
                scrollToStage()
              }}
            />
            <TokenTable board={board} onPick={(mint) => { setAsset(mint); setSelected(null) }} />
          </>
        )}
      </section>
    </div>
  )
}

function scrollToStage() {
  document.querySelector('[aria-label="Globe"]')?.scrollIntoView({ behavior: "instant", block: "start" })
}

// ---------- Stage panels ----------

function StakeOverview({ geo, error, routeApplicable }: { geo: StakeGeography | null; error: string | null; routeApplicable: boolean }) {
  if (!geo) return <p className="text-small text-muted-foreground">{error ?? "Reading Solana’s validators…"}</p>
  return (
    <div className="flex flex-col gap-4">
      {!routeApplicable && <p className="rounded-row bg-plate px-3 py-2 text-small text-muted-foreground">This route holds other staking tokens, not validators. Showing all of Solana.</p>}
      <div>
        <p className="label-caps">{geo.scope === "route" ? `${geo.route?.name}’s stake` : "Solana’s stake"}</p>
        <p className="mt-1 text-display-sm font-semibold tabular-nums">{sol(geo.totalStakeSol)}</p>
        <p className="text-small text-muted-foreground">
          with {count(geo.validators)} validators, epoch {geo.epoch ?? DASH}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-1">
        <div>
          <dt className="text-small text-muted-foreground">Countries</dt>
          <dd className="text-lead font-semibold tabular-nums">{geo.countries.length}</dd>
        </div>
        <div>
          <dt className="text-small text-muted-foreground">Largest country</dt>
          <dd className="text-lead font-semibold tabular-nums text-teal">
            {geo.countries[0] ? `${countryName(geo.countries[0].code)} ${share(geo.countries[0].share)}` : DASH}
          </dd>
        </div>
        <div>
          <dt className="text-small text-muted-foreground">Top 3 countries</dt>
          <dd className="text-lead font-semibold tabular-nums">{share(geo.concentration.top3Share)}</dd>
        </div>
        <div>
          <dt className="text-small text-muted-foreground">Placed in a country</dt>
          <dd className="text-lead font-semibold tabular-nums">{share(geo.located.share, 2)}</dd>
        </div>
      </dl>
    </div>
  )
}

function MarketOverview({ board, error, window }: { board: Dashboard | null; error: string | null; window: ActivityWindow }) {
  if (!board) return <p className="text-small text-muted-foreground">{error ?? "Reading the tracked pools…"}</p>
  if (board.meta.status === "unavailable") return <p className="text-small text-muted-foreground">{board.meta.reason}</p>
  const o = board.overview
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="label-caps flex items-center gap-2">
          {board.meta.status === "current" && <LiveDot />}
          Tracked liquidity
        </p>
        <p className="mt-1 text-display-sm font-semibold tabular-nums">{usd(o.liquidityUsd)}</p>
        <p className="text-small text-muted-foreground">
          in {o.pools} pools on {o.dexes} DEXs, {o.assets} tokens
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-1">
        <div>
          <dt className="text-small text-muted-foreground">Volume, {WINDOW_LABEL[window]}</dt>
          <dd className="text-lead font-semibold tabular-nums text-teal">{usd(o.volumeUsd)}</dd>
        </div>
        <div>
          <dt className="text-small text-muted-foreground">Change</dt>
          <dd className="text-lead font-semibold tabular-nums">{change(o.volumeChangePct)}</dd>
        </div>
        <div>
          <dt className="text-small text-muted-foreground">Transactions, 24 hours</dt>
          <dd className="text-lead font-semibold tabular-nums">{count(o.transactions24h)}</dd>
        </div>
        <div>
          <dt className="text-small text-muted-foreground">Read</dt>
          <dd className="text-lead font-semibold tabular-nums">{ago(board.meta.lastObservedAt, board.meta.now)}</dd>
        </div>
      </dl>
    </div>
  )
}

function CountryPanel({ geo, selected, onSelect }: { geo: StakeGeography | null; selected: string | null; onSelect: (code: string | null) => void }) {
  if (!geo) return null
  const row = selected ? geo.countries.find((c) => c.code === selected) : null
  if (selected) {
    return (
      <div className="rounded-card bg-card p-5">
        <div className="flex items-center gap-3">
          {row && <Rank rank={row.rank} />}
          <h3 className="min-w-0 flex-1 truncate text-lead font-semibold">{countryName(selected)}</h3>
          <button type="button" aria-label="Close" onClick={() => onSelect(null)} className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-foreground transition-colors duration-150 hover:bg-hairline">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        {row ? (
          <>
            <p className="mt-4 text-display-sm font-semibold tabular-nums text-teal">{share(row.share)}</p>
            <p className="text-small text-muted-foreground">of {geo.scope === "route" ? `${geo.route?.name}’s` : "Solana’s"} stake placed in a country</p>
            <dl className="mt-4">
              <Fact label="Staked" value={sol(row.stakeSol)} by="Solana" />
              <Fact label="Validators" value={row.validators} by="Solana" />
              <Fact label="Rank" value={`${row.rank} of ${geo.countries.length}`} by="Hermes" />
              <Fact label="Epoch" value={geo.epoch ?? DASH} />
              <Fact label="Read" value={when(geo.readAt)} />
            </dl>
          </>
        ) : (
          <p className="mt-4 text-small text-muted-foreground">No {geo.scope === "route" ? `${geo.route?.name} ` : ""}stake runs on validators placed here.</p>
        )}
        <p className="mt-4 text-micro text-muted-foreground">Where a validator’s server is hosted, from its public network address. Not who runs it.</p>
      </div>
    )
  }
  return (
    <div className="rounded-card bg-card p-5">
      <p className="label-caps">Top countries</p>
      <ol className="mt-3 flex flex-col gap-1">
        {geo.countries.slice(0, 5).map((c) => (
          <li key={c.code}>
            <button type="button" onClick={() => onSelect(c.code)} className="flex w-full items-center gap-3 rounded-row px-2 py-2 text-left transition-colors hover:bg-plate">
              <Rank rank={c.rank} />
              <span className="min-w-0 flex-1 truncate text-body font-medium">{countryName(c.code)}</span>
              <span className={cn("text-body font-semibold tabular-nums", c.rank === 1 && "text-teal")}>{share(c.share)}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-micro text-muted-foreground">Pick a country on the globe or here.</p>
    </div>
  )
}

function PoolPanel({ board, window, row, selected, onSelect }: { board: Dashboard | null; window: ActivityWindow; row: PoolRow | null; selected: string | null; onSelect: (address: string | null) => void }) {
  if (!board || board.meta.status === "unavailable") return null
  if (selected) {
    if (!row) return <div className="rounded-card bg-card p-5 text-small text-muted-foreground">Reading the pool…</div>
    const m = row.metrics
    return (
      <div className="rounded-card bg-card p-5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-lead font-semibold">{poolName(row)}</h3>
            <p className="text-small text-muted-foreground">
              {row.dex} · Solana
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={() => onSelect(null)} className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-foreground transition-colors duration-150 hover:bg-hairline">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-4 text-display-sm font-semibold tabular-nums text-teal">{usd(row.observed.liquidityUsd)}</p>
        <p className="text-small text-muted-foreground">liquidity, both sides</p>
        <dl className="mt-3">
          <Fact label={`Volume, ${WINDOW_LABEL[window]}`} value={usd(m.volumeUsd)} by={m.volumeBasis === "rolling-24h" ? "CoinGecko" : "Hermes"} />
          <Fact label={window === "24h" ? "Last full day, change" : "Volume change"} value={change(m.volumeChangePct)} by="Hermes" />
          <Fact label="Daily turnover" value={m.dailyTurnover === null ? DASH : `${m.dailyTurnover.toFixed(2)}×`} by="Hermes" />
          <Fact label="Liquidity, 24h" value={change(m.liquidityChange24hPct)} by="Hermes" />
          <Fact label="Price, 24h" value={change(row.observed.priceChange24hPct)} by="CoinGecko" />
          <Fact label="Buys and sells, 24h" value={row.observed.buys24h === null ? DASH : `${count(row.observed.buys24h)} / ${count(row.observed.sells24h)}`} by="CoinGecko" />
          <Fact label="Created" value={row.observed.createdAt ? day(row.observed.createdAt) : DASH} by="CoinGecko" />
          <Fact label="Address" value={<span className="font-mono text-micro">{shortAddress(row.address)}</span>} />
          <Fact label="Read" value={ago(row.observed.observedAt)} />
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href={row.links.geckoterminal} target="_blank" rel="noopener noreferrer" className="btn-soft pill pill-32 text-small">
            <span>GeckoTerminal</span>
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
          <a href={row.links.explorer} target="_blank" rel="noopener noreferrer" className="btn-soft pill pill-32 text-small">
            <span>Solscan</span>
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        </div>
      </div>
    )
  }
  return (
    <div className="rounded-card bg-card p-5">
      <p className="label-caps">Deepest pools</p>
      <ol className="mt-3 flex flex-col gap-1">
        {board.pools.liquidity.slice(0, 5).map((p, i) => (
          <li key={p.address}>
            <button type="button" onClick={() => onSelect(p.address)} className="flex w-full items-center gap-3 rounded-row px-2 py-2 text-left transition-colors hover:bg-plate">
              <Rank rank={i + 1} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-medium">{poolName(p)}</span>
                <span className="block truncate text-micro text-muted-foreground">{p.dex}</span>
              </span>
              <span className={cn("text-body font-semibold tabular-nums", i === 0 && "text-teal")}>{usd(p.observed.liquidityUsd)}</span>
            </button>
          </li>
        ))}
      </ol>
      {!board.pools.liquidity.length && <p className="mt-3 text-small text-muted-foreground">No tracked pool matches these filters.</p>}
      <p className="mt-3 text-micro text-muted-foreground">Pick a pool on the globe or here.</p>
    </div>
  )
}

function Legend({ layer }: { layer: Layer }) {
  return (
    <div className="pointer-events-none absolute left-3 top-3 z-10 max-w-[240px] rounded-row bg-card/85 px-3 py-2 backdrop-blur lg:bottom-3 lg:top-auto">
      {layer === "stake" ? (
        <>
          <div className="h-1.5 w-32 rounded-full" style={{ background: "linear-gradient(90deg, rgba(26,181,183,0.45), rgb(140,245,240))" }} aria-hidden="true" />
          <p className="mt-1.5 text-micro text-muted-foreground">Taller and brighter: more stake</p>
        </>
      ) : (
        <p className="text-micro text-muted-foreground">
          <span className="font-semibold text-foreground">Abstract.</span> Pools placed by DEX and size, not by location. Lines join the same pair in two pools.
        </p>
      )}
    </div>
  )
}

function Credits({ layer, board, geo }: { layer: Layer; board: Dashboard | null; geo: StakeGeography | null }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-4 text-micro text-muted-foreground sm:px-6">
      {layer === "stake" ? (
        <>
          <span>Stake from Solana’s validator list</span>
          <a href={geo?.countryData.url ?? "https://db-ip.com"} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
            IP Geolocation by DB-IP
          </a>
          <span>Country shapes: Natural Earth</span>
        </>
      ) : (
        <>
          {board && (
            <>
              <DataPoweredBy url={board.attribution.price.url} />
              <a href={board.attribution.onchain.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
                {board.attribution.onchain.text}
              </a>
            </>
          )}
          <span>Figures marked Hermes are Hermes’s own</span>
        </>
      )}
    </p>
  )
}

// ---------- Sections ----------

function Problem({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-row border border-hairline px-4 py-3">
      <StatusChip tone="critical" icon="failed">
        Not loaded
      </StatusChip>
      <p className="min-w-0 flex-1 text-small text-muted-foreground">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-frame pill pill-32 text-small">
          Try again
        </button>
      )}
    </div>
  )
}

function StakeTable({ geo, error, all, onAll, selected, onSelect }: { geo: StakeGeography | null; error: string | null; all: boolean; onAll: () => void; selected: GlobeTarget | null; onSelect: (code: string) => void }) {
  const rows = geo ? (all ? geo.countries : geo.countries.slice(0, 10)) : []
  const top = geo?.countries[0]?.share ?? 1
  return (
    <section aria-labelledby="stake-title" className="flex flex-col gap-6">
      <div className="max-w-[720px]">
        <p className="eyebrow">Stake</p>
        <h2 id="stake-title" className="mt-2 text-balance font-display text-display-sm font-medium">
          Where {geo?.scope === "route" ? `${geo.route?.name}’s` : "Solana’s"} stake runs
        </h2>
        <p className="mt-2 text-body text-muted-foreground">
          Each validator’s stake, placed in the country its server is hosted in. That is where the machine runs, not who runs it.
          {geo && geo.unlocated.share > 0 && ` ${share(geo.unlocated.share, 2)} of the stake has no public address Hermes can place.`}
        </p>
      </div>
      {!geo ? (
        <Problem message={error ?? "Reading Solana’s validators…"} />
      ) : (
        <div className="panel overflow-hidden rounded-card">
          <table className="w-full text-left">
            <thead>
              <tr className="label-caps text-muted-foreground">
                <th className="px-4 py-3 font-semibold sm:px-5">Country</th>
                <th className="hidden px-4 py-3 font-semibold md:table-cell">Share</th>
                <th className="px-4 py-3 text-right font-semibold">Staked</th>
                <th className="hidden px-4 py-3 text-right font-semibold sm:table-cell">Validators</th>
                <th className="px-4 py-3 text-right font-semibold sm:px-5">Share</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr
                  key={c.code}
                  onClick={() => onSelect(c.code)}
                  className={cn("cursor-pointer transition-colors hover:bg-plate", selected?.kind === "country" && selected.code === c.code && "bg-accent")}
                >
                  <td className="py-3 pl-4 pr-2 sm:px-5">
                    <span className="flex items-center gap-3">
                      <Rank rank={c.rank} />
                      <span className="text-body font-medium">{countryName(c.code)}</span>
                    </span>
                  </td>
                  <td className="hidden w-[36%] px-4 py-3 md:table-cell">
                    <span className="block h-2 rounded-full bg-secondary">
                      <span className="block h-2 rounded-full bg-primary" style={{ width: `${Math.max(1, (c.share / top) * 100)}%` }} />
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right text-body tabular-nums">{sol(c.stakeSol)}</td>
                  <td className="hidden px-4 py-3 text-right text-body tabular-nums sm:table-cell">{c.validators}</td>
                  <td className={cn("whitespace-nowrap px-4 py-3 text-right text-body font-semibold tabular-nums sm:px-5", c.rank === 1 && "text-teal")}>{share(c.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!all && geo.countries.length > rows.length && (
            <div className="px-4 py-3 sm:px-5">
              <button type="button" onClick={onAll} className="btn-soft pill pill-32 text-small">
                Show all {geo.countries.length} countries
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function Stat({ label, value, note, accent }: { label: string; value: string; note?: string; accent?: boolean }) {
  return (
    <div className="rounded-field bg-plate p-4">
      <p className="text-small text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-title font-semibold tabular-nums", accent && "text-teal")}>{value}</p>
      {note && <p className="mt-1 text-micro text-muted-foreground">{note}</p>}
    </div>
  )
}

function MarketStats({ board, window }: { board: Dashboard; window: ActivityWindow }) {
  const o = board.overview
  const cov = o.coverage
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Stat label="Liquidity" value={usd(o.liquidityUsd)} note={o.liquidityChange24hPct === null ? "24h change: needs a day of readings" : `${change(o.liquidityChange24hPct)} in 24 hours`} />
      <Stat
        label={`Volume, ${WINDOW_LABEL[window]}`}
        value={usd(o.volumeUsd)}
        accent
        note={
          o.volumeChangePct === null
            ? `Change: ${cov.withWindow} of ${cov.tracked} pools have the history`
            : window === "24h"
              ? `Last full day ${change(o.volumeChangePct)} on the day before`
              : `${change(o.volumeChangePct)} on the ${WINDOW_LABEL[window]} before`
        }
      />
      <Stat label="Transactions, 24h" value={count(o.transactions24h)} />
      <Stat label="Pools, tokens, DEXs" value={`${o.pools} · ${o.assets} · ${o.dexes}`} note={`${cov.observed} of ${cov.tracked} read now`} />
      <Stat label="Top 5 pools hold" value={share(o.top5LiquidityShare)} note="of tracked liquidity" />
      <Stat label="DEX concentration" value={o.dexConcentration === null ? DASH : count(o.dexConcentration)} note="Herfindahl index, 0 to 10,000" />
    </div>
  )
}

function VolumeChart({ board }: { board: Dashboard }) {
  const points = board.series.volume.filter((d) => d.pools > 0)
  return (
    <div className="panel rounded-card p-5">
      <p className="label-caps">Daily volume, last 30 full days</p>
      {points.length < 2 ? (
        <p className="mt-4 text-small text-muted-foreground">Daily history is still loading for the tracked pools. It fills in over the first hour.</p>
      ) : (
        <div className="mt-4">
          <LineChart
            data={board.series.volume.map((d) => ({ at: new Date(d.day).toISOString(), value: d.pools > 0 ? d.volumeUsd : null }))}
            format={(v) => usd(v)}
            height={220}
            extremes
            label="Daily volume across the tracked pools, in US dollars"
            tableHead={["Day (UTC)", "Volume"]}
            when={(iso) => day(Date.parse(iso))}
          />
          <p className="mt-2 text-micro text-muted-foreground">Sum of each pool’s daily candle. A day counts the pools with a candle that day.</p>
        </div>
      )}
    </div>
  )
}

function DexBars({ board, window, onPick }: { board: Dashboard; window: ActivityWindow; onPick: (id: string) => void }) {
  return (
    <div className="panel rounded-card p-5">
      <p className="label-caps">By DEX</p>
      <ul className="mt-4 flex flex-col gap-3">
        {board.dexes.map((d, i) => (
          <li key={d.dexId}>
            <button type="button" onClick={() => onPick(d.dexId)} className="w-full rounded-row px-2 py-1.5 text-left transition-colors hover:bg-plate">
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate text-body font-medium">{d.dex}</span>
                <span className="shrink-0 text-small tabular-nums text-muted-foreground">
                  {usd(d.liquidityUsd)} · {usd(d.volumeUsd)} {window}
                </span>
              </span>
              <span className="mt-1.5 block h-1.5 rounded-full bg-secondary">
                <span className={cn("block h-1.5 rounded-full", i === 0 ? "bg-primary" : "bg-primary/60")} style={{ width: `${Math.max(1, (d.liquidityShare ?? 0) * 100)}%` }} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-micro text-muted-foreground">Bars: share of tracked liquidity. Pick one to filter.</p>
    </div>
  )
}

function PoolTable({ board, window, tab, onTab, onPick }: { board: Dashboard; window: ActivityWindow; tab: PoolTab; onTab: (tab: PoolTab) => void; onPick: (address: string) => void }) {
  const rows = board.pools[tab]
  const empty: Record<PoolTab, string> = {
    liquidity: "No tracked pool matches these filters.",
    volume: "No volume read for these pools yet.",
    growth: `No pool has a full earlier period above ${usd(board.meta.growthFloorUsd)} to compare yet.`,
    new: `No tracked pool was created in the last ${WINDOW_LABEL[window]}.`,
  }
  return (
    <div className="panel rounded-card">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5">
        <p className="label-caps">Pools</p>
        <div className="max-w-full overflow-x-auto">
          <Segmented label="Pools by" value={tab} onChange={onTab} options={POOL_TABS.map((t) => ({ value: t.key, label: t.label }))} size="pill-28" />
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-small text-muted-foreground sm:px-5">{empty[tab]}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left">
            <thead>
              <tr className="label-caps text-muted-foreground">
                <th className="px-4 py-2 font-semibold sm:px-5">Pool</th>
                <th className="px-3 py-2 text-right font-semibold">Liquidity</th>
                <th className="px-3 py-2 text-right font-semibold">Volume, {window}</th>
                <th className="px-3 py-2 text-right font-semibold">{window === "24h" ? "Day change" : "Change"}</th>
                <th className="px-4 py-2 text-right font-semibold sm:px-5">{tab === "new" ? "Created" : "Turnover"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.address} onClick={() => onPick(row.address)} className="cursor-pointer transition-colors hover:bg-plate">
                  <td className="px-4 py-3 sm:px-5">
                    <span className="block text-body font-medium">{poolName(row)}</span>
                    <span className="block text-micro text-muted-foreground">{row.dex}</span>
                  </td>
                  <td className="px-3 py-3 text-right text-body tabular-nums">{usd(row.observed.liquidityUsd)}</td>
                  <td className="px-3 py-3 text-right text-body tabular-nums">{usd(row.metrics.volumeUsd)}</td>
                  <td className="px-3 py-3 text-right text-body tabular-nums">{change(row.metrics.volumeChangePct)}</td>
                  <td className="px-4 py-3 text-right text-body tabular-nums sm:px-5">
                    {tab === "new" ? (row.observed.createdAt ? day(row.observed.createdAt) : DASH) : row.metrics.dailyTurnover === null ? DASH : `${row.metrics.dailyTurnover.toFixed(2)}×`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="px-4 pb-4 pt-2 text-micro text-muted-foreground sm:px-5">
        Turnover: average daily volume over the window, divided by liquidity now. Growth compares the window with the one before, from {usd(board.meta.growthFloorUsd)} traded.
      </p>
    </div>
  )
}

function TokenTable({ board, onPick }: { board: Dashboard; onPick: (mint: string) => void }) {
  const rows = board.assets.filter((a) => a.symbol).slice(0, 15)
  return (
    <div className="panel rounded-card">
      <p className="label-caps px-4 pt-4 sm:px-5">Tokens in the tracked pools</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[560px] text-left">
          <thead>
            <tr className="label-caps text-muted-foreground">
              <th className="px-4 py-2 font-semibold sm:px-5">Token</th>
              <th className="px-3 py-2 text-right font-semibold">Price</th>
              <th className="px-3 py-2 text-right font-semibold">24h</th>
              <th className="px-3 py-2 text-right font-semibold">7d</th>
              <th className="px-3 py-2 text-right font-semibold">In tracked pools</th>
              <th className="px-4 py-2 text-right font-semibold sm:px-5">Pools</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.mint} onClick={() => onPick(a.mint)} className="cursor-pointer transition-colors hover:bg-plate">
                <td className="px-4 py-3 sm:px-5">
                  <span className="flex items-center gap-2">
                    <span className="text-body font-medium">{a.symbol}</span>
                    {a.route && <span className="rounded-full bg-secondary px-2 py-0.5 text-micro text-muted-foreground">Hermes route</span>}
                  </span>
                  <span className="block max-w-[200px] truncate text-micro text-muted-foreground">{a.name}</span>
                </td>
                <td className="px-3 py-3 text-right text-body tabular-nums">{price(a.observed.priceUsd)}</td>
                <td className="px-3 py-3 text-right text-body tabular-nums">{change(a.observed.change24hPct)}</td>
                <td className="px-3 py-3 text-right text-body tabular-nums">{change(a.observed.change7dPct)}</td>
                <td className="px-3 py-3 text-right text-body tabular-nums">{usd(a.metrics.liquidityInPoolsUsd)}</td>
                <td className="px-4 py-3 text-right text-body tabular-nums sm:px-5">{a.pools}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 pb-4 pt-2 text-micro text-muted-foreground sm:px-5">
        Price and changes: CoinGecko. In tracked pools: the liquidity of every tracked pool with the token, both sides, so a pool counts for each of its two tokens.
      </p>
    </div>
  )
}
