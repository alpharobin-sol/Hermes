"use client"

import { cn } from "@/lib/utils"

import { useState } from "react"
import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { ago, compact, num, pct, shortDay, usd, usdCents } from "@/lib/admin/format"
import { attentionItems, type Overview } from "@/lib/admin/summary"
import { funnel, protocolLabel, valueByProtocol, valuePerDay } from "@/lib/admin/usage"
import { RouteLogo } from "@/components/route-logo"
import { ColumnChart, RankedBars, ViewToggle, type ChartView } from "../charts"
import { useAdminHref, useAdminSummary } from "../admin-shell"
import { Badge, Delta, Dot, EmptyNote, ErrorNote, Figure, GUTTER, LIST, OpenLink, PageHeader, Panel, Stat, StatStrip } from "../ui"

const NOTE = "What Hermes routed, and what needs you now"

// The day in UTC, the admin's clock: "Tuesday 15 Dec"
const today = () => new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" })

// The last 7 days against the 7 before, from the same 30 days the chart draws. Null until both weeks have value.
function weekChange(values: number[]): number | null {
  const last = values.slice(-7).reduce((a, b) => a + b, 0)
  const before = values.slice(-14, -7).reduce((a, b) => a + b, 0)
  return before > 0 ? last / before - 1 : null
}

// The page's lead card, filled in the text colour the way the reference's card stands out (never teal: teal is the
// best rate and the main button). What Hermes routed, how the week moved, and the protocols it routes to.
function RoutedCard({ data, change }: { data: Overview; change: number | null }) {
  const href = useAdminHref()
  const { usage, routes } = data
  const live = routes.filter((r) => r.stage && r.status === "live" && r.hasRate)
  const protocols = [...new Map(live.map((r) => [r.protocol, r])).values()]
  const shown = protocols.slice(0, 6)
  return (
    <section aria-label="Value routed" className="flex min-w-0 flex-col justify-between gap-8 rounded-card bg-foreground p-5 text-background md:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-small opacity-70">Value routed</div>
          <div className="mt-1 text-display-sm font-semibold tabular-nums">
            <Figure value={usdCents(usage.totals.volumeUsd)} inverse />
          </div>
          <div className="mt-1 text-small opacity-70">
            {usage.totals.since
              ? `Into protocols: deposits and Reroutes in. ${num(usage.totals.confirmed)} confirmed on chain since ${shortDay(usage.totals.since)}`
              : "Counting starts with the first build"}
          </div>
        </div>
        <OpenLink href={href("/usage")} label="Open Usage" inverse />
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="text-small opacity-70">Routes to</div>
          <div className="mt-2 flex items-center">
            {shown.map((r, i) => (
              <span key={r.protocol} className={i ? "-ml-2" : undefined} title={protocolLabel(r.protocol)}>
                <RouteLogo routeId={r.id} name={r.name} className="size-8 text-micro ring-2 ring-foreground" />
              </span>
            ))}
            {protocols.length > shown.length && (
              <span className="-ml-2 grid size-8 place-items-center rounded-full bg-background/15 text-micro font-semibold ring-2 ring-foreground">+{protocols.length - shown.length}</span>
            )}
            <span className="sr-only">{protocols.map((r) => protocolLabel(r.protocol)).join(", ")}</span>
          </div>
        </div>
        {change !== null && <Delta inverse value={change} suffix="on the week before" />}
      </div>
    </section>
  )
}

export function OverviewPage() {
  const { data, error } = useAdminSummary()
  const href = useAdminHref()
  const [view, setView] = useState<ChartView>("chart")

  if (!data)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Overview" muted={`· ${today()}`} note={NOTE} />
        <ErrorNote error={error} />
      </div>
    )

  const { routes, usage, controls, health, wallets } = data
  const listed = routes.filter((r) => r.stage && r.status !== "delisted")
  const live = listed.filter((r) => r.status === "live" && r.hasRate && !r.suspect)
  const topRated = routes.filter((r) => r.topRated).length
  const stopped = routes.filter((r) => r.stage && r.status !== "live").length
  const protocolOf = new Map(routes.map((r) => [r.id, r.protocol]))
  const logoOf = new Map(routes.map((r) => [r.protocol, r]))
  const perDay = valuePerDay(usage.days, 30)
  const change = weekChange(perDay.map((d) => d.value))
  const protocols = valueByProtocol(usage.days, (id) => protocolOf.get(id))
  const steps = funnel(usage.days)
  const attention = attentionItems(data)
  const rpcDown = health.rpc.filter((p) => !p.ok && p.error !== "Not set").length
  const failing = health.failing.length + rpcDown
  const signs = data.watch?.signs.length ?? 0
  const c = controls.value
  const users = c.maintenance ? { tone: "critical" as const, text: "Maintenance" } : c.depositsPaused ? { tone: "critical" as const, text: "Deposits paused" } : { tone: "good" as const, text: "Deposits open" }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Overview" muted={`· ${today()}`} note={NOTE}>
        <Link
          href={href("/controls")}
          className="btn-soft pill pill-40 text-small font-medium"
          aria-label={`What users see: ${users.text}. Open controls`}
        >
          <Dot tone={users.tone} className="size-2" />
          <span>{users.text}</span>
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
        </Link>
      </PageHeader>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]`}>
        <RoutedCard data={data} change={change} />
        <Panel
          title="Value routed per day"
          note="Last 30 days, confirmed on chain, in USD at the price when built"
          action={<ViewToggle value={view} onChange={setView} label="Value routed per day" />}
          to={href("/usage")}
          toLabel="Open Usage"
        >
          <ColumnChart
            data={perDay}
            view={view}
            format={(v) => usd(v)}
            axisFormat={(v) => `$${compact(v)}`}
            label="Value routed per day, last 30 days"
            tableHead={["Day", "Value routed"]}
            empty="Nothing confirmed in the last 30 days"
          />
        </Panel>
      </div>

      <StatStrip label="Hermes at a glance" className="md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Active wallets" value={wallets?.on ? num(wallets.today) : "–"} sub={wallets?.on ? `Today. ${num(wallets.week)} in 7 days` : "Not counted"} />
        <Stat label="Routes live" value={`${live.length} of ${listed.length}`} meter={{ value: live.length, of: listed.length }} sub="Rate in, deposits open" />
        <Stat label="Top rated" value={`${topRated} of ${listed.length}`} meter={{ value: topRated, of: listed.length }} sub={`Safety ${c.scoring.topRatedMin} or more`} />
        <Stat label="Paused or delisted" tone={stopped ? "warning" : undefined} value={stopped} sub={stopped ? "Withdrawals stay open" : "None"} />
        <Stat label="Open signs" tone={signs ? (data.watch?.holds.length ? "critical" : "warning") : "good"} value={signs} sub={signs ? "Which ones: Intelligence" : "The watch sees nothing open"} />
        <Stat
          label="Sources failing"
          tone={failing ? "critical" : "good"}
          value={failing}
          sub={failing ? "Which ones: Data health" : health.jupiter.limited ? `All answer. Jupiter 429s: ${num(health.jupiter.limited)}` : "Every source answered"}
        />
      </StatStrip>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} lg:grid-cols-2 2xl:grid-cols-4`}>
        <Panel title="Needs attention" note={attention.length ? `${attention.length} ${attention.length === 1 ? "thing" : "things"}, worst first` : "Nothing right now"}>
          {attention.length ? (
            <ul className={cn("-my-3", LIST)}>
              {attention.map((item) => (
                <li key={item.key}>
                  <Link href={href(item.to)} className="group flex items-start gap-3 py-3 text-small">
                    <Dot tone={item.tone} className="mt-[7px]" />
                    <span className={`min-w-0 flex-1 ${item.tone === "critical" ? "font-medium" : ""}`}>{item.text}</span>
                    <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-colors duration-150 group-hover:text-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col gap-2">
              <Badge tone="good">All clear</Badge>
              <EmptyNote>Every listed route has a live rate, nothing is paused and every source answered on its last try.</EmptyNote>
            </div>
          )}
        </Panel>

        <Panel title="By protocol" note="Last 30 days" to={href("/usage")} toLabel="Open Usage">
          {protocols.length ? (
            <RankedBars
              data={protocols.map((p) => {
                const route = logoOf.get(p.protocol)
                return {
                  key: p.protocol,
                  label: (
                    <span className="inline-flex items-center gap-2">
                      {route && <RouteLogo routeId={route.id} name={route.name} className="size-5 text-micro" />}
                      {protocolLabel(p.protocol)}
                    </span>
                  ),
                  sub: `${num(p.confirmed)} confirmed`,
                  value: p.usd,
                }
              })}
              format={(v) => usd(v, true)}
            />
          ) : (
            <EmptyNote>No confirmed deposits in the last 30 days. Each protocol shows here with its share once one lands.</EmptyNote>
          )}
        </Panel>

        <Panel title="From build to chain" note="Last 30 days. Counts only, never a wallet" to={href("/transactions")} toLabel="Open Transactions">
          <RankedBars
            ranked={false}
            data={[
              { key: "built", label: "Built", value: steps.built, sub: "Ready to sign" },
              { key: "signed", label: "Signed", value: steps.signed, sub: steps.built ? `${pct(steps.signed / steps.built, 0)} of built` : undefined },
              { key: "confirmed", label: "Confirmed", value: steps.confirmed, sub: steps.built ? `${pct(steps.confirmed / steps.built, 0)} of built` : undefined },
            ]}
            format={(v) => num(v)}
          />
          {steps.failed > 0 && (
            <div className="mt-4">
              <Badge tone="warning">{num(steps.failed)} landed but failed on chain</Badge>
            </div>
          )}
        </Panel>

        <Panel title="Pipeline" note="What the numbers come from" to={href("/data")} toLabel="Open Data health">
          <dl className={cn("-my-2.5 text-small", LIST)}>
            {health.rpc.map((probe) => (
              <div key={probe.name} className="flex items-center justify-between gap-3 py-2.5">
                <dt className="min-w-0 truncate font-medium">{probe.name}</dt>
                <dd>
                  {probe.ok ? (
                    <Badge tone="good">{probe.latencyMs != null ? `${num(probe.latencyMs)} ms` : "Answering"}</Badge>
                  ) : probe.error === "Not set" ? (
                    <Badge tone="info">Not set</Badge>
                  ) : (
                    <Badge tone="critical">Down</Badge>
                  )}
                </dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="font-medium">Rate history</dt>
              <dd>
                {health.history.enabled ? (
                  <Badge tone="good">{health.history.lastSnapshot ? `Last ${ago(health.history.lastSnapshot)}` : "Recording"}</Badge>
                ) : (
                  <Badge tone="critical" icon="off">
                    Off
                  </Badge>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="font-medium">Jupiter</dt>
              <dd>
                <Badge tone={health.jupiter.failed ? "warning" : "good"}>
                  {num(health.jupiter.ok)} ok, {num(health.jupiter.limited)} limited
                </Badge>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="font-medium">Jupiter queue</dt>
              <dd className="text-muted-foreground tabular-nums">
                {health.jupiter.queue.active} running, {health.jupiter.queue.waiting} waiting
              </dd>
            </div>
          </dl>
        </Panel>
      </div>
    </div>
  )
}
