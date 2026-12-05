"use client"

import { useEffect, useState } from "react"
import type { GlobalControls, JupiterStats, Outliers, RpcProbe, SourceHealth, Stamped, Suspect, UsageDay, UsageFailure } from "@/lib/admin/api"
import { ago, duration, num, pct } from "@/lib/admin/format"
import { Badge, EmptyNote, ErrorNote, Field, inputClass, Notice, PageHeader, Panel, RoleNote, Stat, Switch, Table, Td, Updated, useAdminAction, useAdminData, useCan } from "../ui"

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
}

function sourceState(s: SourceHealth): { tone: "good" | "warning" | "critical"; label: string } {
  if (s.lastFailureAt && (!s.lastSuccessAt || s.lastFailureAt > s.lastSuccessAt)) {
    return s.lastSuccessAt && Date.now() - s.lastSuccessAt < s.maxStaleMs ? { tone: "warning", label: "Failing, last value kept" } : { tone: "critical", label: "Failing" }
  }
  if (!s.lastSuccessAt) return { tone: "warning", label: "Not read yet" }
  return { tone: "good", label: "OK" }
}

export function DataPage() {
  const { data, error } = useAdminData<DataHealth>("/data", 20_000)
  const nameOf = new Map((data?.routes ?? []).map((r) => [r.id, `${r.name} ${r.token}`]))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Data pipeline" title="Data health" />
      <ErrorNote error={error} />
      {data && (
        <>
          <Panel>
            <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
              <Stat label="API up for" value={duration(data.uptimeS * 1000)} sub="Since the last restart" />
              <Stat label="Rate history" value={data.history.enabled ? "Recording" : "Off"} sub={data.history.lastSnapshot ? `Last ${ago(data.history.lastSnapshot)}` : "No snapshot yet"} />
              <Stat label="Jupiter calls" value={num(data.jupiter.ok)} sub={`${num(data.jupiter.limited)} rate-limited, ${num(data.jupiter.failed)} failed`} />
              <Stat label="Jupiter queue" value={`${data.jupiter.queue.active} running`} sub={`${data.jupiter.queue.waiting} waiting`} />
            </div>
            {data.jupiter.lastError && (
              <p className="mt-4 text-small text-muted-foreground">
                Jupiter's last error {ago(data.jupiter.lastErrorAt)}: {data.jupiter.lastError}
              </p>
            )}
          </Panel>

          <Panel title="RPC providers" note="Only the host shows: the URLs carry API keys">
            <div className="grid gap-4 md:grid-cols-2">
              {data.rpc.map((probe) => (
                <div key={probe.name} className="rounded-[4px] border border-hairline p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-body font-semibold">{probe.name}</div>
                      <div className="truncate text-small text-muted-foreground">{probe.host ?? "Not set"}</div>
                    </div>
                    {probe.ok ? <Badge tone="good">Answering</Badge> : probe.error === "Not set" ? <Badge tone="warning">Not set</Badge> : <Badge tone="critical">Down</Badge>}
                  </div>
                  <div className="mt-3 flex gap-6 text-small">
                    <span>
                      <span className="text-muted-foreground">Latency </span>
                      <span className="font-semibold tabular-nums">{probe.latencyMs != null ? `${probe.latencyMs} ms` : "–"}</span>
                    </span>
                    <span>
                      <span className="text-muted-foreground">Slot </span>
                      <span className="font-semibold tabular-nums">{probe.slot != null ? num(probe.slot) : "–"}</span>
                    </span>
                  </div>
                  {probe.error && probe.error !== "Not set" && <p className="mt-2 text-small text-destructive">{probe.error}</p>}
                </div>
              ))}
            </div>
          </Panel>

          <SourcesPanel sources={data.sources} />

          <Panel title="Rates" note="Each route's APY against its 24-hour median in Hermes's history. A suspect rate is hidden from the site until it settles or you trust it on the Routes page.">
            <Table head={["Route", "APY", "24 h median", "Read", "Window", "Source", "Check"]}>
              {data.routes.map((r) => (
                <tr key={r.id}>
                  <Td className="font-medium">
                    {r.name} <span className="text-muted-foreground">{r.token}</span>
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

          <OutlierSettings />

          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-2">
            <Panel title="Live quotes" note="Since the last restart, per route">
              {data.quotes.length ? (
                <Table head={["Route", "Quoted", "Failed", "Failure rate", "Last error"]}>
                  {[...data.quotes]
                    .sort((a, b) => b.failed / Math.max(1, b.ok + b.failed) - a.failed / Math.max(1, a.ok + a.failed))
                    .map((q) => (
                      <tr key={q.routeId}>
                        <Td className="font-medium">{nameOf.get(q.routeId) ?? q.routeId}</Td>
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
                <EmptyNote>No quotes since the last restart.</EmptyNote>
              )}
            </Panel>
            <BuildFailures failures={data.failures} builds={data.builds} nameOf={nameOf} />
          </div>
        </>
      )}
    </div>
  )
}

function BuildFailures({ failures, builds, nameOf }: { failures: UsageFailure[]; builds: UsageDay[]; nameOf: Map<string, string> }) {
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
    <Panel title="Builds" note="Last 7 days. Refused: Hermes said no on purpose (amount, balance, a cap, a pause).">
      {rows.length ? (
        <>
          <Table head={["Route", "Built", "Simulation failed", "Build failed", "Refused", "Failure rate"]}>
            {rows.map(([id, e]) => {
              const tries = e.built + e.simulation + e.build
              return (
                <tr key={id}>
                  <Td className="font-medium">{nameOf.get(id) ?? id}</Td>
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
            <div className="mt-5">
              <div className="label-caps mb-2">Top reasons</div>
              <ul className="flex flex-col gap-1.5 text-small">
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
        <EmptyNote>No builds in the last 7 days.</EmptyNote>
      )}
    </Panel>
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
        <span className="text-body font-semibold">Hide suspect rates</span>
        <Switch checked={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} label="Hide suspect rates" disabled={!owner} />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Field label="Times the median" hint="And at least the jump below">
          <input className={inputClass} type="number" step={0.5} min={1.5} value={draft.factor} disabled={!owner} onChange={(e) => setDraft({ ...draft, factor: Number(e.target.value) })} />
        </Field>
        <Field label="Jump of at least (points)" hint="15 means 5% to 20%">
          <input className={inputClass} type="number" step={1} min={0} value={Math.round(draft.minJump * 1000) / 10} disabled={!owner} onChange={(e) => setDraft({ ...draft, minJump: Number(e.target.value) / 100 })} />
        </Field>
        <Field label="Never above (%)" hint="Any APY over this is hidden">
          <input className={inputClass} type="number" step={10} min={10} value={Math.round(draft.ceiling * 100)} disabled={!owner} onChange={(e) => setDraft({ ...draft, ceiling: Number(e.target.value) / 100 })} />
        </Field>
      </div>
      {error && <Notice tone="critical" className="mt-3">{error}</Notice>}
      <button type="button" disabled={busy || !owner} onClick={() => void save()} className="btn-teal mt-5 h-10 px-5 text-body">
        Save check
      </button>
      <RoleNote min="owner" />
    </Panel>
  )
}

// Ninety-odd reads: the ones in trouble first, the healthy ones folded
function SourcesPanel({ sources }: { sources: SourceHealth[] }) {
  const [all, setAll] = useState(false)
  const rows = sources.map((s) => ({ s, state: sourceState(s) }))
  const problems = rows.filter((r) => r.state.tone !== "good")
  const shown = all ? [...problems, ...rows.filter((r) => r.state.tone === "good")] : problems
  return (
    <Panel
      title="Sources"
      note="Every cached read: protocol APIs, chain reads, Jupiter prices, DefiLlama. A failing source keeps its last value until it goes stale, then its routes drop off."
    >
      <p className="mb-4 text-small text-muted-foreground">
        {problems.length === 0 ? `All ${rows.length} sources answer.` : `${problems.length} of ${rows.length} need a look. The rest answer.`}
      </p>
      {shown.length > 0 && (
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
      )}
      <button type="button" onClick={() => setAll(!all)} className="btn-frame mt-4 h-9 px-4 text-small">
        {all ? "Show only the ones to look at" : `Show all ${rows.length} sources`}
      </button>
    </Panel>
  )
}
