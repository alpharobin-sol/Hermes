"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"

import { cn } from "@/lib/utils"
import { AdminApiError } from "@/lib/admin/api"
import { ago, compact, dateTime, num, pct, shortDay, usd } from "@/lib/admin/format"
import { CATEGORY_LABEL, eventLabel, KIND_LABEL, query, type InsightsSummary } from "@/lib/admin/insights"
import { useAdminHref } from "../admin-shell"
import { ColumnChart, RankedBars, ViewToggle, type ChartView, type Column } from "../charts"
import {
  CountsNote,
  DefinitionsNote,
  EventProps,
  FilterBar,
  Freshness,
  ProtocolLabel,
  RouteLabel,
  SignatureLink,
  StatusBadge,
  useInsightFilters,
  useRouteBook,
  WalletLink,
  When,
  ExportButton,
} from "../insights-kit"
import { EmptyNote, ErrorNote, GUTTER, Notice, PageHeader, Panel, Segmented, Stat, StatStrip, Table, Td, useAdminData } from "../ui"

// The admin's summary of Hermes's own records: wallets, deposits and withdrawals, what landed and what didn't, for
// the range and filters in the page's address. Every figure comes from backend src/admin/insights.ts, which keeps
// how each one is counted (shown at the page's foot).

type Day = InsightsSummary["days"][number]

interface Series {
  key: string
  label: string
  value: (d: Day) => number
  format: (v: number) => string
  axis: (v: number) => string
  empty: string
}

const wallets = (v: number) => `${num(v)} ${v === 1 ? "wallet" : "wallets"}`
const money = (v: number) => usd(v)
const moneyAxis = (v: number) => usd(v, true)

const WALLET_SERIES: Series[] = [
  { key: "active", label: "Active", value: (d) => d.active, format: wallets, axis: compact, empty: "No active wallet in this range" },
  { key: "returning", label: "Returning", value: (d) => d.returning, format: wallets, axis: compact, empty: "No returning wallet in this range" },
  { key: "new", label: "New", value: (d) => d.new, format: wallets, axis: compact, empty: "No new wallet in this range" },
]
const FLOW_SERIES: Series[] = [
  { key: "depositUsd", label: "Deposits", value: (d) => d.depositUsd, format: money, axis: moneyAxis, empty: "No deposit landed in this range" },
  { key: "withdrawalUsd", label: "Withdrawals", value: (d) => d.withdrawalUsd, format: money, axis: moneyAxis, empty: "No withdrawal landed in this range" },
]
const OUTCOME_SERIES: Series[] = [
  { key: "succeeded", label: "Landed", value: (d) => d.succeeded, format: (v) => `${num(v)} landed`, axis: compact, empty: "Nothing landed in this range" },
  { key: "failed", label: "Failed", value: (d) => d.failed, format: (v) => `${num(v)} failed`, axis: compact, empty: "Nothing failed in this range" },
]

export function InsightsPage() {
  const { filters, set, api, customReady } = useInsightFilters("30")
  const book = useRouteBook()
  const { data, error, loading } = useAdminData<InsightsSummary>(`/insights/summary${query(api)}`, 60_000)
  const off = error instanceof AdminApiError && error.status === 503

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Summary" note="Wallets, deposits, withdrawals and Reroutes from Hermes's own records">
        <ExportButton kind="daily" query={query(api)} label="Daily" />
      </PageHeader>
      <FilterBar filters={filters} set={set} protocols={book.protocols} />
      {filters.range === "custom" && !customReady && <Notice tone="info">Pick both dates. Until then the page shows the last 30 days</Notice>}
      {off ? (
        <Notice tone="info">The records need DATABASE_URL on the API. Once it is set, this page fills from the first wallet</Notice>
      ) : (
        <ErrorNote error={error} />
      )}
      {!data && !error && <EmptyNote>Loading the records</EmptyNote>}
      {data && <SummaryBody data={data} loading={loading} book={book} />}
    </div>
  )
}

function SummaryBody({ data, loading, book }: { data: InsightsSummary; loading: boolean; book: ReturnType<typeof useRouteBook> }) {
  const href = useAdminHref()
  const { wallets: w, flows, outcomes, window } = data
  const range = window.fromDay === window.toDay ? shortDay(window.fromDay) : `${shortDay(window.fromDay)} – ${shortDay(window.toDay)}`
  const flagged = outcomes.mismatch + outcomes.amountMismatch
  const protocols = data.protocols.filter((p) => p.succeeded > 0 || p.failed > 0 || p.wallets > 0)
  const categories = data.categories.filter((c) => c.events > 0)

  return (
    <div className={cn(`flex flex-col ${GUTTER} transition-opacity duration-150`, loading && "opacity-60")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-small font-medium">{range} UTC</p>
        <Freshness
          items={[
            { label: "Last in-app event", at: data.freshness.lastEvent },
            { label: "Last transaction", at: data.freshness.lastTransaction },
            { label: "Last check on chain", at: data.freshness.lastVerified },
          ]}
        />
      </div>
      <CountsNote history={data.history} />

      <StatStrip label="Wallets" className="md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Wallets seen" value={num(w.total)} sub={w.source === "all" ? "Since counting began, as on Users" : "In Hermes's records"} />
        <Stat label="Active today" value={num(w.daw)} sub="UTC day" />
        <Stat label="Last 7 days" value={num(w.waw)} sub="Active wallets" />
        <Stat label="Last 30 days" value={num(w.maw)} sub="Active wallets" />
        <Stat label="New" value={num(w.new)} sub="First seen in the range" />
        <Stat label="Returning" value={num(w.returning)} sub={w.active ? `${num(w.returning)} of ${num(w.active)} active` : "None active"} />
      </StatStrip>

      <StatStrip label="Money moved" className="md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Deposits" value={num(flows.deposits)} sub={usd(flows.depositUsd)} />
        <Stat label="Withdrawals" value={num(flows.withdrawals)} sub={usd(flows.withdrawalUsd)} />
        <Stat
          label="Volume"
          value={usd(flows.volumeUsd, true)}
          sub={`Deposits, withdrawals and ${num(flows.reroutes)} ${flows.reroutes === 1 ? "Reroute" : "Reroutes"} (${usd(flows.rerouteUsd, true)})`}
        />
        <Stat label="Net flow" value={usd(flows.netUsd, true)} sub="Deposits less withdrawals" />
        <Stat
          label="Success rate"
          value={outcomes.successRate != null ? pct(outcomes.successRate, 1) : "–"}
          tone={outcomes.successRate == null ? undefined : outcomes.successRate >= 0.9 ? "good" : outcomes.successRate >= 0.7 ? "warning" : "critical"}
          sub={`${num(outcomes.succeeded)} landed, ${num(outcomes.failed)} failed`}
        />
        <Stat label="Waiting" value={num(outcomes.pending)} sub={`${num(outcomes.abandoned)} never signed of ${num(outcomes.built)} built`} />
      </StatStrip>

      {flagged > 0 && (
        <Notice tone="warning">
          {outcomes.mismatch > 0 && `${num(outcomes.mismatch)} reported ${outcomes.mismatch === 1 ? "signature was" : "signatures were"} not the transaction Hermes built. `}
          {outcomes.amountMismatch > 0 &&
            `${num(outcomes.amountMismatch)} ${outcomes.amountMismatch === 1 ? "deposit" : "deposits"} moved a different amount than asked. `}
          <Link href={href("/transactions?flagged=any")} className="font-medium underline underline-offset-4">
            See them in Transactions
          </Link>
        </Notice>
      )}

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]`}>
        <SeriesPanel title="Wallets per day" note="Active, returning and new, UTC days" days={data.days} series={WALLET_SERIES} />
        <SeriesPanel title="Money in and out per day" note="Verified USD of deposits and withdrawals that landed" days={data.days} series={FLOW_SERIES} />
      </div>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
        <SeriesPanel title="Transactions per day" note="Landed against failed or never landed" days={data.days} series={OUTCOME_SERIES} />
        <Panel title="Activity by kind" note="In-app events, from visitors who chose Accept All, and each transaction's stages">
          {categories.length ? (
            <RankedBars
              data={categories.map((c) => ({
                key: c.category,
                label: CATEGORY_LABEL[c.category],
                sub: c.names[0] ? `Most: ${eventLabel(c.names[0].name).toLowerCase()}` : undefined,
                value: c.events,
              }))}
              format={(v) => num(v)}
            />
          ) : (
            <EmptyNote>No event in this range</EmptyNote>
          )}
        </Panel>
      </div>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]`}>
        <Panel title="Protocols" note="By verified volume, then by what landed">
          {protocols.length ? (
            <RankedBars
              ranked={false}
              data={protocols.slice(0, 8).map((p) => ({
                key: p.protocol,
                label: <ProtocolLabel id={p.protocol} />,
                sub: `${num(p.succeeded)} landed, ${num(p.wallets)} ${p.wallets === 1 ? "wallet" : "wallets"}`,
                value: p.depositUsd + p.withdrawalUsd,
              }))}
              format={(v) => usd(v, true)}
            />
          ) : (
            <EmptyNote>No protocol saw a transaction in this range</EmptyNote>
          )}
          {protocols.length > 0 && (
            <Link href={href("/protocols")} className="mt-4 inline-block text-small font-medium underline-offset-4 hover:underline">
              Every protocol
            </Link>
          )}
        </Panel>
        <Panel title="By token" note="Amounts the chain shows leaving or reaching wallets">
          {data.assets.length ? (
            <Table
              head={["Token", "Deposits", "Deposited", "In USD", "Withdrawals", "Withdrawn", "In USD"]}
              align={["left", "right", "right", "right", "right", "right", "right"]}
            >
              {data.assets.map((a) => (
                <tr key={a.token}>
                  <Td className="font-medium">{a.token}</Td>
                  <Td className="text-right tabular-nums">{num(a.deposits)}</Td>
                  <Td className="text-right tabular-nums">{num(a.depositAmount, 4)}</Td>
                  <Td className="text-right tabular-nums">{usd(a.depositUsd)}</Td>
                  <Td className="text-right tabular-nums">{num(a.withdrawals)}</Td>
                  <Td className="text-right tabular-nums">{num(a.withdrawalAmount, 4)}</Td>
                  <Td className="text-right tabular-nums">{usd(a.withdrawalUsd)}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>No transaction in this range</EmptyNote>
          )}
          <p className="mt-4 text-small text-muted-foreground">{data.definitions.tvl}</p>
        </Panel>
      </div>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]`}>
        <Panel
          title="Latest activity"
          note="The newest events in the range"
          action={
            <Link href={href("/activity")} className="text-small font-medium underline-offset-4 hover:underline">
              All activity
            </Link>
          }
        >
          {data.recentEvents.length ? (
            <Table head={["When", "Wallet", "What", "Route"]}>
              {data.recentEvents.map((e) => (
                <tr key={e.id}>
                  <Td className="text-muted-foreground">
                    <When at={e.at} />
                  </Td>
                  <Td>
                    <WalletLink address={e.wallet} walletClass={e.walletClass} />
                  </Td>
                  <Td className="max-w-[18rem]">
                    <span className="block font-medium">{eventLabel(e.name)}</span>
                    <EventProps properties={e.properties} />
                  </Td>
                  <Td>{e.route ? <RouteLabel id={e.route} book={book} /> : <span className="text-muted-foreground">–</span>}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>No event in this range</EmptyNote>
          )}
        </Panel>
        <Panel
          title="Latest transactions"
          note="The newest builds in the range"
          action={
            <Link href={href("/transactions")} className="text-small font-medium underline-offset-4 hover:underline">
              All transactions
            </Link>
          }
        >
          {data.recentTransactions.length ? (
            <Table head={["When", "Wallet", "Kind", "Route", "Asked", "Status", "Signature"]} align={["left", "left", "left", "left", "right", "left", "left"]}>
              {data.recentTransactions.map((t) => (
                <tr key={t.id}>
                  <Td className="text-muted-foreground">
                    <When at={t.createdAt} id={t.ref} />
                  </Td>
                  <Td>
                    <WalletLink address={t.wallet} walletClass={t.walletClass} />
                  </Td>
                  <Td>{KIND_LABEL[t.kind] ?? t.kind}</Td>
                  <Td>
                    <RouteLabel id={t.route} book={book} />
                  </Td>
                  <Td className="text-right tabular-nums">
                    {num(t.requested, 4)} {t.token}
                  </Td>
                  <Td>
                    <StatusBadge status={t.status} />
                  </Td>
                  <Td>
                    <SignatureLink signature={t.signature} explorer={t.explorer} />
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>
              {data.history.countsTo
                ? "No transaction recorded one by one in this range yet. The totals above include the daily counts"
                : "No transaction in this range"}
            </EmptyNote>
          )}
        </Panel>
      </div>

      <DefinitionsNote
        definitions={data.definitions}
        keys={["timezone", "active", "daw", "new", "returning", "deposits", "withdrawals", "volume", "net", "success", "tvl", "internal", "consent", "counts"]}
      />
    </div>
  )
}

// A card with one chart and a switch between its series. The table view lists every series side by side.
function SeriesPanel({ title, note, days, series }: { title: string; note: ReactNode; days: Day[]; series: Series[] }) {
  const [view, setView] = useState<ChartView>("chart")
  const [pick, setPick] = useState(series[0].key)
  const current = series.find((s) => s.key === pick) ?? series[0]
  const columns: Column[] = days.map((d) => ({ key: d.day, label: shortDay(d.day), title: shortDay(d.day), value: current.value(d) }))

  return (
    <Panel
      title={title}
      note={note}
      action={
        <>
          {view === "chart" && (
            <Segmented
              size="sm"
              label={`${title}: which figure`}
              value={pick}
              onChange={setPick}
              options={series.map((s) => ({ value: s.key, label: s.label }))}
            />
          )}
          <ViewToggle value={view} onChange={setView} label={title} />
        </>
      }
    >
      {view === "chart" ? (
        <ColumnChart
          data={columns}
          format={current.format}
          axisFormat={current.axis}
          label={`${title}: ${current.label.toLowerCase()}`}
          tableHead={["Day", current.label]}
          empty={current.empty}
        />
      ) : (
        <Table head={["Day", ...series.map((s) => s.label)]} align={["left", ...series.map(() => "right" as const)]}>
          {[...days].reverse().map((d) => (
            <tr key={d.day}>
              <Td className="py-2 font-medium">{shortDay(d.day)}</Td>
              {series.map((s) => (
                <Td key={s.key} className="py-2 text-right tabular-nums">
                  {s.key.endsWith("Usd") ? usd(s.value(d)) : num(s.value(d))}
                </Td>
              ))}
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  )
}

