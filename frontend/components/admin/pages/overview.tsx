"use client"

import { useState } from "react"
import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { ago, compact, num, pct, shortDay, usd } from "@/lib/admin/format"
import { attentionItems } from "@/lib/admin/summary"
import { funnel, protocolLabel, valueByProtocol, valuePerDay } from "@/lib/admin/usage"
import { ColumnChart, RankedBars, ViewToggle, type ChartView } from "../charts"
import { useAdminHref, useAdminSummary } from "../admin-shell"
import { Badge, Dot, EmptyNote, ErrorNote, GUTTER, PageHeader, Panel, Stat, StatStrip } from "../ui"

const NOTE = "What Hermes routed, and what needs you now"

function CardLink({ to, children }: { to: string; children: string }) {
  const href = useAdminHref()
  return (
    <Link href={href(to)} className="inline-flex items-center gap-0.5 text-small text-muted-foreground transition-colors duration-150 hover:text-foreground">
      {children}
      <ChevronRight className="size-3.5" aria-hidden="true" />
    </Link>
  )
}

export function OverviewPage() {
  const { data, error } = useAdminSummary()
  const href = useAdminHref()
  const [view, setView] = useState<ChartView>("chart")

  if (!data)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Overview" note={NOTE} />
        <ErrorNote error={error} />
      </div>
    )

  const { routes, usage, controls, health, wallets } = data
  const listed = routes.filter((r) => r.stage && r.status !== "delisted")
  const live = listed.filter((r) => r.status === "live" && r.hasRate && !r.suspect)
  const topRated = routes.filter((r) => r.topRated).length
  const stopped = routes.filter((r) => r.stage && r.status !== "live").length
  const protocolOf = new Map(routes.map((r) => [r.id, r.protocol]))
  const perDay = valuePerDay(usage.days, 30)
  const protocols = valueByProtocol(usage.days, (id) => protocolOf.get(id))
  const steps = funnel(usage.days)
  const attention = attentionItems(data)
  const rpcDown = health.rpc.filter((p) => !p.ok && p.error !== "Not set").length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Overview" note={NOTE} />

      <StatStrip label="Hermes at a glance" className="lg:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="Value routed"
          value={usd(usage.totals.volumeUsd)}
          sub={usage.totals.since ? `${num(usage.totals.confirmed)} confirmed since ${shortDay(usage.totals.since)}` : "Counting starts with the first build"}
        />
        <Stat
          label="Active wallets"
          value={wallets?.on ? num(wallets.today) : "–"}
          sub={wallets?.on ? `Today. ${num(wallets.week)} in 7 days` : "Not counted"}
        />
        <Stat label="Routes live" value={`${live.length} of ${listed.length}`} meter={{ value: live.length, of: listed.length }} sub="Rate in, deposits open" />
        <Stat label="Top rated" value={`${topRated} of ${listed.length}`} meter={{ value: topRated, of: listed.length }} sub={`Safety ${controls.value.scoring.topRatedMin} or more`} />
        <Stat label="Paused or delisted" tone={stopped ? "warning" : undefined} value={stopped} sub={stopped ? "Withdrawals stay open" : "None"} />
        <Stat
          label="Sources failing"
          tone={health.failing.length + rpcDown ? "critical" : "good"}
          value={health.failing.length + rpcDown}
          sub={
            health.failing.length + rpcDown
              ? "Which ones: Data health"
              : health.jupiter.limited
                ? `All answer. Jupiter 429s: ${num(health.jupiter.limited)}`
                : "Every source answered"
          }
        />
      </StatStrip>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
        <Panel title="Value routed per day" note="Last 30 days, confirmed on chain, in USD at the price when built" action={<ViewToggle value={view} onChange={setView} label="Value routed per day" />}>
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
        <Panel title="By protocol" note="Last 30 days" action={<CardLink to="/usage">Usage</CardLink>}>
          {protocols.length ? (
            <RankedBars
              data={protocols.map((p) => ({ key: p.protocol, label: protocolLabel(p.protocol), sub: `${num(p.confirmed)} confirmed`, value: p.usd }))}
              format={(v) => usd(v, true)}
            />
          ) : (
            <EmptyNote>No confirmed deposits in the last 30 days. Each protocol shows here with its share once one lands.</EmptyNote>
          )}
        </Panel>
      </div>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} lg:grid-cols-2 xl:grid-cols-3`}>
        <Panel
          title="Needs attention"
          note={attention.length ? `${attention.length} ${attention.length === 1 ? "thing" : "things"}, worst first` : "Nothing right now"}
          className="lg:col-span-2 xl:col-span-1"
        >
          {attention.length ? (
            <ul className="-my-3 divide-y divide-row-line">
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

        <Panel title="From build to chain" note="Last 30 days. Counts only, never a wallet">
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

        <Panel title="Pipeline" note="What the numbers come from" action={<CardLink to="/data">Data health</CardLink>}>
          <dl className="-my-2.5 divide-y divide-row-line text-small">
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
