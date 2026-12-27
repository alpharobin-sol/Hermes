"use client"

import { useState } from "react"
import type { AndroidTransactions } from "@/lib/admin/api"
import { compact, dateTime, num, pct, shortDay, usd } from "@/lib/admin/format"
import { CAUSE_LABEL, RESULT_LABEL } from "@/lib/admin/sends"
import { cn } from "@/lib/utils"
import { ColumnChart, ViewToggle, type ChartView } from "../charts"
import { CsvButton, RouteLabel, useRouteBook } from "../insights-kit"
import { EmptyNote, ErrorNote, GUTTER, Notice, Panel, Segmented, Stat, StatStrip, Table, Td, useAdminData } from "../ui"

// The Android app's transactions (backend services/android-transactions.ts): what it built, what landed, what failed,
// where and why, and the money in and out.

type Metric = "landed" | "failed" | "built"

// Which side stopped it, then what stopped it
const REASON: Record<string, string> = {
  quote: "The quote failed",
  build: "The build failed",
  simulation: "Failed Hermes's simulation",
  refused: "Hermes refused it",
}
const CHAIN: Record<string, string> = { failed: "Failed on chain", expired: "Sent, never landed" }

function reasonTitle(r: AndroidTransactions["reasons"][number]): string {
  if (r.at === "refused") return REASON[r.result] ?? r.result
  if (r.at === "chain") return CHAIN[r.result] ?? r.result
  return `${RESULT_LABEL[r.result] ?? r.result} · ${CAUSE_LABEL[r.cause] ?? r.cause}`
}

const signedUsd = (value: number) => (value < 0 ? `−${usd(-value)}` : usd(value))
const signed = (value: number) => (value < 0 ? `−${num(-value, 4)}` : num(value, 4))

export function AppTransactions({ range }: { range: "7" | "30" | "90" }) {
  const { data, error, loading } = useAdminData<AndroidTransactions>(`/android/transactions?days=${range}`, 60_000)
  const book = useRouteBook()
  const [metric, setMetric] = useState<Metric>("landed")
  const [view, setView] = useState<ChartView>("chart")

  if (!data) return error ? <ErrorNote error={error} /> : null
  if (!data.on) return <Notice tone="info">Transaction records are off. They need DATABASE_URL on the API.</Notice>
  const { totals, money, allTime } = data

  return (
    <section className={cn(`flex flex-col ${GUTTER} transition-opacity duration-150`, loading && "opacity-60")} aria-labelledby="app-transactions">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="app-transactions" className="text-title font-semibold">
          Transactions
        </h2>
        <CsvButton
          name={`android-transactions-${range}d`}
          label="Transactions CSV"
          head={["Date", "Built", "Signed", "Landed", "Failed or never landed"]}
          rows={() => data.days.map((d) => [d.day, d.built, d.signed, d.landed, d.failed])}
        />
      </div>
      <ErrorNote error={error} />
      {!data.since && <Notice tone="info">No transaction recorded from the app yet. They count from 27 December 2026, on every version of the app.</Notice>}
      <StatStrip label="The app's transactions" className="xl:grid-cols-5">
        <Stat label="Built" value={num(totals.built)} sub={`${num(totals.wallets)} ${totals.wallets === 1 ? "wallet" : "wallets"}`} />
        <Stat label="Signed" value={num(totals.signed)} sub={`${num(totals.declined)} declined`} />
        <Stat label="Landed" tone={totals.landed ? "good" : undefined} value={num(totals.landed)} sub={`${pct(totals.successRate, 0)} of those that ended`} />
        <Stat label="Failed" tone={totals.failed ? "warning" : undefined} value={num(totals.failed)} sub="On chain or never landed" />
        <Stat
          className="col-span-2 xl:col-span-1"
          label="Stopped before the chain"
          tone={totals.refused + totals.stopped ? "warning" : undefined}
          value={num(totals.refused + totals.stopped)}
          sub={`${num(totals.refused)} never built, ${num(totals.stopped)} while sending`}
        />
      </StatStrip>
      <StatStrip label="Money through the app" className="xl:grid-cols-5">
        <Stat label="Deposited" value={usd(money.depositUsd)} sub={`${range} days`} />
        <Stat label="Withdrawn" value={usd(money.withdrawalUsd)} sub={`${range} days`} />
        <Stat label="Rerouted" value={usd(money.rerouteUsd)} sub={`${range} days`} />
        <Stat label="Net flow" value={signedUsd(money.netUsd)} sub="Deposited less withdrawn" />
        <Stat
          className="col-span-2 xl:col-span-1"
          label="Net flow, all time"
          value={signedUsd(allTime.netUsd)}
          sub={data.since ? `Since ${dateTime(data.since)}` : "From 27 December 2026"}
        />
      </StatStrip>
      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
        <Panel title="Transactions per day" action={<ViewToggle value={view} onChange={setView} label="Transactions per day" />}>
          <div className="mb-4">
            <Segmented
              label="Show"
              value={metric}
              onChange={setMetric}
              options={[
                { value: "landed", label: "Landed" },
                { value: "failed", label: "Failed" },
                { value: "built", label: "Built" },
              ]}
            />
          </div>
          <ColumnChart
            data={data.days.map((d) => ({ key: d.day, label: shortDay(d.day), title: shortDay(d.day), value: d[metric] }))}
            view={view}
            format={(v) => `${num(v)} ${metric}`}
            axisFormat={(v) => compact(v)}
            label={`Transactions ${metric} per day from the Android app, last ${range} days`}
            tableHead={["Day", metric === "landed" ? "Landed" : metric === "failed" ? "Failed" : "Built"]}
            empty="None in this range"
          />
        </Panel>
        <Panel title="Money by token" note="What landed in this range, at the price when it was built">
          {data.tokens.length ? (
            <Table head={["Token", "Deposited", "Withdrawn", "Net"]} align={["left", "right", "right", "right"]}>
              {data.tokens.map((t) => (
                <tr key={t.token}>
                  <Td className="font-medium">{t.token}</Td>
                  <Td className="text-right tabular-nums">{num(t.deposited, 4)}</Td>
                  <Td className="text-right tabular-nums">{num(t.withdrawn, 4)}</Td>
                  <Td className="text-right tabular-nums">
                    {signed(t.net)}
                    <div className="text-micro text-muted-foreground">{signedUsd(t.netUsd)}</div>
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>Nothing landed in this range</EmptyNote>
          )}
        </Panel>
        <Panel title="Why they failed" note="Never built, stopped while sending, or failed on chain">
          {data.reasons.length ? (
            <ul className="divide-y divide-row-line text-small">
              {data.reasons.map((r) => (
                <li key={`${r.at}|${r.result}|${r.cause}|${r.reason}`} className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <div className="font-medium">{reasonTitle(r)}</div>
                    <div className="mt-0.5 break-words text-muted-foreground">{r.reason || "No reason given"}</div>
                  </div>
                  <div className="shrink-0 font-medium tabular-nums">{num(r.count)}</div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>Nothing failed in this range</EmptyNote>
          )}
        </Panel>
        <Panel title="Routes that fail most">
          {data.routes.length ? (
            <ul className="divide-y divide-row-line text-small">
              {data.routes.map((r) => (
                <li key={r.routeId} className="flex items-center justify-between gap-4 py-3">
                  {r.routeId === "claim-link" || r.routeId.startsWith("token-") ? (
                    <span className="font-medium">{r.routeId === "claim-link" ? "Claim links" : `${r.routeId.slice(6)} in claim links`}</span>
                  ) : (
                    <RouteLabel id={r.routeId} book={book} />
                  )}
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="font-medium">{num(r.failed + r.refused + r.stopped)} failed</div>
                    <div className="mt-0.5 text-muted-foreground">{num(r.landed)} landed</div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No route failed in this range</EmptyNote>
          )}
        </Panel>
      </div>
      <p className="max-w-[760px] text-small text-muted-foreground">
        Net flow isn&apos;t a balance: someone can deposit in the app and withdraw on the website, and it leaves out what positions earned. Internal and
        test wallets are left out, except from what stopped before the chain, which is counted without a wallet. Failed live quotes aren&apos;t counted
      </p>
    </section>
  )
}
