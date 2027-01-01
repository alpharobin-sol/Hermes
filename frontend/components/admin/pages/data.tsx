"use client"

import { cn } from "@/lib/utils"

import { useEffect, useState, type ReactNode } from "react"
import type { GlobalControls, JupiterStats, Outliers, RpcProbe, SourceHealth, Stamped, Suspect, UsageDay, UsageFailure } from "@/lib/admin/api"
import { ago, duration, num, pct } from "@/lib/admin/format"
import { CAUSE_LABEL, RESULT_LABEL } from "@/lib/admin/sends"
import { Badge, EmptyNote, ErrorNote, Field, GUTTER, inputClass, LIST, Notice, PageHeader, Panel, RoleNote, RouteName, Segmented, Stat, StatStrip, Switch, Table, Td, Updated, useAdminAction, useAdminData, useCan } from "../ui"
import { PipelineHealth } from "../pipeline-health"
import { MarketData } from "../market-data"

interface DataHealth {
  sources: SourceHealth[]
  jupiter: JupiterStats
  rpc: RpcProbe[]
  history: { enabled: boolean; lastSnapshot: string | null }
  quotes: { routeId: string; ok: number; failed: number; lastError: string | null }[]
  uptimeS: number
  routes: { id: string; name: string; token: string; apy: number | null; median: number | null; source: string | null; window: string | null; updatedAt: string | null; ageMs: number | null; suspect: Suspect | null; trusted: boolean }[]
  failures: UsageFailure[]
  builds: UsageDay[]
  fills?: { minFills: number; pairs: FillStats[] }
  fits?: { key: string; fits: boolean; at: string }[]
  sends?: { minSends: number; rows: SendStats[]; fees: FeeLevels }
  outcomes?: SendOutcomes
  watch?: WatchReport
}

// The minute watch (12 Dec 2026, after the Hylo exploit): holds now, events in 30 days, each route's normal and lines
interface WatchReport {
  holds: { routeId: string; kind: string; reason: string; since: number; until: number }[]
  events: {
    id: number | null
    routeId: string
    name: string
    kind: "value-jump" | "value-fall" | "fast-outflow" | "collateral" | "exposure" | "program"
    title: string
    detail: string
    measured: number
    normal: number | null
    threshold: number
    hold: boolean
    firstAt: string
    lastAt: string
    clearedAt: string | null
    clearedBy: string | null
  }[]
  normals: { routeId: string; name: string; normal: { up: number | null; down: number | null; outflow: number | null; readings: number } | null; lines: { jump: number; inEpochJump?: number; inEpochLearned?: boolean; fall: number; outflow: number } }[]
  rules: { jumpFloor: number; jumpFactor: number; fallFloor: number; outflowFloor: number; outflowFactor: number; collateralAlert: number; collateralHold: number }
}

// How every send went in the browser over 7 days (Engine IV, 11 Dec 2026), and the send plan learned from it
interface SendOutcomes {
  days: number
  ends: { total: number; landed: number; failed: number; declined: number }
  causes: { cause: string; count: number; reason: string }[]
  wallets: { wallet: string; device: string; total: number; landed: number; failed: number; declined: number }[]
  paths: { via: string; total: number; landed: number; failed: number }[]
  jito: { accepted: number; refused: number; unreachable: number }
  walletSends: { sent: number; failed: number; declined: number }
  routes: { routeId: string; kind: string; total: number; failed: number }[]
  reasons: { result: string; cause: string; reason: string; count: number }[]
  plan: {
    jito: { mode: "on" | "probe"; attempts: number; failed: number; why: string }
    signOnly: { wallet: string; device: string; sends: number; failed: number; why: string }[]
  }
}

// How swaps Hermes built went out and landed over 7 days, per send path and fee level (Engine IV)
interface SendStats {
  via: SentVia
  cu: "high" | "veryHigh"
  tip: "p75" | "p95" | "none"
  landed: number
  dropped: number
  timed: number
  meanMs: number | null
  p50Ms: number | null
  p90Ms: number | null
}

// The fee levels swaps are built at now, each with the counts behind it
interface FeeLevels {
  cu: "high" | "veryHigh"
  tip: "p75" | "p95"
  why: { cu: string; tip: string }
}

type SentVia = "jito" | "jito-rpc" | "rpc" | "wallet"

// One pair and size of swaps Hermes built, over 30 days (Engine IV): what landed against the quote
interface FillStats {
  pair: string
  size: string
  landed: number
  refused: number
  failed: number
  unmeasured: number
  meanBps: number | null
  sdBps: number | null
  minBps: number | null
  maxBps: number | null
  p95Bps: number | null
  meanSlippageBps: number | null
  learned: number
  slippageBps: number | null
  via: Record<SentVia, number>
  paths: { path: string; landed: number; meanBps: number | null }[]
}

function sourceState(s: SourceHealth): { tone: "good" | "warning" | "critical"; label: string } {
  if (s.lastFailureAt && (!s.lastSuccessAt || s.lastFailureAt > s.lastSuccessAt)) {
    return s.lastSuccessAt && Date.now() - s.lastSuccessAt < s.maxStaleMs ? { tone: "warning", label: "Failing, last value kept" } : { tone: "critical", label: "Failing" }
  }
  if (!s.lastSuccessAt) return { tone: "warning", label: "Not read yet" }
  return { tone: "good", label: "OK" }
}

export function DataPage() {
  const { data, error, reload } = useAdminData<DataHealth>("/data", 20_000)
  const routeOf = new Map((data?.routes ?? []).map((r) => [r.id, r]))
  const routeCell = (id: string, sub?: ReactNode) => {
    const r = routeOf.get(id)
    if (r) return <RouteName id={r.id} name={r.name} token={r.token} sub={sub} />
    // A staking token Hermes doesn't route to, from the Solana-wide watch ("sol:<mint>")
    const named = data?.watch?.events.find((event) => event.routeId === id)?.name
    return <span className="font-medium">{named ? (id.startsWith("sol:") ? `${named}, across Solana` : id.startsWith("prog:") ? `${named}, program` : named) : id}</span>
  }
  const problems = (data?.sources ?? []).filter((s) => sourceState(s).tone !== "good").length
  const hidden = (data?.routes ?? []).filter((r) => r.suspect).length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Data health" note="Every source, RPC and rate check behind the numbers" />
      <ErrorNote error={error} />
      {data && (
        <>
          <StatStrip label="Pipeline at a glance" className="md:grid-cols-4">
            <Stat label="API up for" value={duration(data.uptimeS * 1000)} sub="Since the last restart" />
            <Stat
              label="Rate history"
              tone={data.history.enabled ? "good" : "critical"}
              value={data.history.enabled ? "Recording" : "Off"}
              sub={data.history.lastSnapshot ? `Last ${ago(data.history.lastSnapshot)}` : "No snapshot yet"}
            />
            <Stat label="Sources to look at" tone={problems ? "warning" : "good"} value={`${problems} of ${data.sources.length}`} sub={problems ? "Failing or not read yet" : "Every source answers"} />
            <Stat label="Rates hidden" tone={hidden ? "critical" : undefined} value={hidden} sub="Outliers kept off the site" />
          </StatStrip>

          <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
            <Panel title="Providers" note="Only the host shows: the URLs carry API keys">
              <ul className={cn("-my-3 text-small", LIST)}>
                {data.rpc.map((probe) => (
                  <li key={probe.name} className="flex items-center gap-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{probe.name}</div>
                      <div className="truncate text-muted-foreground">{probe.host ?? "Not set"}</div>
                      {probe.error && probe.error !== "Not set" && <div className="mt-0.5 text-destructive">{probe.error}</div>}
                    </div>
                    <div className="hidden text-right tabular-nums sm:block">
                      <div>{probe.latencyMs != null ? `${num(probe.latencyMs)} ms` : "–"}</div>
                      <div className="text-muted-foreground">{probe.slot != null ? `Slot ${num(probe.slot)}` : "No slot"}</div>
                    </div>
                    <div className="w-24 shrink-0 text-right">
                      {probe.ok ? <Badge tone="good">Answering</Badge> : probe.error === "Not set" ? <Badge tone="info">Not set</Badge> : <Badge tone="critical">Down</Badge>}
                    </div>
                  </li>
                ))}
                <li className="flex items-center gap-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">Jupiter</div>
                    <div className="text-muted-foreground">
                      {num(data.jupiter.ok)} ok, {num(data.jupiter.limited)} rate-limited, {num(data.jupiter.failed)} failed
                    </div>
                    {data.jupiter.queue.swap?.perMinute && (
                      <div className="mt-0.5 text-muted-foreground">
                        Swap API: {num(data.jupiter.queue.swap.lastMinute)} of {num(data.jupiter.queue.swap.perMinute)} calls this minute
                        {data.jupiter.queue.swap.background > 0 && `, ${num(data.jupiter.queue.swap.background)} background waiting`}
                      </div>
                    )}
                    {data.jupiter.lastError && (
                      <div className="mt-0.5 text-muted-foreground">
                        Last error {ago(data.jupiter.lastErrorAt)}: {data.jupiter.lastError}
                      </div>
                    )}
                  </div>
                  <div className="hidden text-right tabular-nums sm:block">
                    <div>{data.jupiter.queue.active} running</div>
                    <div className="text-muted-foreground">{data.jupiter.queue.waiting} waiting</div>
                  </div>
                  <div className="w-24 shrink-0 text-right">
                    <Badge tone={data.jupiter.lastOkAt ? "good" : "warning"}>{data.jupiter.lastOkAt ? "Answering" : "No call yet"}</Badge>
                  </div>
                </li>
              </ul>
            </Panel>
            <OutlierSettings />
          </div>

          {data.watch && <WatchPanel watch={data.watch} routeCell={routeCell} onChange={() => void reload()} />}

          <SourcesPanel sources={data.sources} />

          <Panel title="Rates" note="Each route's APY against its 24-hour median. A suspect rate is hidden until it settles or you trust it on Routes">
            <Table head={["Route", "APY", "24 h median", "Read", "Window", "Source", "Check"]}>
              {data.routes.map((r) => (
                <tr key={r.id}>
                  <Td>
                    <RouteName id={r.id} name={r.name} token={r.token} />
                  </Td>
                  <Td className="tabular-nums">{r.suspect ? pct(r.suspect.apy) : pct(r.apy)}</Td>
                  <Td className="tabular-nums">{pct(r.median)}</Td>
                  <Td>{r.ageMs != null ? `${duration(r.ageMs)} ago` : "–"}</Td>
                  <Td className="text-muted-foreground">{r.window ?? "Today"}</Td>
                  <Td className="text-muted-foreground">{r.source ?? "–"}</Td>
                  <Td>
                    {r.suspect ? (
                      <Badge tone="critical">Hidden: {r.suspect.why}</Badge>
                    ) : r.trusted ? (
                      <Badge tone="warning">Trusted by hand</Badge>
                    ) : r.apy == null ? (
                      <Badge tone="warning">No rate</Badge>
                    ) : (
                      <Badge tone="good">OK</Badge>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </Panel>

          <div className={`flex flex-col ${GUTTER}`}>
            <Panel title="Live quotes" note="Since the last restart, per route">
              {data.quotes.length ? (
                <Table head={["Route", "Quoted", "Failed", "Failure rate", "Last error"]}>
                  {[...data.quotes]
                    .sort((a, b) => b.failed / Math.max(1, b.ok + b.failed) - a.failed / Math.max(1, a.ok + a.failed))
                    .map((q) => (
                      <tr key={q.routeId}>
                        <Td>{routeCell(q.routeId)}</Td>
                        <Td className="tabular-nums">{num(q.ok)}</Td>
                        <Td className="tabular-nums">{num(q.failed)}</Td>
                        <Td className="tabular-nums">{pct(q.failed / Math.max(1, q.ok + q.failed), 1)}</Td>
                        <Td className="text-muted-foreground">
                          <span className="block max-w-[260px] truncate" title={q.lastError ?? undefined}>
                            {q.lastError ?? "–"}
                          </span>
                        </Td>
                      </tr>
                    ))}
                </Table>
              ) : (
                <EmptyNote>No quotes since the last restart</EmptyNote>
              )}
            </Panel>
            <BuildFailures failures={data.failures} builds={data.builds} routeCell={routeCell} nameOf={new Map([...routeOf].map(([id, r]) => [id, `${r.name} ${r.token}`]))} />
            {data.fills && <FillsPanel minFills={data.fills.minFills} pairs={data.fills.pairs} fits={data.fits ?? []} />}
            {data.sends && <SendsPanel minSends={data.sends.minSends} rows={data.sends.rows} fees={data.sends.fees} />}
            {data.outcomes && <SendOutcomesPanel outcomes={data.outcomes} routeCell={routeCell} />}
          </div>
        </>
      )}
      <PipelineHealth />
      <MarketData />
    </div>
  )
}

const WATCH_KINDS: Record<WatchReport["events"][number]["kind"], string> = {
  "value-jump": "Value jump",
  "value-fall": "Value fall",
  "fast-outflow": "Fast outflow",
  collateral: "Collateral",
  exposure: "Exposure",
  program: "Program code",
}

function WatchPanel({ watch, routeCell, onChange }: { watch: WatchReport; routeCell: (id: string, sub?: ReactNode) => ReactNode; onChange: () => void }) {
  const operator = useCan("operator")
  const { busy, error, run } = useAdminAction()
  const lift = async (routeId: string) => {
    if (await run(`/routes/${encodeURIComponent(routeId)}/hold`, "DELETE")) onChange()
  }
  const r = watch.rules
  const learned = watch.normals.filter((n) => n.normal && n.normal.readings >= 1000).length
  return (
    <Panel
      title="Minute watch"
      note={`Every minute, after the rates: a value jump of ${pct(r.jumpFloor, 2)} or ${r.jumpFactor} times the route's largest in 30 days, a fall of ${pct(r.fallFloor, 2)}, ${pct(r.outflowFloor, 0)} of deposits gone in 30 minutes, collateral off its price worth ${pct(r.collateralAlert, 1)} of the route (a hold from ${pct(r.collateralHold, 0)}). Added after Hylo, 11 Dec`}
    >
      <div className="flex flex-col gap-5">
        <ErrorNote error={error} />
        {watch.holds.length ? (
          <ul className={cn("-my-3 text-small", LIST)}>
            {watch.holds.map((hold) => (
              <li key={hold.routeId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 flex-1">{routeCell(hold.routeId, hold.reason)}</div>
                <div className="text-muted-foreground">Until {new Date(hold.until).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC</div>
                <Badge tone="critical" icon="paused">
                  Deposits held
                </Badge>
                {operator && (
                  <button type="button" disabled={busy} onClick={() => void lift(hold.routeId)} className="btn-frame pill-32 text-small">
                    Lift hold
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Notice tone="good">No route is held. Deposits are open wherever the admin's controls allow</Notice>
        )}
        <RoleNote min="operator" />
        {watch.events.length ? (
          <Table head={["Route", "Sign", "Measured", "Normal", "Line", "First seen", "State"]}>
            {watch.events.map((event) => (
              <tr key={event.id ?? `${event.routeId}-${event.kind}-${event.firstAt}`}>
                <Td>{routeCell(event.routeId)}</Td>
                <Td>
                  <div className="font-medium">{WATCH_KINDS[event.kind]}</div>
                  <div className="max-w-[360px] truncate text-muted-foreground" title={event.detail}>
                    {event.title}
                  </div>
                </Td>
                {/* A program sign measures slots since the last deploy, not a share: it has no normal or line */}
                <Td className="tabular-nums">{event.kind === "program" ? (event.measured ? `${num(event.measured)} slots on` : "New authority") : pct(event.measured, 2)}</Td>
                <Td className="tabular-nums text-muted-foreground">{event.kind !== "program" && event.normal != null ? pct(event.normal, 3) : "–"}</Td>
                <Td className="tabular-nums text-muted-foreground">{event.kind === "program" ? "–" : pct(event.threshold, 2)}</Td>
                <Td>{ago(event.firstAt)}</Td>
                <Td>
                  {event.clearedAt ? (
                    <Badge tone="info" icon="off">
                      Lifted{event.clearedBy ? ` by ${event.clearedBy}` : ""}
                    </Badge>
                  ) : event.hold ? (
                    <Badge tone="warning" icon="paused">
                      Held deposits
                    </Badge>
                  ) : (
                    <Badge tone="info" icon="alert">
                      Alert only
                    </Badge>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <EmptyNote>Nothing seen in 30 days</EmptyNote>
        )}
        <details className="text-small">
          <summary className="cursor-pointer text-muted-foreground">
            Each route's lines ({learned} of {watch.normals.length} learned from 30 days of readings, the rest on the floors)
          </summary>
          <Table className="mt-3" head={["Route", "Largest rise", "Largest fall", "Largest 30 min outflow", "Readings", "Jump line", "In-epoch line", "Fall line", "Outflow line"]}>
            {watch.normals.map((n) => (
              <tr key={n.routeId}>
                <Td>{routeCell(n.routeId)}</Td>
                <Td className="tabular-nums">{n.normal?.up != null ? pct(n.normal.up, 3) : "–"}</Td>
                <Td className="tabular-nums">{n.normal?.down != null ? pct(n.normal.down, 3) : "–"}</Td>
                <Td className="tabular-nums">{n.normal?.outflow != null ? pct(n.normal.outflow, 2) : "–"}</Td>
                <Td className="tabular-nums text-muted-foreground">{n.normal ? num(n.normal.readings) : "–"}</Td>
                <Td className="tabular-nums">{pct(n.lines.jump, 2)}</Td>
                <Td className={n.lines.inEpochLearned ? "tabular-nums" : "tabular-nums text-muted-foreground"}>{pct(n.lines.inEpochJump ?? n.lines.jump, 2)}</Td>
                <Td className="tabular-nums">{pct(n.lines.fall, 2)}</Td>
                <Td className="tabular-nums">{pct(n.lines.outflow, 0)}</Td>
              </tr>
            ))}
          </Table>
        </details>
      </div>
    </Panel>
  )
}

function BuildFailures({ failures, builds, nameOf, routeCell }: { failures: UsageFailure[]; builds: UsageDay[]; nameOf: Map<string, string>; routeCell: (id: string) => ReactNode }) {
  const byRoute = new Map<string, { built: number; simulation: number; build: number; refused: number }>()
  const entry = (id: string) => byRoute.get(id) ?? { built: 0, simulation: 0, build: 0, refused: 0 }
  for (const row of builds) {
    const e = entry(row.routeId)
    e.built += row.built
    byRoute.set(row.routeId, e)
  }
  for (const f of failures) {
    if (f.stage === "quote") continue
    const e = entry(f.routeId)
    e[f.stage] += f.count
    byRoute.set(f.routeId, e)
  }
  const rows = [...byRoute.entries()].sort((a, b) => b[1].simulation + b[1].build - (a[1].simulation + a[1].build))
  const reasons = failures.filter((f) => f.stage === "simulation" || f.stage === "build").slice(0, 12)

  return (
    <Panel title="Builds" note="Last 7 days. Refused: Hermes said no on purpose (amount, balance, a cap, a pause)">
      {rows.length ? (
        <>
          <Table head={["Route", "Built", "Simulation failed", "Build failed", "Refused", "Failure rate"]}>
            {rows.map(([id, e]) => {
              const tries = e.built + e.simulation + e.build
              return (
                <tr key={id}>
                  <Td>{routeCell(id)}</Td>
                  <Td className="tabular-nums">{num(e.built)}</Td>
                  <Td className="tabular-nums">{num(e.simulation)}</Td>
                  <Td className="tabular-nums">{num(e.build)}</Td>
                  <Td className="tabular-nums text-muted-foreground">{num(e.refused)}</Td>
                  <Td className="tabular-nums">{tries ? pct((e.simulation + e.build) / tries, 1) : "–"}</Td>
                </tr>
              )
            })}
          </Table>
          {reasons.length > 0 && (
            <div className="mt-5 border-t border-row-line pt-5">
              <div className="mb-2 text-small font-medium">Top reasons</div>
              <ul className="flex flex-col gap-2 text-small">
                {reasons.map((f, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="min-w-0">
                      <span className="font-medium">{nameOf.get(f.routeId) ?? f.routeId}</span> <span className="text-muted-foreground">({f.stage}) {f.reason}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{num(f.count)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <EmptyNote>No builds in the last 7 days</EmptyNote>
      )}
    </Panel>
  )
}

const bps = (value: number | null) => (value == null ? "–" : `${value > 0 ? "" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)} bps`)

const VIA_LABEL: Record<SentVia, string> = { jito: "Jito", "jito-rpc": "Jito, then RPC", rpc: "RPC", wallet: "Wallet" }

// Engine IV: every swap Hermes built and saw land, against its quote, and the slippage that taught Hermes to set
function FillsPanel({ minFills, pairs, fits }: { minFills: number; pairs: FillStats[]; fits: { key: string; fits: boolean; at: string }[] }) {
  const landed = pairs.reduce((s, p) => s + p.landed, 0)
  const refused = pairs.reduce((s, p) => s + p.refused, 0)
  const set = pairs.filter((p) => p.slippageBps != null).length
  return (
    <Panel
      title="Swap fills"
      note={`Last 30 days. Short: how far what landed fell short of the quote (below zero: more than quoted). Hermes sets a pair's slippage from its own fills after ${minFills} landed swaps with under 2% refused`}
    >
      {pairs.length ? (
        <>
          <div className="mb-4 text-small text-muted-foreground">
            {num(landed)} landed, {num(refused)} refused for slippage. Slippage set from fills on {num(set)} of {num(pairs.length)} pairs and sizes, Jupiter&apos;s estimate on the rest.
          </div>
          <Table head={["Swap", "Size", "Landed", "Short, mean", "95th percentile", "Refused", "Slippage now", "Sent"]}>
            {pairs.map((p) => {
              const sent = (Object.keys(VIA_LABEL) as SentVia[]).filter((v) => p.via[v] > 0)
              return (
                <tr key={`${p.pair}|${p.size}`}>
                  <Td className="font-medium">
                    <span title={p.paths.map((x) => `${x.path}: ${x.landed}`).join("\n") || undefined}>{p.pair.replace(">", " → ")}</span>
                  </Td>
                  <Td>{p.size}</Td>
                  <Td className="tabular-nums">{num(p.landed)}</Td>
                  <Td className="tabular-nums">
                    {bps(p.meanBps)}
                    {p.sdBps != null && <span className="text-muted-foreground"> ± {p.sdBps.toFixed(1)}</span>}
                  </Td>
                  <Td className="tabular-nums">{p.p95Bps == null ? "–" : `Up to ${bps(p.p95Bps)}`}</Td>
                  <Td className="tabular-nums">{num(p.refused)}</Td>
                  <Td>
                    {p.slippageBps != null ? (
                      <Badge tone="good">{bps(p.slippageBps)} from fills</Badge>
                    ) : (
                      <span className="text-muted-foreground">
                        Jupiter&apos;s estimate{p.landed < minFills ? `, ${minFills - p.landed} more to learn` : ""}
                      </span>
                    )}
                  </Td>
                  <Td className="text-muted-foreground">{sent.length ? sent.map((v) => `${VIA_LABEL[v]} ${p.via[v]}`).join(", ") : "–"}</Td>
                </tr>
              )
            })}
          </Table>
        </>
      ) : (
        <EmptyNote>No swap has landed since fills started counting</EmptyNote>
      )}
      <div className="mt-5 border-t border-row-line pt-5">
        <div className="mb-2 text-small font-medium">One signature, learned today</div>
        {fits.length ? (
          <ul className="flex flex-col gap-2 text-small">
            {fits.map((f) => (
              <li key={f.key} className="flex justify-between gap-3">
                <span className="min-w-0 truncate text-muted-foreground">{f.key}</span>
                <span className="shrink-0">{f.fits ? <Badge tone="good">Fits one</Badge> : <Badge tone="warning">Steps</Badge>}</span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyNote>No chain built in the last day</EmptyNote>
        )}
      </div>
    </Panel>
  )
}

const CU_LABEL = { high: "High", veryHigh: "Very high" } as const
const TIP_LABEL = { p75: "75th percentile", p95: "95th percentile", none: "No tip" } as const
const seconds = (ms: number | null) => (ms == null ? "–" : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`)

// Engine IV: how each swap went out and whether it landed, and the fee levels Hermes picked from that
function SendsPanel({ minSends, rows, fees }: { minSends: number; rows: SendStats[]; fees: FeeLevels }) {
  const landed = rows.reduce((s, r) => s + r.landed, 0)
  const dropped = rows.reduce((s, r) => s + r.dropped, 0)
  return (
    <Panel
      title="How swaps land"
      note={`Last 7 days. Time: from the send to the browser seeing it land, the median and 9 in 10 as the upper edge of their bin. Each fee level is judged after ${minSends} sends at the lower one`}
    >
      <div className="mb-4 grid gap-3 text-small sm:grid-cols-2">
        <div className="rounded-field bg-plate p-4">
          <div className="label-caps text-muted-foreground">Jito tip now</div>
          <div className="mt-1 font-medium">{TIP_LABEL[fees.tip]}</div>
          <div className="mt-1 text-muted-foreground">{fees.why.tip}</div>
        </div>
        <div className="rounded-field bg-plate p-4">
          <div className="label-caps text-muted-foreground">Priority fee now</div>
          <div className="mt-1 font-medium">Jupiter&apos;s {CU_LABEL[fees.cu].toLowerCase()} level</div>
          <div className="mt-1 text-muted-foreground">{fees.why.cu}</div>
        </div>
      </div>
      {rows.length ? (
        <>
          <div className="mb-4 text-small text-muted-foreground">
            {num(landed)} landed, {num(dropped)} never landed.
          </div>
          <Table head={["Sent", "Tip", "Priority fee", "Landed", "Never landed", "Median", "9 in 10"]}>
            {rows.map((r) => (
              <tr key={`${r.via}|${r.cu}|${r.tip}`}>
                <Td className="font-medium">{VIA_LABEL[r.via] ?? r.via}</Td>
                <Td>{TIP_LABEL[r.tip] ?? r.tip}</Td>
                <Td>{CU_LABEL[r.cu] ?? r.cu}</Td>
                <Td className="tabular-nums">{num(r.landed)}</Td>
                <Td className="tabular-nums">{num(r.dropped)}</Td>
                <Td className="tabular-nums">{r.p50Ms == null ? "–" : `Within ${seconds(r.p50Ms)}`}</Td>
                <Td className="tabular-nums">{r.p90Ms == null ? (r.timed ? "Over a minute" : "–") : `Within ${seconds(r.p90Ms)}`}</Td>
              </tr>
            ))}
          </Table>
        </>
      ) : (
        <EmptyNote>No swap has gone out since sends started counting</EmptyNote>
      )}
    </Panel>
  )
}

const DEVICE_LABEL: Record<string, string> = {
  phone: "Phone",
  "phone-desktop": "Phone, desktop mode",
  tablet: "Tablet",
  "tablet-desktop": "Tablet, desktop mode",
  computer: "Computer",
  unknown: "Unknown",
}
const KIND_LABEL: Record<string, string> = { deposit: "Deposit", pay: "Pay with", split: "Split", withdraw: "Withdraw", move: "Reroute", gift: "Claim link made", claim: "Claim link claimed" }
const share = (part: number, whole: number) => (whole ? pct(part / whole, 0) : "–")

// Engine IV: how every send went in the browser, where the failed ones stopped and why, and how Hermes sends now.
// Rows that stack, not tables: on a phone the reason and the counts stay in view without scrolling sideways.
function SendOutcomesPanel({ outcomes: everySend, routeCell }: { outcomes: SendOutcomes; routeCell: (id: string, sub?: ReactNode) => ReactNode }) {
  const [source, setSource] = useState<"all" | "web" | "android">("all")
  return (
    <Panel
      title="Why sends fail"
      note={`Last ${everySend.days} days, from the browser and the Android app: how each send ended, where the rest stopped and why, by wallet app and screen. Never the wallet address`}
    >
      <div className="mb-4 flex flex-col items-start gap-2">
        <Segmented
          label="Sent from"
          value={source}
          onChange={setSource}
          options={[
            { value: "all", label: "All" },
            { value: "web", label: "Website" },
            { value: "android", label: "Android" },
          ]}
        />
        {source !== "all" && <p className="text-small text-muted-foreground">Sends are told apart from 27 December 2026. Earlier ones show only under All</p>}
      </div>
      {source === "all" ? <SendOutcomesBody outcomes={everySend} routeCell={routeCell} /> : <SourceSends key={source} source={source} routeCell={routeCell} />}
    </Panel>
  )
}

function SourceSends({ source, routeCell }: { source: "web" | "android"; routeCell: (id: string, sub?: ReactNode) => ReactNode }) {
  const { data, error } = useAdminData<SendOutcomes>(`/sends?source=${source}`, 60_000)
  if (data) return <SendOutcomesBody outcomes={data} routeCell={routeCell} />
  return error ? <ErrorNote error={error} /> : <EmptyNote>Loading</EmptyNote>
}

function SendOutcomesBody({ outcomes, routeCell }: { outcomes: SendOutcomes; routeCell: (id: string, sub?: ReactNode) => ReactNode }) {
  const { ends, jito, walletSends, plan } = outcomes
  const jitoTried = jito.accepted + jito.refused + jito.unreachable
  const walletTried = walletSends.sent + walletSends.failed
  return (
    <>
      <div className="mb-4 grid grid-cols-1 gap-3 text-small sm:grid-cols-2">
        <div className="rounded-field bg-plate p-4">
          <div className="label-caps text-muted-foreground">Jito now</div>
          <div className="mt-1 font-medium">{plan.jito.mode === "on" ? "Every swap tries Jito first" : "Most swaps skip Jito"}</div>
          <div className="mt-1 text-muted-foreground">{plan.jito.why}</div>
        </div>
        <div className="rounded-field bg-plate p-4">
          <div className="label-caps text-muted-foreground">Wallets that sign only</div>
          {plan.signOnly.length ? (
            <ul className="mt-1 flex flex-col gap-2">
              {plan.signOnly.map((w) => (
                <li key={`${w.wallet}|${w.device}`}>
                  <div className="font-medium">
                    {w.wallet} · {DEVICE_LABEL[w.device] ?? w.device}
                  </div>
                  <div className="text-muted-foreground">{w.why}</div>
                </li>
              ))}
            </ul>
          ) : (
            <>
              <div className="mt-1 font-medium">None</div>
              <div className="mt-1 text-muted-foreground">No wallet app&apos;s own send failed more than 1 in 10 times on a kind of screen this week.</div>
            </>
          )}
        </div>
      </div>
      {ends.total ? (
        <>
          <div className="mb-4 text-small text-muted-foreground">
            {num(ends.total)} sends: {num(ends.landed)} landed, {num(ends.failed)} failed ({share(ends.failed, ends.total - ends.declined)} of those not declined),{" "}
            {num(ends.declined)} declined in the wallet.
            {jitoTried > 0 && ` Jito took ${num(jito.accepted)} of ${num(jitoTried)}, refused ${num(jito.refused)}, didn't answer ${num(jito.unreachable)}.`}
            {walletTried > 0 && ` Wallets' own sends: ${num(walletSends.sent)} sent, ${num(walletSends.failed)} failed.`}
          </div>
          <div className="text-small font-medium">Where they stopped</div>
          {outcomes.reasons.length ? (
            <ul className={cn("mb-5 text-small", LIST)}>
              {outcomes.reasons.map((r) => (
                <li key={`${r.result}|${r.cause}|${r.reason}`} className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <div className="font-medium">
                      {RESULT_LABEL[r.result] ?? r.result} · {CAUSE_LABEL[r.cause] ?? r.cause}
                    </div>
                    <div className="mt-0.5 break-words text-muted-foreground">{r.reason || "No reason given"}</div>
                  </div>
                  <div className="shrink-0 text-right font-medium tabular-nums">{num(r.count)}</div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>Every send that wasn&apos;t declined landed</EmptyNote>
          )}
          <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
            <div className="min-w-0">
              <div className="text-small font-medium">By wallet app and screen</div>
              <ul className={cn("mb-5 text-small", LIST)}>
                {outcomes.wallets.map((w) => (
                  <li key={`${w.wallet}|${w.device}`} className="flex items-start justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <div className="font-medium">{w.wallet}</div>
                      <div className="mt-0.5 text-muted-foreground">{DEVICE_LABEL[w.device] ?? w.device}</div>
                    </div>
                    {w.total > w.declined ? (
                      <div className="shrink-0 text-right tabular-nums">
                        <div className={w.failed ? "font-medium" : undefined}>
                          {num(w.failed)} of {num(w.total - w.declined)} failed
                        </div>
                        <div className="mt-0.5 text-muted-foreground">
                          {share(w.failed, w.total - w.declined)}
                          {w.declined > 0 && `, ${num(w.declined)} declined`}
                        </div>
                      </div>
                    ) : (
                      <div className="shrink-0 text-right tabular-nums">
                        <div>{num(w.declined)} declined</div>
                        <div className="mt-0.5 text-muted-foreground">None sent</div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            {outcomes.routes.length > 0 && (
              <div className="min-w-0">
                <div className="text-small font-medium">Routes with failed sends</div>
                <ul className={cn("text-small", LIST)}>
                  {outcomes.routes.map((r) => (
                    <li key={`${r.kind}|${r.routeId}`} className="flex items-center justify-between gap-4 py-3">
                      <div className="min-w-0">{routeCell(r.routeId, KIND_LABEL[r.kind] ?? r.kind)}</div>
                      <div className="shrink-0 text-right tabular-nums">
                        {num(r.failed)} of {num(r.total)} failed
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </>
      ) : (
        <EmptyNote>No send reported in this range</EmptyNote>
      )}
    </>
  )
}

function OutlierSettings() {
  const { data, reload } = useAdminData<Stamped<GlobalControls>>("/controls")
  const [draft, setDraft] = useState<Outliers | null>(null)
  const { busy, error, run } = useAdminAction()
  const owner = useCan("owner")
  useEffect(() => {
    if (data) setDraft(data.value.outliers)
  }, [data])
  if (!data || !draft) return null

  async function save() {
    if (await run("/controls/outliers", "PUT", draft)) void reload()
  }

  return (
    <Panel title="Outlier check" note="Hides a rate that jumps far from its own history, like 5% to 500%" action={<Updated at={data.updatedAt} by={data.updatedBy} />}>
      <div className="flex items-center justify-between gap-4">
        <span className="text-small font-semibold">Hide suspect rates</span>
        <Switch checked={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} label="Hide suspect rates" disabled={!owner} />
      </div>
      <div className="mt-5 grid gap-4 md:grid-cols-3">
        <Field label="Times the median" hint="And at least the jump below">
          <input className={inputClass} type="number" step={0.5} min={1.5} value={draft.factor} disabled={!owner} onChange={(e) => setDraft({ ...draft, factor: Number(e.target.value) })} />
        </Field>
        <Field label="Jump of at least" hint="In points: 15 means 5% to 20%">
          <input className={inputClass} type="number" step={1} min={0} value={Math.round(draft.minJump * 1000) / 10} disabled={!owner} onChange={(e) => setDraft({ ...draft, minJump: Number(e.target.value) / 100 })} />
        </Field>
        <Field label="Never above (%)" hint="Any APY over this is hidden">
          <input className={inputClass} type="number" step={10} min={10} value={Math.round(draft.ceiling * 100)} disabled={!owner} onChange={(e) => setDraft({ ...draft, ceiling: Number(e.target.value) / 100 })} />
        </Field>
      </div>
      {error && <Notice tone="critical" className="mt-3">{error}</Notice>}
      <button type="button" disabled={busy || !owner} onClick={() => void save()} className="btn-teal mt-5 text-body">
        Save check
      </button>
      <RoleNote min="owner" />
    </Panel>
  )
}

// Ninety-odd reads: the ones in trouble first, the healthy ones folded
function SourcesPanel({ sources }: { sources: SourceHealth[] }) {
  const [show, setShow] = useState<"look" | "all">("look")
  const rows = sources.map((s) => ({ s, state: sourceState(s) }))
  const problems = rows.filter((r) => r.state.tone !== "good")
  const shown = show === "all" ? [...problems, ...rows.filter((r) => r.state.tone === "good")] : problems
  return (
    <Panel
      title="Sources"
      note="Every cached read. A failing source keeps its last value until it goes stale, then its routes drop off"
      action={
        <Segmented
          size="sm"
          label="Sources shown"
          value={show}
          onChange={setShow}
          options={[
            { value: "look", label: `To look at ${problems.length}` },
            { value: "all", label: `All ${rows.length}` },
          ]}
        />
      }
    >
      {shown.length > 0 ? (
        <Table head={["Source", "State", "Last good", "Last failure", "Reads", "Last error"]}>
          {shown.map(({ s, state }) => (
            <tr key={s.name}>
              <Td className="font-medium">{s.name}</Td>
              <Td>
                <Badge tone={state.tone}>{state.label}</Badge>
              </Td>
              <Td>{ago(s.lastSuccessAt)}</Td>
              <Td>{s.lastFailureAt ? ago(s.lastFailureAt) : "–"}</Td>
              <Td className="tabular-nums">
                {num(s.successes)} ok, {num(s.failures)} failed
              </Td>
              <Td className="text-muted-foreground">
                <span className="block max-w-[360px] truncate" title={s.lastError ?? undefined}>
                  {s.lastError ?? "–"}
                </span>
              </Td>
            </tr>
          ))}
        </Table>
      ) : (
        <div className="flex flex-col gap-2">
          <Badge tone="good">All {rows.length} sources answer</Badge>
          <EmptyNote>Protocol APIs, chain reads, Jupiter prices and DefiLlama all answered on their last try</EmptyNote>
        </div>
      )}
    </Panel>
  )
}
