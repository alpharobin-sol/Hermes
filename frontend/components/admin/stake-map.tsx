"use client"

import { useCallback, useMemo, useState } from "react"
import { cn } from "@/lib/utils"
import { ago, num } from "@/lib/admin/format"
import type { StakeGeography } from "@/lib/api/intelligence-api"
import { countryName, share, sol } from "@/lib/intelligence-format"
import { GlobeCanvas } from "@/components/intelligence/globe-canvas"
import type { GlobeTarget } from "@/components/intelligence/globe-view"
import { RouteLogo } from "@/components/route-logo"
import type { StatusIconName } from "@/components/ui/status-chip"
import { Badge, EmptyNote, ErrorNote, Panel, Table, Td, useAdminData, type Tone } from "./ui"

// The stake heat map on Intelligence (owner's ask, 15 Dec 2026: "I'll equally want this globe in the admin dashboard as
// kinda a heat map"): the public page's globe, lit by staked SOL per country, for all of Solana or one staking route's
// own validators (GET /api/admin/solana-activity/stake-map). Beside it the countries in order, and under it every scope
// with its concentration, so a route leaning on one country or one host shows at a glance.

interface StakeMap {
  solana: StakeGeography | null
  routes: { id: string; name: string; receipt: string | null; stake: StakeGeography | null }[]
}

type Scope = "solana" | string

const NO_POOLS: never[] = []
const NO_DEXES = new Map<string, string>()

// Concentration by the Herfindahl index of country shares (0 to 10,000), on the thresholds markets use: under 1,500
// spread, 1,500 to 2,500 moderate, over 2,500 concentrated
function concentration(hhi: number | null): { tone: Tone; label: string; icon: StatusIconName } | null {
  if (hhi === null) return null
  if (hhi > 2500) return { tone: "critical", label: "Concentrated", icon: "alert" }
  if (hhi >= 1500) return { tone: "warning", label: "Moderate", icon: "alert" }
  return { tone: "good", label: "Spread", icon: "done" }
}

export function StakeMapPanel() {
  const { data, error } = useAdminData<StakeMap>("/solana-activity/stake-map", 300_000)
  const [scope, setScope] = useState<Scope>("solana")
  const [selected, setSelected] = useState<GlobeTarget | null>(null)

  const geo = scope === "solana" ? data?.solana ?? null : data?.routes.find((r) => r.id === scope)?.stake ?? null
  const scopeName = scope === "solana" ? "All of Solana" : data?.routes.find((r) => r.id === scope)?.name ?? scope
  const stake = useMemo(() => new Map((geo?.countries ?? []).map((c) => [c.code, c.share])), [geo])
  const byCode = useMemo(() => new Map((geo?.countries ?? []).map((c) => [c.code, c])), [geo])
  const picked = selected?.kind === "country" ? byCode.get(selected.code) ?? null : null

  const pick = (next: Scope) => {
    setScope(next)
    setSelected(null)
  }

  const renderHover = useCallback(
    (target: GlobeTarget) => {
      if (target.kind !== "country") return null
      const row = byCode.get(target.code)
      return (
        <div className="flex flex-col gap-1">
          <p className="text-small font-semibold">{countryName(target.code)}</p>
          {row ? (
            <>
              <p className="text-title font-semibold tabular-nums text-ink">{share(row.share)}</p>
              <p className="text-small text-muted-foreground tabular-nums">
                {sol(row.stakeSol)} · {num(row.validators)} {row.validators === 1 ? "validator" : "validators"} · #{row.rank}
              </p>
            </>
          ) : (
            <p className="text-small text-muted-foreground">No stake placed here</p>
          )}
        </div>
      )
    },
    [byCode]
  )

  const rows = data ? [{ id: "solana", name: "All of Solana", receipt: null as string | null, stake: data.solana }, ...data.routes] : []
  const top = (geo?.countries ?? []).slice(0, 8)
  const level = concentration(geo?.concentration.hhi ?? null)

  return (
    <Panel
      title="Where the stake runs"
      note="Staked SOL by the country each validator's server announces, for all of Solana or one staking route's own validators. Pick a scope in the table, a country on the map"
      action={geo ? <span className="text-small text-muted-foreground tabular-nums">{`Epoch ${geo.epoch ?? "–"}, read ${ago(geo.readAt)}`}</span> : undefined}
    >
      <ErrorNote error={error} />
      {!data && !error && <EmptyNote>Reading every validator</EmptyNote>}
      {data && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            {/* The map, on Night whatever the theme, as on the public page */}
            <div className="dark relative h-[300px] overflow-hidden rounded-field bg-[#0c0605] text-foreground sm:h-[380px] lg:h-[460px]">
              {geo ? (
                <GlobeCanvas
                  key={scope}
                  className="absolute inset-0"
                  label={`A heat map of ${scopeName}'s stake by country`}
                  layer="stake"
                  stake={stake}
                  pools={NO_POOLS}
                  links={NO_POOLS}
                  dexOrder={NO_POOLS}
                  dexNames={NO_DEXES}
                  selected={selected}
                  onSelect={setSelected}
                  renderHover={renderHover}
                />
              ) : (
                <div className="absolute inset-0 grid place-items-center px-6 text-center text-small text-muted-foreground">
                  {`${scopeName}'s stake didn't load. The other scopes in the table are unaffected.`}
                </div>
              )}
              <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1.5">
                <span className="label-caps text-muted-foreground">Share of stake</span>
                <span className="h-1.5 w-28 rounded-full" style={{ background: "linear-gradient(90deg, rgb(23,105,104), rgb(134,233,228))" }} />
              </div>
            </div>

            {/* The scope in numbers, then its countries in order */}
            <div className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-body font-semibold">{scopeName}</span>
                  {level && (
                    <Badge tone={level.tone} icon={level.icon} pill>
                      {level.label}
                    </Badge>
                  )}
                </div>
                {geo && (
                  <span className="text-small text-muted-foreground tabular-nums">
                    {`${sol(geo.totalStakeSol)} across ${num(geo.validators)} validators in ${num(geo.countries.length)} countries`}
                  </span>
                )}
              </div>

              {geo && (
                <dl className="grid grid-cols-3 gap-2">
                  {[
                    ["Largest", share(geo.concentration.top1Share)],
                    ["Top 3", share(geo.concentration.top3Share)],
                    ["HHI", geo.concentration.hhi === null ? "–" : num(geo.concentration.hhi)],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-field bg-plate px-3 py-2.5">
                      <dt className="label-caps text-muted-foreground">{label}</dt>
                      <dd className="mt-1 text-lead font-semibold tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}

              {picked && (
                <div className="rounded-field bg-plate px-3 py-2.5 text-small">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{countryName(picked.code)}</span>
                    <span className="font-semibold tabular-nums text-ink">{share(picked.share)}</span>
                  </div>
                  <span className="text-muted-foreground tabular-nums">
                    {`#${picked.rank}, ${sol(picked.stakeSol)}, ${num(picked.validators)} ${picked.validators === 1 ? "validator" : "validators"}`}
                  </span>
                </div>
              )}

              {geo && (
                <ol className="flex flex-col gap-0.5">
                  {top.map((c) => {
                    const on = selected?.kind === "country" && selected.code === c.code
                    return (
                      <li key={c.code}>
                        <button
                          type="button"
                          onClick={() => setSelected(on ? null : { kind: "country", code: c.code })}
                          aria-pressed={on}
                          className={cn(
                            "grid w-full grid-cols-[20px_minmax(0,1fr)_56px] items-center gap-x-2 gap-y-1 rounded-row px-2 py-1.5 text-left text-small transition-colors duration-150",
                            on ? "bg-secondary" : "hover:bg-plate"
                          )}
                        >
                          <span className="tabular-nums text-muted-foreground">{c.rank}</span>
                          <span className="truncate">{countryName(c.code)}</span>
                          <span className="text-right font-semibold tabular-nums">{share(c.share)}</span>
                          <span />
                          <span className="col-span-2 h-1 overflow-hidden rounded-full bg-secondary">
                            <span className="block h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${Math.max(2, c.share * 100)}%` }} />
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              )}
              {geo && geo.unlocated.validators > 0 && (
                <p className="text-small text-muted-foreground tabular-nums">
                  {`Not placed: ${num(geo.unlocated.validators)} ${geo.unlocated.validators === 1 ? "validator" : "validators"}, ${share(geo.unlocated.share, 2)} of the stake, announce no address the country table knows`}
                </p>
              )}
            </div>
          </div>

          <Table
            head={["Scope", "Stake", "Validators", "Countries", "Top country", "Top 3", "HHI", "Not placed"]}
            align={["left", "right", "right", "right", "left", "right", "right", "right"]}
          >
            {rows.map((row) => {
              const g = row.stake
              const on = scope === row.id
              const lead = g?.countries[0]
              const hhi = concentration(g?.concentration.hhi ?? null)
              return (
                <tr key={row.id} className={cn(on && "bg-secondary")}>
                  <Td>
                    <button type="button" onClick={() => pick(row.id)} aria-pressed={on} className="flex items-center gap-2 text-left font-medium hover:underline">
                      {row.id !== "solana" && <RouteLogo routeId={row.id} name={row.name} className="size-6" />}
                      <span>{row.name}</span>
                      {row.receipt && <span className="text-muted-foreground">{row.receipt}</span>}
                    </button>
                  </Td>
                  <Td className="text-right tabular-nums">{g ? sol(g.totalStakeSol) : "Didn't load"}</Td>
                  <Td className="text-right tabular-nums">{g ? num(g.validators) : "–"}</Td>
                  <Td className="text-right tabular-nums">{g ? num(g.countries.length) : "–"}</Td>
                  <Td>{lead ? `${countryName(lead.code)} ${share(lead.share)}` : "–"}</Td>
                  <Td className="text-right tabular-nums">{g ? share(g.concentration.top3Share) : "–"}</Td>
                  <Td className="text-right">
                    {g && hhi ? (
                      <span className={cn("tabular-nums", hhi.tone === "critical" ? "text-destructive" : hhi.tone === "warning" ? "text-warning" : "")}>
                        {num(g.concentration.hhi ?? 0)}
                      </span>
                    ) : (
                      "–"
                    )}
                  </Td>
                  <Td className="text-right tabular-nums">{g ? share(g.unlocated.share, 2) : "–"}</Td>
                </tr>
              )
            })}
          </Table>
          <p className="text-small text-muted-foreground">
            {`HHI sums each country's squared share of the stake, 0 to 10,000: under 1,500 reads spread, over 2,500 concentrated. Countries from ${geo?.countryData.name ?? "IP Geolocation by DB-IP"}${geo ? `, ${geo.countryData.month}` : ""}.`}
          </p>
        </div>
      )}
    </Panel>
  )
}
