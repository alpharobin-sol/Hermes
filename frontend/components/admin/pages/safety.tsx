"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import type { AdminRoute, AuditRow, GlobalControls, Scoring, Stamped } from "@/lib/admin/api"
import { dateTime, pct, shortAddress } from "@/lib/admin/format"
import { cn } from "@/lib/utils"
import { LineChart, ViewToggle, type ChartView } from "../charts"
import { Badge, EmptyNote, ErrorNote, Field, GUTTER, inputClass, Notice, PageHeader, Panel, RoleNote, RouteName, Segmented, Stat, StatStrip, Table, Td, Updated, useAdminAction, useAdminData, useCan } from "../ui"

const PART_KEYS = ["size", "track-record", "outflows", "exit"] as const
const PART_LABEL = { size: "Size", "track-record": "Track record", outflows: "Outflows", exit: "Exit" } as const
const BACKING_LABEL = { ok: "Checked", waiting: "Waiting", short: "Short", loss: "Loss" } as const

interface History {
  series: { at: string; score: number | null; apy: number; tvl: number }[]
  changes: { at: string; from: number | null; to: number | null }[]
  audit: AuditRow[]
}

export function SafetyPage() {
  const routes = useAdminData<{ routes: AdminRoute[] }>("/routes", 60_000)
  const controls = useAdminData<Stamped<GlobalControls>>("/controls")
  const params = useSearchParams()
  const router = useRouter()
  const fromUrl = params.get("route")
  const [selected, setSelected] = useState<string | null>(fromUrl)
  const detail = useRef<HTMLDivElement>(null)
  const list = (routes.data?.routes ?? []).filter((r) => r.stage)
  const current = list.find((r) => r.id === selected) ?? list[0] ?? null

  // A route picked in search (?route=) opens here, and the page moves to its breakdown
  const shown = useRef(false)
  useEffect(() => {
    if (!fromUrl) return
    setSelected(fromUrl)
    shown.current = false
  }, [fromUrl])
  useEffect(() => {
    if (shown.current || !fromUrl || current?.id !== fromUrl || !detail.current) return
    shown.current = true
    detail.current.scrollIntoView({ block: "start" })
  }, [fromUrl, current?.id])

  const pick = (id: string) => {
    setSelected(id)
    router.replace(`?route=${id}`, { scroll: false })
    const top = detail.current?.getBoundingClientRect().top ?? 0
    if (top > window.innerHeight - 120) detail.current?.scrollIntoView({ block: "start" })
  }

  const scored = list.filter((r) => r.route?.safety)
  const topRated = list.filter((r) => r.route?.topRated).length
  const moderateMin = controls.data?.value.scoring.moderateMin ?? 60
  const low = scored.filter((r) => (r.route?.safety?.score ?? 100) < moderateMin).length
  const flagged = list.filter((r) => r.control.value.incident).length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Safety Score" note="Each route's score, part by part, with incident flags and the rules" />
      <ErrorNote error={routes.error} />

      {routes.data && (
        <StatStrip label="Scores at a glance" className="md:grid-cols-4">
          <Stat label="Scored" value={`${scored.length} of ${list.length}`} meter={{ value: scored.length, of: list.length }} sub="Every part and deduction loaded" />
          <Stat label="Top rated" value={`${topRated} of ${list.length}`} meter={{ value: topRated, of: list.length }} sub={`Safety ${controls.data?.value.scoring.topRatedMin ?? 80} or more, low risk`} />
          <Stat label="High risk" tone={low ? "warning" : undefined} value={low} sub={`Scored under ${moderateMin}`} />
          <Stat label="Incident flags" tone={flagged ? "critical" : undefined} value={flagged} sub="Set by hand here" />
        </StatStrip>
      )}

      <Panel title="Every route" note="Pick a route for its parts, history and the incident flag">
        <Table head={["Route", "Score", ...PART_KEYS.map((k) => PART_LABEL[k]), "Backing", "Spread", "Incidents", "Top rated"]}>
          {list.map((r) => {
            const safety = r.route?.safety
            const deduction = (key: string) => safety?.deductions?.filter((d) => d.key === key).reduce((sum, d) => sum + d.points, 0) ?? 0
            return (
              <tr
                key={r.id}
                onClick={() => pick(r.id)}
                className={cn("cursor-pointer transition-colors duration-150", current?.id === r.id ? "bg-secondary/70" : "hover:bg-plate")}
              >
                <Td>
                  <button type="button" onClick={(event) => { event.stopPropagation(); pick(r.id) }} aria-current={current?.id === r.id ? "true" : undefined} className="text-left">
                    <RouteName id={r.id} name={r.name} token={r.token} />
                  </button>
                </Td>
                <Td className="font-semibold tabular-nums">{safety ? safety.score : <span className="font-normal text-muted-foreground">Not scored</span>}</Td>
                {PART_KEYS.map((key) => {
                  const part = safety?.parts.find((p) => p.key === key)
                  return (
                    <Td key={key} className="tabular-nums">
                      {part ? `${part.points} / ${part.max}` : "–"}
                    </Td>
                  )
                })}
                <Td>
                  {r.route?.market?.backing ? (
                    <Badge tone={r.route.market.backing.status === "short" || r.route.market.backing.status === "loss" ? "critical" : r.route.market.backing.status === "waiting" ? "warning" : "good"}>
                      {BACKING_LABEL[r.route.market.backing.status]}
                    </Badge>
                  ) : (
                    "–"
                  )}
                </Td>
                <Td className="tabular-nums">{safety ? deduction("validator-spread") || "–" : "–"}</Td>
                <Td className="tabular-nums">
                  {safety ? deduction("incident") || "–" : "–"}
                  {r.control.value.incident && <span className="ml-1.5 text-micro font-semibold text-destructive">Flagged</span>}
                </Td>
                <Td>{r.route?.topRated ? <Badge tone="good">Yes</Badge> : r.control.value.excludeTopRated ? <Badge tone="warning">Kept out</Badge> : <span className="text-muted-foreground">No</span>}</Td>
              </tr>
            )
          })}
        </Table>
      </Panel>

      <div ref={detail} className={`flex scroll-mt-20 flex-col ${GUTTER}`}>
        {current && <RouteSafety key={current.id} route={current} onChanged={() => void routes.reload()} />}
        <ScoringSettings />
      </div>
    </div>
  )
}

function RouteSafety({ route, onChanged }: { route: AdminRoute; onChanged: () => void }) {
  const [days, setDays] = useState<"7" | "30" | "90">("30")
  const [view, setView] = useState<ChartView>("chart")
  const history = useAdminData<History>(`/routes/${route.id}/history?days=${days}`)
  const safety = route.route?.safety
  const incident = route.control.value.incident
  const [note, setNote] = useState("")
  const [link, setLink] = useState("")
  const { busy, error, run } = useAdminAction()
  const operator = useCan("operator")
  const when = (at: string) => dateTime(at)

  async function flag() {
    if (await run(`/routes/${route.id}/incident`, "PUT", { note: note.trim(), link: link.trim() || null })) {
      setNote("")
      setLink("")
      onChanged()
      void history.reload()
    }
  }
  async function clear() {
    if (await run(`/routes/${route.id}/incident`, "DELETE")) {
      onChanged()
      void history.reload()
    }
  }

  return (
    <>
      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
        <Panel
          title={`Why ${route.name} ${route.token} scores ${safety ? safety.score : "nothing yet"}`}
          note={safety ? `${safety.parts.length} parts, then deductions` : "Not scored yet: a part or a deduction hasn't loaded"}
          action={
            safety && (
              <span className="text-heading font-semibold tabular-nums">
                {safety.score}
                <span className="text-small font-normal text-muted-foreground"> / 100</span>
              </span>
            )
          }
        >
          {safety ? (
            <ul className="-my-3 flex flex-col divide-y divide-row-line">
              {safety.parts.map((part) => (
                <li key={part.key} className="py-3">
                  <div className="flex items-baseline gap-2 text-small">
                    <span className="font-medium">{part.label}</span>
                    <span className="ml-auto font-semibold tabular-nums">
                      {part.points}
                      <span className="font-normal text-muted-foreground"> / {part.max}</span>
                    </span>
                  </div>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                    <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${part.max ? (part.points / part.max) * 100 : 0}%` }} />
                  </div>
                  <div className="mt-1.5 text-small text-muted-foreground">
                    {part.detail} Source: {part.source}
                  </div>
                </li>
              ))}
              {(safety.deductions ?? []).map((d, i) => (
                <li key={`${d.key}-${i}`} className="py-3">
                  <div className="flex items-baseline gap-2 text-small">
                    <span className="font-medium">{d.label}</span>
                    <span className={cn("ml-auto font-semibold tabular-nums", d.points < 0 && "text-destructive")}>{d.points}</span>
                  </div>
                  <div className="min-w-0">
                    <div className="mt-1.5 text-small text-muted-foreground">
                      {d.detail} Source: {d.source}
                      {d.link && (
                        <>
                          {" "}
                          <a href={d.link} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-2">
                            Link
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>{route.route ? "The score shows once every part and deduction has loaded." : "No live rate, so no score."}</EmptyNote>
          )}
        </Panel>

        <Panel title="Incident flag" note="Takes the incident points off at once and leads the route's What can go wrong line">
          {incident ? (
            <>
              <Notice tone="critical">
                <div className="font-semibold">Flagged {dateTime(incident.at)}</div>
                <div>{incident.note}</div>
                {incident.link && (
                  <a href={incident.link} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-2">
                    {incident.link}
                  </a>
                )}
              </Notice>
              <button type="button" disabled={busy || !operator} onClick={() => void clear()} className="btn-frame mt-4 text-body">
                Clear the flag
              </button>
            </>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                void flag()
              }}
            >
              <Field label="What happened" hint="Users see this on the route's score">
                <input className={inputClass} maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Exploit reported on the lending market, under investigation." disabled={!operator} />
              </Field>
              <Field label="Source link (optional)">
                <input className={inputClass} maxLength={400} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://x.com/…" disabled={!operator} />
              </Field>
              <div>
                <button type="submit" disabled={busy || note.trim().length < 5 || !operator} className="btn-frame border-destructive-line text-body">
                  Flag an incident
                </button>
              </div>
              <p className="text-small text-muted-foreground">A flag usually drops a route out of Top rated. To stop deposits too, pause it on the Routes page.</p>
            </form>
          )}
          {error && <Notice tone="critical" className="mt-3">{error}</Notice>}
          <RoleNote min="operator" />
        </Panel>
      </div>

      <Panel
        title="History"
        note="Hermes's own readings, every 6 hours"
        action={
          <>
            <Segmented size="sm" label="Range" value={days} onChange={setDays} options={[{ value: "7", label: "7D" , title: "7 days"}, { value: "30", label: "30D", title: "30 days" }, { value: "90", label: "90D", title: "90 days" }]} />
            <ViewToggle value={view} onChange={setView} label="History" />
          </>
        }
      >
        <ErrorNote error={history.error} />
        {history.data && history.data.series.length > 0 ? (
          <div className={cn("grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-6 lg:grid-cols-2", history.loading && "opacity-60")}>
            <div>
              <div className="mb-3 text-small font-medium">Safety Score</div>
              <LineChart view={view} data={history.data.series.map((p) => ({ at: p.at, value: p.score }))} min={0} max={100} curve="step" axis tag format={(v) => v.toFixed(0)} label="Safety Score over time" tableHead={["Time", "Score"]} when={when} />
            </div>
            <div>
              <div className="mb-3 text-small font-medium">APY</div>
              <LineChart view={view} data={history.data.series.map((p) => ({ at: p.at, value: p.apy }))} axis tag format={(v) => pct(v)} axisFormat={(v) => pct(v, 1)} label="APY over time" tableHead={["Time", "APY"]} when={when} />
            </div>
          </div>
        ) : (
          !history.error && <EmptyNote>No readings in this range. History records every 10 minutes while the database is set.</EmptyNote>
        )}

        {history.data && (history.data.changes.length > 0 || history.data.audit.length > 0) && (
          <div className="mt-6 border-t border-row-line pt-5">
            <div className="mb-1 text-small font-medium">Changes</div>
            <ul className="flex flex-col divide-y divide-row-line text-small">
              {[
                ...history.data.changes.map((c) => ({ at: c.at, text: `Score ${c.from ?? "not scored"} → ${c.to ?? "not scored"}`, who: "Hermes" })),
                ...history.data.audit.map((a) => ({ at: a.at, text: describe(a), who: `${shortAddress(a.actor)} (${a.role ?? "–"})` })),
              ]
                .sort((a, b) => b.at.localeCompare(a.at))
                .slice(0, 40)
                .map((c, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-2 py-2.5">
                    <span>{c.text}</span>
                    <span className="text-muted-foreground">
                      {c.who} · {dateTime(c.at)}
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </Panel>
    </>
  )
}

function describe(row: AuditRow): string {
  const after = row.after as Record<string, unknown> | null
  switch (row.action) {
    case "safety.incident":
      return `Incident flagged: ${(after as { note?: string })?.note ?? ""}`
    case "safety.incident-cleared":
      return "Incident flag cleared"
    case "watch.hold-lifted":
      return "Watch hold lifted"
    case "route.pause":
      return `Paused: ${after?.reason ?? ""}`
    case "route.resume":
      return "Back to live"
    case "route.delist":
      return `Delisted: ${after?.reason ?? ""}`
    case "route.update":
      return routeChange(row.before as Record<string, unknown> | null, after)
    default:
      return row.action
  }
}

// A route edit in words: only the fields that changed
function routeChange(before: Record<string, unknown> | null, after: Record<string, unknown> | null): string {
  if (!after) return "Route settings changed"
  const changed = (key: string) => JSON.stringify(before?.[key] ?? null) !== JSON.stringify(after[key] ?? null)
  const parts: string[] = []
  if (changed("status")) {
    const reason = typeof after.reason === "string" && after.reason ? `: ${after.reason}` : ""
    parts.push(after.status === "live" ? "Back to live" : after.status === "paused" ? `Paused${reason}` : `Delisted${reason}`)
  } else if (changed("reason") && after.reason) parts.push(`Reason: ${after.reason}`)
  if (changed("excludeTopRated")) parts.push(after.excludeTopRated ? "Kept out of Top rated" : "Top rated by its score again")
  if (changed("cap")) parts.push(after.cap == null ? "Own cap removed" : `Own cap ${after.cap}`)
  if (changed("trustRate")) parts.push(after.trustRate ? "Rate trusted by hand" : "Rate checked again")
  if (changed("incident")) parts.push(after.incident ? "Incident flagged" : "Incident flag cleared")
  return parts.join(". ") || "Saved with no change"
}

function ScoringSettings() {
  const { data, reload } = useAdminData<Stamped<GlobalControls>>("/controls")
  const [draft, setDraft] = useState<Scoring | null>(null)
  const { busy, error, run } = useAdminAction()
  const owner = useCan("owner")
  useEffect(() => {
    if (data) setDraft(data.value.scoring)
  }, [data])
  if (!data || !draft) return null

  const weights = draft.weights.size + draft.weights.trackRecord + draft.weights.outflows + draft.weights.exit
  const valid = weights === 100 && draft.moderateMin < draft.topRatedMin
  const set = (patch: Partial<Scoring>) => setDraft({ ...draft, ...patch })
  const numberInput = (value: number, onChange: (v: number) => void, step = 1) => (
    <input className={inputClass} type="number" step={step} value={Number.isFinite(value) ? value : ""} disabled={!owner} onChange={(e) => onChange(Number(e.target.value))} />
  )

  async function save() {
    if (await run("/controls/scoring", "PUT", draft)) void reload()
  }

  return (
    <Panel title="How the score works" note="Weights and thresholds, live on the next request, no deploy" action={<Updated at={data.updatedAt} by={data.updatedBy} />}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-6 lg:grid-cols-3">
        <div className="flex flex-col gap-4">
          <div className="label-caps">Thresholds</div>
          <Field label="Top rated from" hint="And risk level low">{numberInput(draft.topRatedMin, (v) => set({ topRatedMin: v }))}</Field>
          <Field label="Moderate risk from">{numberInput(draft.moderateMin, (v) => set({ moderateMin: v }))}</Field>
          <Field label="Reserve rule (%)" hint="At this share or less left to withdraw, a lending route is at least moderate risk">
            {numberInput(Math.round(draft.reserveRule * 1000) / 10, (v) => set({ reserveRule: v / 100 }), 0.5)}
          </Field>
        </div>
        <div className="flex flex-col gap-4">
          <div className="label-caps">Weights (add up to 100)</div>
          <Field label="Size">{numberInput(draft.weights.size, (v) => set({ weights: { ...draft.weights, size: v } }))}</Field>
          <Field label="Track record">{numberInput(draft.weights.trackRecord, (v) => set({ weights: { ...draft.weights, trackRecord: v } }))}</Field>
          <Field label="Outflows">{numberInput(draft.weights.outflows, (v) => set({ weights: { ...draft.weights, outflows: v } }))}</Field>
          <Field label="Exit" hint={weights === 100 ? "Total 100" : `Total ${weights}: make it 100`}>
            {numberInput(draft.weights.exit, (v) => set({ weights: { ...draft.weights, exit: v } }))}
          </Field>
        </div>
        <div className="flex flex-col gap-4">
          <div className="label-caps">Deductions (points)</div>
          <Field label="Hack in the last year, not returned">{numberInput(draft.incident.recentUnreturned, (v) => set({ incident: { ...draft.incident, recentUnreturned: v } }))}</Field>
          <Field label="Hack in the last year, returned">{numberInput(draft.incident.recentReturned, (v) => set({ incident: { ...draft.incident, recentReturned: v } }))}</Field>
          <Field label="Hack one to three years ago, not returned">{numberInput(draft.incident.olderUnreturned, (v) => set({ incident: { ...draft.incident, olderUnreturned: v } }))}</Field>
          <Field label="Validator spread, at most">{numberInput(draft.spreadMax, (v) => set({ spreadMax: v }))}</Field>
          <Field label="Manual incident flag">{numberInput(draft.manualIncident, (v) => set({ manualIncident: v }))}</Field>
        </div>
      </div>
      {!valid && <Notice tone="warning" className="mt-4">{weights !== 100 ? "The four weights must add up to 100." : "Moderate must start below Top rated."}</Notice>}
      {error && <Notice tone="critical" className="mt-3">{error}</Notice>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !valid || !owner} onClick={() => void save()} className="btn-teal text-body">
          Save settings
        </button>
        <span className="text-small text-muted-foreground">Docs and the landing page describe 25 points a part and Top rated from 80. Update them if you change these</span>
      </div>
      <RoleNote min="owner" />
    </Panel>
  )
}
