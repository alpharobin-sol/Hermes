"use client"

import { useState, type ReactNode } from "react"
import type { UsageDay, UsageFailure, UsageTotals } from "@/lib/admin/api"
import { compact, num, pct, shortDay, usd } from "@/lib/admin/format"
import { byRoute, funnel, protocolLabel, valueByProtocol, valuePerDay } from "@/lib/admin/usage"
import { cn } from "@/lib/utils"
import { useAdminHref } from "../admin-shell"
import { ColumnChart, RankedBars, ViewToggle, type ChartView } from "../charts"
import { CsvButton } from "../insights-kit"
import { EmptyNote, ErrorNote, GUTTER, PageHeader, Panel, RouteName, Segmented, Stat, StatStrip, Table, Td, useAdminData } from "../ui"

export interface UsageData {
  days: UsageDay[]
  totals: UsageTotals
  failures: UsageFailure[]
  routes: { id: string; name: string; protocol: string; token: string; category: string }[]
}

const USAGE_KIND: Record<string, string> = { deposit: "Deposit", split: "Split part", withdraw: "Withdrawal", move: "Reroute", "move-out": "Reroute, first step", gift: "Claim link made", claim: "Claim link claimed" }

export function UsagePage() {
  const [range, setRange] = useState<"7" | "30" | "90">("30")
  const { data, error, loading } = useAdminData<UsageData>(`/usage?days=${range}`, 60_000)
  const days = Number(range)
  const routeById = new Map((data?.routes ?? []).map((r) => [r.id, r]))
  const name = routeNamer(data?.routes ?? [])
  const plainName = (id: string) => {
    const r = routeById.get(id)
    return r ? `${r.name} ${r.token}` : id
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Usage" note="Built to confirmed, per day and route. Never per wallet">
        {data && (
          <CsvButton
            name={`usage-${range}d`}
            label="CSV"
            head={["Date", "Type", "Route", "From route", "Token", "Built", "Signed", "Confirmed", "Failed", "Amount", "Value (USD)", "Near the cap", "Largest"]}
            rows={() =>
              [...data.days]
                .sort((a, b) => a.day.localeCompare(b.day))
                .map((d) => [
                  d.day,
                  USAGE_KIND[d.kind] ?? d.kind,
                  plainName(d.routeId),
                  d.fromRouteId ? plainName(d.fromRouteId) : "",
                  d.token,
                  d.built,
                  d.signed,
                  d.confirmed,
                  d.failed,
                  d.volume,
                  d.volumeUsd.toFixed(2),
                  d.nearCap,
                  d.largest,
                ])
            }
          />
        )}
        <Segmented
          label="Range"
          value={range}
          onChange={setRange}
          options={[
            { value: "7", label: "7D", title: "7 days" },
            { value: "30", label: "30D", title: "30 days" },
            { value: "90", label: "90D", title: "90 days" },
          ]}
        />
      </PageHeader>
      <ErrorNote error={error} />
      {data && <UsageBody data={data} days={days} name={name} protocolOf={(id) => routeById.get(id)?.protocol} loading={loading} />}
      <p className="text-small text-muted-foreground">
        Counts and totals per day and route, nothing per wallet. A build waits unmatched for two hours at most, then only its count stays. Counting began the day the
        admin went live{data?.totals.since ? `, first count ${shortDay(data.totals.since)}` : ""}
      </p>
    </div>
  )
}

// A route in a table cell, by id: its logo, name and token
export function routeNamer(routes: UsageData["routes"]) {
  const byId = new Map(routes.map((r) => [r.id, r]))
  return (id: string): ReactNode => {
    const r = byId.get(id)
    return r ? <RouteName id={r.id} name={r.name} token={r.token} /> : <span className="font-medium">{id || "–"}</span>
  }
}

function UsageBody({ data, days, name, protocolOf, loading }: { data: UsageData; days: number; name: (id: string) => ReactNode; protocolOf: (id: string) => string | undefined; loading: boolean }) {
  const href = useAdminHref()
  const steps = funnel(data.days)
  const perDay = valuePerDay(data.days, days)
  const value = perDay.reduce((s, d) => s + d.value, 0)
  const protocols = valueByProtocol(data.days, protocolOf)
  const routes = byRoute(data.days)
  const [view, setView] = useState<ChartView>("chart")

  return (
    <div className={cn(`flex flex-col ${GUTTER} transition-opacity duration-150`, loading && "opacity-60")}>
      <StatStrip label="Usage in this range" className="xl:grid-cols-5">
        <Stat className="col-span-2 xl:col-span-1" label="Value routed" value={usd(value)} sub={`Last ${days} days, confirmed`} />
        <Stat label="Built" value={num(steps.built)} sub="Ready to sign" />
        <Stat label="Signed" value={num(steps.signed)} meter={{ value: steps.signed, of: steps.built }} sub={steps.built ? `${pct(steps.signed / steps.built, 0)} of built` : "None built"} />
        <Stat label="Confirmed" value={num(steps.confirmed)} meter={{ value: steps.confirmed, of: steps.built }} sub={steps.built ? `${pct(steps.confirmed / steps.built, 0)} of built` : "None built"} />
        <Stat label="Failed on chain" tone={steps.failed ? "warning" : undefined} value={num(steps.failed)} sub="Landed, then failed" />
      </StatStrip>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
        <Panel title="Value routed per day" note="USD at the price when built" action={<ViewToggle value={view} onChange={setView} label="Value routed per day" />}>
          <ColumnChart
            data={perDay}
            view={view}
            format={(v) => usd(v)}
            axisFormat={(v) => `$${compact(v)}`}
            label={`Value routed per day, last ${days} days`}
            tableHead={["Day", "Value routed"]}
            empty="Nothing confirmed in this range"
          />
        </Panel>
        <Panel title="By protocol" note={`Last ${days} days`} to={href("/protocols")} toLabel="Open Protocols">
          {protocols.length ? (
            <RankedBars data={protocols.map((p) => ({ key: p.protocol, label: protocolLabel(p.protocol), sub: `${num(p.confirmed)} confirmed`, value: p.usd }))} format={(v) => usd(v, true)} />
          ) : (
            <EmptyNote>Nothing confirmed in this range</EmptyNote>
          )}
        </Panel>
      </div>

      <Panel title="By route" note="Near the cap: confirmed deposits at 90% of the route's cap or more. Withdrawn: withdrawals Hermes built">
        {routes.length ? (
          <Table head={["Route", "Built", "Signed", "Confirmed", "Failed", "Deposited", "USD", "Largest", "Near the cap", "Withdrawn"]}>
            {routes.map((r) => (
              <tr key={r.routeId}>
                <Td>{name(r.routeId)}</Td>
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
          <EmptyNote>No builds in this range</EmptyNote>
        )}
      </Panel>

      <RerouteHistory days={data.days} name={name} />
    </div>
  )
}

export function RerouteHistory({ days, name }: { days: UsageDay[]; name: (id: string) => ReactNode }) {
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
              <Td>{name(r.to)}</Td>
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
        <EmptyNote>No Reroute in this range</EmptyNote>
      )}
    </Panel>
  )
}
