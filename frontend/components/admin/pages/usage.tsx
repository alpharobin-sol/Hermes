"use client"

import { useState } from "react"
import type { UsageDay, UsageFailure, UsageTotals } from "@/lib/admin/api"
import { compact, num, pct, shortDay, usd } from "@/lib/admin/format"
import { byRoute, funnel, protocolLabel, valueByProtocol, valuePerDay } from "@/lib/admin/usage"
import { cn } from "@/lib/utils"
import { ColumnChart, RankedBars } from "../charts"
import { EmptyNote, ErrorNote, Notice, PageHeader, Panel, Segmented, Stat, Table, Td, useAdminData } from "../ui"

export interface UsageData {
  days: UsageDay[]
  totals: UsageTotals
  failures: UsageFailure[]
  routes: { id: string; name: string; protocol: string; token: string; category: string }[]
}

export function UsagePage() {
  const [range, setRange] = useState<"7" | "30" | "90">("30")
  const { data, error, loading } = useAdminData<UsageData>(`/usage?days=${range}`, 60_000)
  const days = Number(range)
  const routeById = new Map((data?.routes ?? []).map((r) => [r.id, r]))
  const name = (id: string) => (routeById.get(id) ? `${routeById.get(id)!.name} ${routeById.get(id)!.token}` : id)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Transactions and usage" title="Usage">
        <Segmented label="Range" value={range} onChange={setRange} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />
      </PageHeader>
      <Notice tone="info">
        Counts and totals per day and route, nothing per wallet. A build waits unmatched for at most two hours, then only its count stays. Counting began the day
        the admin went live{data?.totals.since ? ` (first count ${shortDay(data.totals.since)})` : ""}.
      </Notice>
      <ErrorNote error={error} />
      {data && <UsageBody data={data} days={days} name={name} protocolOf={(id) => routeById.get(id)?.protocol} loading={loading} />}
    </div>
  )
}

function UsageBody({ data, days, name, protocolOf, loading }: { data: UsageData; days: number; name: (id: string) => string; protocolOf: (id: string) => string | undefined; loading: boolean }) {
  const steps = funnel(data.days)
  const perDay = valuePerDay(data.days, days)
  const value = perDay.reduce((s, d) => s + d.value, 0)
  const protocols = valueByProtocol(data.days, protocolOf)
  const routes = byRoute(data.days)

  return (
    <div className={cn("flex flex-col gap-6 transition-opacity", loading && "opacity-60")}>
      <Panel>
        <div className="grid grid-cols-2 gap-6 md:grid-cols-5">
          <Stat label="Value routed" value={usd(value, true)} sub={`Last ${days} days`} />
          <Stat label="Built" value={num(steps.built)} />
          <Stat label="Signed" value={num(steps.signed)} sub={steps.built ? `${pct(steps.signed / steps.built, 0)} of built` : undefined} />
          <Stat label="Confirmed" value={num(steps.confirmed)} sub={steps.built ? `${pct(steps.confirmed / steps.built, 0)} of built` : undefined} />
          <Stat label="Failed on chain" value={num(steps.failed)} />
        </div>
      </Panel>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Value routed per day" note="USD at the price when built">
          <ColumnChart data={perDay} format={(v) => usd(v)} axisFormat={(v) => `$${compact(v)}`} label={`Value routed per day, last ${days} days`} tableHead={["Day", "Value routed"]} />
        </Panel>
        <Panel title="By protocol">
          {protocols.length ? (
            <RankedBars data={protocols.map((p) => ({ key: p.protocol, label: protocolLabel(p.protocol), sub: `${num(p.confirmed)} confirmed`, value: p.usd }))} format={(v) => usd(v, true)} />
          ) : (
            <EmptyNote>Nothing confirmed in this range.</EmptyNote>
          )}
        </Panel>
      </div>

      <Panel title="By route" note="Near the cap: confirmed deposits at 90% of the route's cap or more. Withdrawn counts withdrawals Hermes built.">
        {routes.length ? (
          <Table head={["Route", "Built", "Signed", "Confirmed", "Failed", "Deposited", "USD", "Largest", "Near the cap", "Withdrawn"]}>
            {routes.map((r) => (
              <tr key={r.routeId}>
                <Td className="font-medium">{name(r.routeId)}</Td>
                <Td className="tabular-nums">{num(r.built)}</Td>
                <Td className="tabular-nums">{num(r.signed)}</Td>
                <Td className="tabular-nums">{num(r.confirmed)}</Td>
                <Td className="tabular-nums">{num(r.failed)}</Td>
                <Td className="tabular-nums">
                  {num(r.volume, 4)} {r.token}
                </Td>
                <Td className="tabular-nums">{usd(r.volumeUsd)}</Td>
                <Td className="tabular-nums">{r.largest ? `${num(r.largest, 4)} ${r.token}` : "–"}</Td>
                <Td className={cn("tabular-nums", r.nearCap > 0 && "font-semibold text-warning")}>{num(r.nearCap)}</Td>
                <Td className="tabular-nums">{r.withdrawn ? `${num(r.withdrawn, 4)} ${r.token}` : "–"}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <EmptyNote>No builds in this range.</EmptyNote>
        )}
      </Panel>

      <RerouteHistory days={data.days} name={name} />
    </div>
  )
}

export function RerouteHistory({ days, name }: { days: UsageDay[]; name: (id: string) => string }) {
  const moves = new Map<string, { from: string; to: string; token: string; confirmed: number; built: number; volume: number; usd: number }>()
  for (const row of days) {
    if (row.kind !== "move") continue
    const key = `${row.fromRouteId}>${row.routeId}`
    const entry = moves.get(key) ?? { from: row.fromRouteId, to: row.routeId, token: row.token, confirmed: 0, built: 0, volume: 0, usd: 0 }
    entry.confirmed += row.confirmed
    entry.built += row.built
    entry.volume += row.volume
    entry.usd += row.volumeUsd
    moves.set(key, entry)
  }
  const rows = [...moves.values()].sort((a, b) => b.usd - a.usd || b.built - a.built)
  return (
    <Panel title="Reroutes" note="Moves users signed from one route to another, counted on the deposit that lands">
      {rows.length ? (
        <Table head={["From", "To", "Built", "Confirmed", "Moved", "USD"]}>
          {rows.map((r) => (
            <tr key={`${r.from}-${r.to}`}>
              <Td>{r.from ? name(r.from) : "–"}</Td>
              <Td className="font-medium">{name(r.to)}</Td>
              <Td className="tabular-nums">{num(r.built)}</Td>
              <Td className="tabular-nums">{num(r.confirmed)}</Td>
              <Td className="tabular-nums">
                {num(r.volume, 4)} {r.token}
              </Td>
              <Td className="tabular-nums">{usd(r.usd)}</Td>
            </tr>
          ))}
        </Table>
      ) : (
        <EmptyNote>No Reroute in this range.</EmptyNote>
      )}
    </Panel>
  )
}
