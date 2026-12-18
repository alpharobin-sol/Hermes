"use client"

import { useMemo, useState } from "react"
import { X } from "lucide-react"
import { AdminApiError } from "@/lib/admin/api"
import { num, pct, shortDay, usd } from "@/lib/admin/format"
import { protocolName } from "@/lib/protocol-logos"
import { query, type ProtocolInsight, type ProtocolsData } from "@/lib/admin/insights"
import { cn } from "@/lib/utils"
import { ColumnChart, RankedBars, ViewToggle, type ChartView, type Column } from "../charts"
import { CountsNote, DefinitionsNote, ExportButton, FilterBar, ProtocolLabel, RouteLabel, useInsightFilters, useRouteBook } from "../insights-kit"
import { EmptyNote, ErrorNote, GUTTER, Notice, PageHeader, Panel, Segmented, Table, Td, useAdminData } from "../ui"

// Every protocol Hermes routes to, side by side: who used it, what went in and out, and how its transactions ended.
// A protocol is named by Hermes's route registry when the transaction is built, never by the browser.

type Metric = "depositUsd" | "withdrawalUsd" | "wallets"
const METRICS: { value: Metric; label: string; head: string; format: (v: number) => string; axis: (v: number) => string }[] = [
  { value: "depositUsd", label: "Deposits", head: "Deposited", format: (v) => usd(v), axis: (v) => usd(v, true) },
  { value: "withdrawalUsd", label: "Withdrawals", head: "Withdrawn", format: (v) => usd(v), axis: (v) => usd(v, true) },
  { value: "wallets", label: "Wallets", head: "Wallets", format: (v) => num(v), axis: (v) => num(v) },
]

export function ProtocolsPage() {
  const { filters, set, api } = useInsightFilters("30")
  const book = useRouteBook()
  const path = `/insights/protocols${query(api)}`
  const { data, error, loading } = useAdminData<ProtocolsData>(path, 60_000)
  const off = error instanceof AdminApiError && error.status === 503

  // The filter lists every protocol Hermes offers, plus any it no longer offers that still has records
  const protocols = useMemo(() => {
    const ids = new Set(book.protocols)
    for (const p of data?.protocols ?? []) ids.add(p.protocol)
    return [...ids].sort((a, b) => protocolName(a).localeCompare(protocolName(b)))
  }, [book.protocols, data])

  const selected = data?.detail ? data.protocols.find((p) => p.protocol === data.detail!.protocol) ?? null : null

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Protocols" note="Who used each protocol, what went in and out, and how its transactions ended" />
      <FilterBar filters={filters} set={set} protocols={protocols} />
      {off ? <Notice tone="info">The records need DATABASE_URL on the API. Nothing is recorded until it is set.</Notice> : <ErrorNote error={error} />}
      {!off && (
        <div className={cn(`flex flex-col ${GUTTER} transition-opacity duration-150`, loading && "opacity-60")}>
          <CountsNote history={data?.history} />
          {data?.detail && <Detail data={data} protocol={selected} book={book} onClose={() => set({ protocol: null })} />}
          <Panel
            title="Every protocol"
            note="Open one for its days, routes and tokens. Volume is deposits, withdrawals and Reroutes"
            action={<ExportButton kind="protocols" query={query({ ...api, protocol: undefined })} />}
          >
            {data ? (
              data.protocols.length ? (
                <Table
                  head={["Protocol", "Wallets", "Returning", "Interactions", "Views", "Deposits", "Withdrawals", "Volume", "Success", "Failed", "Reroutes"]}
                  align={["left", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right"]}
                >
                  {data.protocols.map((p) => (
                    <tr key={p.protocol} className={cn(filters.protocol === p.protocol && "bg-plate")}>
                      <Td>
                        <button
                          type="button"
                          onClick={() => set({ protocol: filters.protocol === p.protocol ? null : p.protocol })}
                          aria-pressed={filters.protocol === p.protocol}
                          className="flex min-w-0 text-left underline-offset-4 hover:underline"
                        >
                          <ProtocolLabel
                            id={p.protocol}
                            sub={p.offered ? `${p.routes.length} ${p.routes.length === 1 ? "route" : "routes"}` : "No longer offered"}
                          />
                        </button>
                      </Td>
                      <Td className="text-right tabular-nums">{num(p.wallets)}</Td>
                      <Td className="text-right tabular-nums">{num(p.returning)}</Td>
                      <Td className="text-right tabular-nums">{num(p.interactions)}</Td>
                      <Td className="text-right tabular-nums">{num(p.views)}</Td>
                      <Td className="text-right tabular-nums">
                        {num(p.deposits)}
                        <div className="text-micro text-muted-foreground">{usd(p.depositUsd)}</div>
                      </Td>
                      <Td className="text-right tabular-nums">
                        {num(p.withdrawals)}
                        <div className="text-micro text-muted-foreground">{usd(p.withdrawalUsd)}</div>
                      </Td>
                      <Td className="text-right font-semibold tabular-nums">{usd(p.volumeUsd)}</Td>
                      <Td className="text-right tabular-nums">
                        {p.successRate != null ? pct(p.successRate, 0) : "–"}
                        <div className="text-micro text-muted-foreground">{num(p.built)} built</div>
                      </Td>
                      <Td className={cn("text-right tabular-nums", p.failed > 0 && "text-warning")}>{num(p.failed)}</Td>
                      <Td className="text-right tabular-nums">{num(p.reroutes)}</Td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <EmptyNote>No protocol has records in this range</EmptyNote>
              )
            ) : (
              <EmptyNote>Loading</EmptyNote>
            )}
            <p className="mt-4 text-small text-muted-foreground">
              A transaction&apos;s protocol comes from Hermes&apos;s route registry when the API builds it, never from the browser
            </p>
          </Panel>
          <DefinitionsNote definitions={data?.definitions} keys={["active", "returning", "deposits", "withdrawals", "volume", "success", "internal", "counts", "timezone"]} />
        </div>
      )}
    </div>
  )
}

function Detail({
  data,
  protocol,
  book,
  onClose,
}: {
  data: ProtocolsData
  protocol: ProtocolInsight | null
  book: ReturnType<typeof useRouteBook>
  onClose: () => void
}) {
  const detail = data.detail!
  const [metric, setMetric] = useState<Metric>("depositUsd")
  const [view, setView] = useState<ChartView>("chart")
  const m = METRICS.find((x) => x.value === metric)!
  const columns: Column[] = detail.days.map((d) => ({ key: d.day, label: shortDay(d.day), title: shortDay(d.day), value: d[metric] }))
  const name = protocolName(detail.protocol)
  const assets = (protocol?.assets ?? []).filter((a) => a.deposits || a.withdrawals || a.reroutes)

  return (
    <Panel
      title={<ProtocolLabel id={detail.protocol} sub={protocol && !protocol.offered ? "No longer offered" : undefined} />}
      note={protocol ? `${num(protocol.wallets)} wallets, ${usd(protocol.volumeUsd)} in and out in this range` : undefined}
      action={
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${name}`}
          className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      }
      bodyClassName="flex flex-col gap-6"
    >
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented label={`${name} per day`} size="sm" value={metric} onChange={setMetric} options={METRICS.map(({ value, label }) => ({ value, label }))} />
          <ViewToggle value={view} onChange={setView} label={`${name} per day`} />
        </div>
        <ColumnChart
          data={columns}
          format={m.format}
          axisFormat={m.axis}
          label={`${m.label} into ${name} per day`}
          tableHead={["Day", m.head]}
          view={view}
          empty={<span className="text-small text-muted-foreground">Nothing in this range</span>}
        />
      </section>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]`}>
        <section className="min-w-0">
          <h3 className="mb-2 text-small font-semibold">Its routes</h3>
          {detail.routes.length ? (
            <Table head={["Route", "Built", "Wallets", "Deposits", "Withdrawals", "Success"]} align={["left", "right", "right", "right", "right", "right"]}>
              {detail.routes.map((r) => (
                <tr key={r.route}>
                  <Td>
                    <RouteLabel id={r.route} book={book} />
                  </Td>
                  <Td className="text-right tabular-nums">{num(r.built)}</Td>
                  <Td className="text-right tabular-nums">{num(r.wallets)}</Td>
                  <Td className="text-right tabular-nums">
                    {num(r.deposits)}
                    <div className="text-micro text-muted-foreground">{usd(r.depositUsd)}</div>
                  </Td>
                  <Td className="text-right tabular-nums">
                    {num(r.withdrawals)}
                    <div className="text-micro text-muted-foreground">{usd(r.withdrawalUsd)}</div>
                  </Td>
                  <Td className="text-right tabular-nums">{r.successRate != null ? pct(r.successRate, 0) : "–"}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>No transaction built for its routes in this range</EmptyNote>
          )}
        </section>
        <section className="min-w-0">
          <h3 className="mb-3 text-small font-semibold">By token, in and out</h3>
          {assets.length ? (
            <RankedBars
              data={assets.map((a) => ({
                key: a.token,
                label: a.token,
                sub: `${num(a.deposits)} in, ${num(a.withdrawals)} out`,
                value: a.depositUsd + a.withdrawalUsd,
              }))}
              format={(v) => usd(v)}
            />
          ) : (
            <EmptyNote>No deposit or withdrawal in this range</EmptyNote>
          )}
        </section>
      </div>
    </Panel>
  )
}
