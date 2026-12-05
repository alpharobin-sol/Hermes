"use client"

import Link from "next/link"
import type { GlobalControls, JupiterStats, RpcProbe, Stamped, Suspect, UsageDay, UsageTotals, ManualIncident } from "@/lib/admin/api"
import { compact, num, pct, shortDay, usd } from "@/lib/admin/format"
import { funnel, protocolLabel, valueByProtocol, valuePerDay } from "@/lib/admin/usage"
import { ColumnChart, RankedBars } from "../charts"
import { useAdminHref } from "../admin-shell"
import { Badge, EmptyNote, ErrorNote, Notice, PageHeader, Panel, Stat, useAdminData } from "../ui"

interface OverviewRoute {
  id: string
  protocol: string
  name: string
  token: string
  stage: "live" | "beta" | null
  status: "live" | "paused" | "delisted"
  reason: string | null
  excludeTopRated: boolean
  incident: ManualIncident | null
  hasRate: boolean
  suspect: Suspect | null
  topRated: boolean
  score: number | null
  apy: number | null
}

interface Overview {
  controls: Stamped<GlobalControls>
  routes: OverviewRoute[]
  usage: { totals: UsageTotals; days: UsageDay[] }
  health: { failing: string[]; rpc: RpcProbe[]; jupiter: JupiterStats; history: { enabled: boolean; lastSnapshot: string | null } }
}

export function OverviewPage() {
  const { data, error } = useAdminData<Overview>("/overview", 30_000)
  const href = useAdminHref()

  if (!data) return error ? <ErrorNote error={error} /> : <PageHeader eyebrow="Overview" title="Hermes at a glance" />

  const { routes, usage, controls, health } = data
  const listed = routes.filter((r) => r.stage && r.status !== "delisted")
  const live = listed.filter((r) => r.status === "live" && r.hasRate && !r.suspect)
  const protocolOf = new Map(routes.map((r) => [r.id, r.protocol]))
  const perDay = valuePerDay(usage.days, 30)
  const protocols = valueByProtocol(usage.days, (id) => protocolOf.get(id))
  const steps = funnel(usage.days)

  const attention: { key: string; tone: "warning" | "critical"; text: string; to: string }[] = []
  if (controls.value.maintenance) attention.push({ key: "maint", tone: "critical", text: "Maintenance mode is on: quotes and deposits are off.", to: "/controls" })
  else if (controls.value.depositsPaused) attention.push({ key: "pause", tone: "critical", text: `All deposits are paused: ${controls.value.pauseReason ?? "no reason given"}.`, to: "/controls" })
  for (const r of routes) {
    if (!r.stage) continue
    if (r.suspect) attention.push({ key: `s-${r.id}`, tone: "critical", text: `${r.name} ${r.token}: rate hidden as suspect (${r.suspect.why}).`, to: "/data" })
    if (r.incident) attention.push({ key: `i-${r.id}`, tone: "warning", text: `${r.name} ${r.token}: incident flagged, ${r.incident.note}`, to: "/safety" })
    if (r.status === "paused") attention.push({ key: `p-${r.id}`, tone: "warning", text: `${r.name} ${r.token} deposits paused: ${r.reason}`, to: "/routes" })
    if (r.status !== "delisted" && !r.hasRate) attention.push({ key: `r-${r.id}`, tone: "warning", text: `${r.name} ${r.token}: no live rate, so it is off the site.`, to: "/data" })
  }
  for (const name of health.failing) attention.push({ key: `f-${name}`, tone: "warning", text: `Source failing: ${name}.`, to: "/data" })
  for (const probe of health.rpc) if (!probe.ok && probe.error !== "Not set") attention.push({ key: `rpc-${probe.name}`, tone: "critical", text: `${probe.name} not answering: ${probe.error}`, to: "/data" })
  if (!health.history.enabled) attention.push({ key: "db", tone: "critical", text: "Rate history isn't recording: check DATABASE_URL.", to: "/data" })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Overview" title="Hermes at a glance" />

      <Panel>
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="label-caps">Value routed into protocols</div>
            <div className="mt-2 text-display-lg font-semibold proportional-nums">{usd(usage.totals.volumeUsd)}</div>
            <div className="mt-1 text-small text-muted-foreground">
              {usage.totals.since
                ? `${num(usage.totals.confirmed)} confirmed deposits, splits and Reroutes since ${shortDay(usage.totals.since)}, at the price when built`
                : "Counting starts with the first deposit built after the admin went live. Nothing before it is counted."}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
            <Stat label="Routes live" value={`${live.length} of ${listed.length}`} sub="Rate in, deposits open" />
            <Stat label="Top rated" value={routes.filter((r) => r.topRated).length} sub={`Score ${controls.value.scoring.topRatedMin} or more`} />
            <Stat label="Paused or delisted" value={routes.filter((r) => r.stage && r.status !== "live").length} />
            <Stat label="Sources failing" value={health.failing.length} sub={health.jupiter.limited ? `Jupiter 429s: ${num(health.jupiter.limited)}` : undefined} />
          </div>
        </div>
      </Panel>

      <Panel title="Needs attention" note={attention.length ? undefined : "Nothing right now"}>
        {attention.length ? (
          <ul className="flex flex-col gap-2">
            {attention.map((item) => (
              <li key={item.key}>
                <Link href={href(item.to)} className="block rounded-[4px] transition-colors hover:bg-secondary/50">
                  <Notice tone={item.tone}>{item.text}</Notice>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyNote>Every listed route has a live rate, nothing is paused and every source answered on its last try.</EmptyNote>
        )}
      </Panel>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Value routed per day" note="Last 30 days, confirmed on chain, in USD at the price when built">
          <ColumnChart data={perDay} format={(v) => usd(v)} axisFormat={(v) => `$${compact(v)}`} label="Value routed per day, last 30 days" tableHead={["Day", "Value routed"]} />
        </Panel>
        <Panel title="By protocol" note="Last 30 days">
          {protocols.length ? (
            <RankedBars
              data={protocols.map((p) => ({ key: p.protocol, label: protocolLabel(p.protocol), sub: `${num(p.confirmed)} confirmed`, value: p.usd }))}
              format={(v) => usd(v, true)}
            />
          ) : (
            <EmptyNote>No confirmed deposits in the last 30 days yet.</EmptyNote>
          )}
        </Panel>
      </div>

      <Panel title="From build to chain" note="Last 30 days: deposits, splits, withdrawals and Reroutes. Counts only, never a wallet.">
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
    </div>
  )
}
