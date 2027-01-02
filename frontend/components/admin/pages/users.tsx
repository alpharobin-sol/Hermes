"use client"

import { useState } from "react"
import type { WalletAction, WalletStats } from "@/lib/admin/api"
import { compact, num, pct, shortDay } from "@/lib/admin/format"
import { cn } from "@/lib/utils"
import { useAdminHref } from "../admin-shell"
import { ColumnChart, RankedBars, ViewToggle, type ChartView, type Column } from "../charts"
import { CsvButton } from "../insights-kit"
import { EmptyNote, ErrorNote, GUTTER, Notice, PageHeader, Panel, Segmented, Stat, StatStrip, Table, Td, useAdminData } from "../ui"

// Wallets that use Hermes: active per day, week and month, new and returning, and what they do. The API counts them
// in sketches that keep no wallet (backend services/wallets.ts), so every figure is a count, never a list.

const ACTIONS: Record<WalletAction, { label: string; note: string }> = {
  connected: { label: "Connected a wallet", note: "Opened the app with a wallet" },
  portfolio: { label: "Checked positions", note: "Portfolio, or Getting started looking for a first deposit" },
  built: { label: "Built a transaction", note: "Asked for a deposit, withdrawal or Reroute to sign" },
  deposited: { label: "Deposited", note: "A deposit or split part landed" },
  withdrew: { label: "Withdrew", note: "A withdrawal landed" },
  rerouted: { label: "Rerouted", note: "A Reroute landed in its new route" },
}

const share = (part: number, whole: number) => (whole > 0 ? pct(Math.min(1, part / whole), 0) : "–")

function weekLabel(from: string, to: string): string {
  const [a, b] = [shortDay(from), shortDay(to)]
  const [dayA, monthA] = a.split(" ")
  const [, monthB] = b.split(" ")
  return monthA === monthB ? `${dayA}–${b}` : `${a} – ${b}`
}

export function UsersPage() {
  const [range, setRange] = useState<"7" | "30" | "90">("30")
  const { data, error, loading } = useAdminData<WalletStats>(`/users?days=${range}`, 60_000)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Users" note="Wallets that used Hermes, counted without keeping any">
        {data && (
          <CsvButton
            name={`users-${range}d`}
            label="Daily CSV"
            head={["Date", "Active wallets", "New wallets", "Times"]}
            rows={() => data.days.map((d) => [d.day, d.active, d.new, d.times])}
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
      {data && !data.on && <Notice tone="info">Wallet counts are off. The API counts wallets once ADMIN_SECRET and DATABASE_URL are set.</Notice>}
      {data?.on && <UsersBody data={data} loading={loading} />}
      <p className="max-w-[760px] text-small text-muted-foreground">
        Distinct wallets per UTC day, from wallets the API already sees: a name lookup when a wallet connects, a positions read, a transaction built, and the
        payer of a transaction that lands. Each goes through a keyed hash into a sketch that counts distinct wallets and keeps none, so no wallet or hash is
        stored. Wallets marked internal or test on Wallets leave the count from the minute they are marked. This is the same count Overview and
        Summary show. Counts are near exact below a few thousand and within a few percent above
        {data?.since ? `. Counting began ${shortDay(data.since)}` : ""}
      </p>
    </div>
  )
}

function UsersBody({ data, loading }: { data: WalletStats; loading: boolean }) {
  const href = useAdminHref()
  const [activeView, setActiveView] = useState<ChartView>("chart")
  const [newView, setNewView] = useState<ChartView>("chart")
  const { range, allTime } = data
  const action = (key: WalletAction) => range.actions.find((a) => a.action === key) ?? { action: key, wallets: 0, times: 0, first: 0 }
  const active: Column[] = data.days.map((d) => ({ key: d.day, label: shortDay(d.day), title: shortDay(d.day), value: d.active }))
  const fresh: Column[] = data.days.map((d) => ({ key: d.day, label: shortDay(d.day), title: shortDay(d.day), value: d.new }))
  const weeks = data.weeks.filter((w) => !data.since || w.to >= data.since).reverse()
  const deposited = allTime.actions.deposited

  return (
    <div className={cn(`flex flex-col ${GUTTER} transition-opacity duration-150`, loading && "opacity-60")}>
      <StatStrip label="Wallets" className="xl:grid-cols-5">
        <Stat className="col-span-2 xl:col-span-1" label="Active today" value={num(data.today)} sub="Distinct wallets, UTC day" />
        <Stat label="Last 7 days" value={num(data.week)} sub="Distinct wallets" />
        <Stat
          label="Last 30 days"
          value={num(data.month)}
          sub={data.stickiness != null ? `A day sees ${pct(data.stickiness, 0)} of them` : "Distinct wallets"}
        />
        <Stat label="All time" value={num(allTime.active)} sub={data.since ? `Since ${shortDay(data.since)}` : "Counting starts with the first wallet"} />
        <Stat
          label="Have deposited"
          value={num(deposited)}
          meter={{ value: deposited, of: allTime.active }}
          sub={allTime.active ? `${share(deposited, allTime.active)} of all wallets` : "None yet"}
        />
      </StatStrip>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
        <Panel title="Active wallets per day" note="Wallets that did anything that day" action={<ViewToggle value={activeView} onChange={setActiveView} label="Active wallets per day" />}>
          <ColumnChart
            data={active}
            view={activeView}
            format={(v) => `${num(v)} ${v === 1 ? "wallet" : "wallets"}`}
            axisFormat={(v) => compact(v)}
            label={`Active wallets per day, last ${range.days} days`}
            tableHead={["Day", "Active wallets"]}
            empty="No wallet in this range"
          />
        </Panel>
        <Panel title="From wallet to deposit" to={href("/journeys")} toLabel="Open Journeys" note={`Last ${range.days} days, distinct wallets`}>
          <RankedBars
            ranked={false}
            data={[
              { key: "active", label: "Active", value: range.active, sub: "Did anything" },
              { key: "built", label: "Built a transaction", value: action("built").wallets, sub: share(action("built").wallets, range.active) },
              { key: "landed", label: "Landed one", value: range.landed, sub: share(range.landed, range.active) },
              { key: "deposited", label: "Deposited", value: action("deposited").wallets, sub: share(action("deposited").wallets, range.active) },
            ]}
            format={(v) => num(v)}
          />
        </Panel>
      </div>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
        <Panel title="New wallets per day" note="First seen by Hermes that day" action={<ViewToggle value={newView} onChange={setNewView} label="New wallets per day" />}>
          <ColumnChart
            data={fresh}
            view={newView}
            format={(v) => `${num(v)} new`}
            axisFormat={(v) => compact(v)}
            height={260}
            label={`New wallets per day, last ${range.days} days`}
            tableHead={["Day", "New wallets"]}
            empty="No new wallet in this range"
          />
        </Panel>
        <Panel title="Week by week" note="7-day weeks to today. Back: active the week before too. Kept: the week before's wallets that came back">
          {weeks.length ? (
            <Table head={["Week", "Active", "New", "Back", "Kept"]} align={["left", "right", "right", "right", "right"]}>
              {weeks.map((w) => (
                <tr key={w.from}>
                  <Td className="py-2 font-medium">{weekLabel(w.from, w.to)}</Td>
                  <Td className="py-2 text-right tabular-nums">{num(w.active)}</Td>
                  <Td className="py-2 text-right tabular-nums">{num(w.new)}</Td>
                  <Td className="py-2 text-right tabular-nums">{w.before ? num(w.back) : "–"}</Td>
                  <Td className="py-2 text-right tabular-nums">
                    {w.before ? <span title={`${num(w.back)} of ${num(w.before)} came back`}>{share(w.back ?? 0, w.before)}</span> : "–"}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>No wallet yet</EmptyNote>
          )}
        </Panel>
      </div>

      <Panel title="What wallets did" to={href("/wallets")} toLabel="Open Wallets" note={`Last ${range.days} days. Times counts each one, a wallet's first time ever counts in First`}>
        <Table head={["Action", "Wallets", "Of active", "Times", "Per wallet", "First"]} align={["left", "right", "right", "right", "right", "right"]}>
          {range.actions.map((a) => (
            <tr key={a.action}>
              <Td>
                <div className="font-medium">{ACTIONS[a.action].label}</div>
                <div className="hidden text-small text-muted-foreground sm:block">{ACTIONS[a.action].note}</div>
              </Td>
              <Td className="text-right tabular-nums">{num(a.wallets)}</Td>
              <Td className="text-right tabular-nums">{share(a.wallets, range.active)}</Td>
              <Td className="text-right tabular-nums">{num(a.times)}</Td>
              <Td className="text-right tabular-nums">{a.wallets ? num(a.times / a.wallets, 1) : "–"}</Td>
              <Td className="text-right tabular-nums">{num(a.first)}</Td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  )
}
