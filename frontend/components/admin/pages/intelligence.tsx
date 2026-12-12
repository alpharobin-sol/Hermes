"use client"

import { Fragment, useMemo, useState, type ReactNode } from "react"
import { ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { ago, dateTime, num, pct, solscanAccount } from "@/lib/admin/format"
import { protocolName } from "@/lib/protocol-logos"
import { RouteLogo } from "@/components/route-logo"
import { Badge, Dot, EmptyNote, ErrorNote, Notice, PageHeader, Panel, RoleNote, RouteName, Stat, StatStrip, Table, Td, useAdminAction, useAdminData, useCan, type Tone } from "../ui"

// The intelligence report (GET /api/admin/intelligence, the API's services/intel.ts): every check Hermes runs around
// the clock, where each protocol stands on it, and a report for every sign the watch raised in 30 days. Added after
// the Hylo exploit of 11 Dec 2026, at the owner's ask: "so we know what failed or is failing with each protocol".

type CheckStatus = "failing" | "watching" | "ok" | "no-data"
type CheckKey = "rate" | "value" | "outflow" | "collateral" | "exposure" | "backing" | "terms" | "exit" | "peg" | "pools" | "incidents" | "sends"

interface CheckDef {
  key: CheckKey
  label: string
  every: string
  what: string
  acts: string
}

interface CheckResult {
  key: CheckKey
  status: CheckStatus
  detail: string
}

interface RouteIntel {
  id: string
  name: string
  protocol: string
  token: string
  category: string
  status: CheckStatus
  listing: string
  checks: CheckResult[]
}

interface ProtocolIntel {
  protocol: string
  status: CheckStatus
  routes: RouteIntel[]
  failing: number
  watching: number
  noData?: number
}

interface Exposure {
  routeId: string
  name: string
  how: "infinity" | "collateral"
  share: number
  depositedUsd: number | null
  inputEnabled: boolean | null
  action: "pause" | "alert" | "record"
  symbol: string
}

interface Report {
  id: number | null
  subject: string
  name: string
  protocol: string | null
  kind: string
  title: string
  detail: string
  reason: string
  measured: number
  threshold: number
  hold: boolean
  inEpoch: boolean | null
  open: boolean
  firstAt: string
  lastAt: string
  clearedAt: string | null
  clearedBy: string | null
  alertsSent: number
  webhooksSent: number
  exposure: Exposure[]
}

interface WatchedPool {
  address: string
  program: string
  programName: string
  mint: string
  symbol: string
  routeId: string | null
  why: string[]
  sol: number
  value: number | null
  epoch: number | null
  readAt: string | null
  infinityShare: number | null
}

interface SolanaWatch {
  everyMs: number
  minSol: number
  programs: { program: string; name: string; pools: number; watched: number }[]
  watched: number
  discoveredAt: string | null
  discoveryError: string | null
  basket: { tokens: number; readAt: string | null; error: string | null }
  lastPass: { at: string; ms: number; read: number; failed: number; error: string | null; via: string | null } | null
  passes: number
  pools: WatchedPool[]
}

interface IntelReport {
  checks: CheckDef[]
  summary: { protocols: number; routes: number; failing: number; watching: number; ok: number; noData: number; openSigns: number; paused: number }
  protocols: ProtocolIntel[]
  reports: Report[]
  solana: SolanaWatch
  generatedAt: string
}

const STATUS: Record<CheckStatus, { tone: Tone; label: string }> = {
  failing: { tone: "critical", label: "Failing" },
  watching: { tone: "warning", label: "Watching" },
  "no-data": { tone: "info", label: "Not read" },
  ok: { tone: "good", label: "OK" },
}

const KIND: Record<string, string> = {
  "value-jump": "Value jump",
  "value-fall": "Value fall",
  "fast-outflow": "Deposits running",
  collateral: "Collateral",
  exposure: "Exposure",
}

const SOL_PREFIX = "sol:"

export function IntelligencePage() {
  const { data, error, reload } = useAdminData<IntelReport>("/intelligence", 30_000)
  const checks = data?.checks ?? []
  const label = useMemo(() => new Map(checks.map((c) => [c.key, c.label])), [checks])
  const s = data?.summary
  const total = s ? s.failing + s.watching + s.ok + s.noData : 0
  const problems = useMemo(
    () =>
      (data?.protocols ?? []).flatMap((p) =>
        p.routes.flatMap((r) => r.checks.filter((c) => c.status === "failing" || c.status === "watching").map((c) => ({ route: r, check: c })))
      ).sort((a, b) => (a.check.status === b.check.status ? 0 : a.check.status === "failing" ? -1 : 1)),
    [data]
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Intelligence"
        note="Every check Hermes runs around the clock, what is failing or being watched in each protocol, and a report for every sign in 30 days"
      />
      <ErrorNote error={error} />
      {s && data && (
        <StatStrip label="The report now" className="sm:grid-cols-3 xl:grid-cols-6">
          <Stat label="Protocols" value={num(s.protocols)} sub={`${s.routes} routes, ${checks.length} checks each`} />
          <Stat label="Failing" value={num(s.failing)} tone={s.failing ? "critical" : "good"} sub={`of ${num(total)} checks`} />
          <Stat label="Watching" value={num(s.watching)} tone={s.watching ? "warning" : "good"} sub={s.noData ? `${s.noData} not read` : "Everything read"} />
          <Stat label="Open signs" value={num(s.openSigns)} tone={s.openSigns ? "warning" : "good"} sub="In the last day" />
          <Stat label="Paused by the watch" value={num(s.paused)} tone={s.paused ? "critical" : "good"} sub={s.paused ? "Withdrawals stay open" : "Deposits open"} />
          <Stat
            label="Staking tokens watched"
            value={num(data.solana.watched)}
            sub={`Every ${Math.round(data.solana.everyMs / 1000)} seconds, ${data.solana.lastPass ? `last ${ago(data.solana.lastPass.at)}` : "not read yet"}`}
            tone={data.solana.lastPass && !data.solana.lastPass.error ? "good" : "warning"}
          />
        </StatStrip>
      )}

      {data && (
        <Panel title="Failing or watching now" note="Every check that isn't OK, worst first">
          {problems.length ? (
            <ul className="-my-3 divide-y divide-row-line text-small">
              {problems.map(({ route, check }) => (
                <li key={`${route.id}-${check.key}`} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4">
                  <div className="min-w-0 sm:w-64 sm:shrink-0">
                    <RouteName id={route.id} name={route.name} token={route.token} sub={label.get(check.key)} />
                  </div>
                  <div className="min-w-0 flex-1 text-muted-foreground">{check.detail}</div>
                  <Badge tone={STATUS[check.status].tone}>{STATUS[check.status].label}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <Notice tone="good">Every check on every route is OK or not read yet</Notice>
          )}
        </Panel>
      )}

      {data && <ProtocolsPanel protocols={data.protocols} checks={checks} />}
      {data && <ReportsPanel reports={data.reports} onChange={() => void reload()} />}
      {data && <SolanaPanel watch={data.solana} />}

      {data && (
        <Panel title="What Hermes checks" note="Around the clock, on every route. The same list is on Docs' What Hermes checks page">
          <Table head={["Check", "How often", "What it looks for", "What Hermes does"]}>
            {checks.map((c) => (
              <tr key={c.key}>
                <Td className="font-medium">{c.label}</Td>
                <Td>
                  <div className="max-w-[180px] whitespace-normal text-muted-foreground">{c.every}</div>
                </Td>
                <Td>
                  <div className="max-w-[340px] whitespace-normal">{c.what}</div>
                </Td>
                <Td>
                  <div className="max-w-[320px] whitespace-normal text-muted-foreground">{c.acts}</div>
                </Td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}
      {!data && !error && <EmptyNote>Reading every check</EmptyNote>}
    </div>
  )
}

// ---------- Protocols ----------

function StatusDot({ status, title }: { status: CheckStatus; title: string }) {
  return (
    <span className="inline-flex items-center justify-center" title={title}>
      <Dot tone={STATUS[status].tone} className="size-2" />
      <span className="sr-only">{STATUS[status].label}</span>
    </span>
  )
}

function ProtocolsPanel({ protocols, checks }: { protocols: ProtocolIntel[]; checks: CheckDef[] }) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <Panel title="By protocol" note="A dot per check on each route. Select a route for what each check found">
      <Table head={["Route", "State", ...checks.map((c) => c.label)]}>
        {protocols.map((p) => (
          <Fragment key={p.protocol}>
            <tr>
              <Td colSpan={checks.length + 2} className="bg-plate/50">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold">{protocolName(p.protocol)}</span>
                  <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                  <span className="text-muted-foreground">
                    {p.failing ? `${p.failing} failing` : "Nothing failing"}
                    {p.watching ? `, ${p.watching} watching` : ""}
                    {p.noData ? `, ${p.noData} not read` : ""}
                  </span>
                </div>
              </Td>
            </tr>
            {p.routes.map((r) => {
              const expanded = open === r.id
              const byKey = new Map(r.checks.map((c) => [c.key, c]))
              return (
                <Fragment key={r.id}>
                  <tr>
                    <Td>
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setOpen(expanded ? null : r.id)}
                        className="flex items-center gap-2 rounded-row text-left hover:text-foreground"
                      >
                        <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200", expanded && "rotate-90")} aria-hidden="true" />
                        <RouteName id={r.id} name={r.name} token={r.token} />
                      </button>
                    </Td>
                    <Td>
                      <div className="text-small text-muted-foreground first-letter:uppercase">{r.listing.split(":")[0]}</div>
                    </Td>
                    {checks.map((c) => {
                      const found = byKey.get(c.key)
                      return (
                        <Td key={c.key} className="text-center">
                          {found ? <StatusDot status={found.status} title={`${c.label}: ${STATUS[found.status].label}. ${found.detail}`} /> : <span className="text-muted-foreground">–</span>}
                        </Td>
                      )
                    })}
                  </tr>
                  {expanded && (
                    <tr>
                      <Td colSpan={checks.length + 2}>
                        <dl className="grid max-w-[1100px] grid-cols-1 gap-x-8 gap-y-3 whitespace-normal py-1 md:grid-cols-2">
                          {r.checks.map((c) => (
                            <div key={c.key} className="min-w-0">
                              <dt className="flex items-center gap-2 font-medium">
                                <Dot tone={STATUS[c.status].tone} />
                                {checks.find((d) => d.key === c.key)?.label}
                                <span className="font-normal text-muted-foreground">{STATUS[c.status].label}</span>
                              </dt>
                              <dd className="mt-0.5 text-muted-foreground">{c.detail}</dd>
                            </div>
                          ))}
                        </dl>
                      </Td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </Fragment>
        ))}
      </Table>
    </Panel>
  )
}

// ---------- Reports ----------

function ReportsPanel({ reports, onChange }: { reports: Report[]; onChange: () => void }) {
  const operator = useCan("operator")
  const { busy, error, run } = useAdminAction()
  const lift = async (routeId: string) => {
    if (await run(`/routes/${encodeURIComponent(routeId)}/hold`, "DELETE")) onChange()
  }
  const open = reports.filter((r) => r.open).length
  return (
    <Panel title="Reports" note={`Every sign the watch raised in 30 days: what it saw, what Hermes did, and who was exposed. ${open} open`}>
      <div className="flex flex-col gap-3">
        <ErrorNote error={error} />
        <RoleNote min="operator" />
        {reports.length ? (
          reports.map((r) => (
            <details key={r.id ?? `${r.subject}-${r.kind}-${r.firstAt}`} className="group rounded-field bg-plate" open={r.open}>
              <summary className="flex cursor-pointer list-none flex-wrap items-start gap-x-4 gap-y-2 p-4 [&::-webkit-details-marker]:hidden">
                <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-90" aria-hidden="true" />
                <div className="min-w-0 flex-[1_1_18rem]">
                  <div className="font-medium">{r.title}</div>
                  <div className="mt-0.5 text-small text-muted-foreground">
                    {KIND[r.kind] ?? r.kind} · {r.subject.startsWith(SOL_PREFIX) ? `${r.name}, across Solana` : r.name} · {dateTime(r.firstAt)}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {r.hold && !r.subject.startsWith(SOL_PREFIX) && <Badge tone={r.open ? "critical" : "info"}>Deposits paused</Badge>}
                  {r.clearedAt ? (
                    <Badge tone="info">Lifted{r.clearedBy ? ` by ${r.clearedBy}` : ""}</Badge>
                  ) : r.open ? (
                    <Badge tone="warning">Open</Badge>
                  ) : (
                    <Badge tone="good">Closed</Badge>
                  )}
                </div>
              </summary>
              <div className="flex flex-col gap-4 px-4 pb-4 pl-12 text-small">
                <p className="max-w-[860px] text-muted-foreground">{r.detail}</p>
                <Timeline report={r} />
                {r.exposure.length > 0 && <ExposureTable exposure={r.exposure} />}
                {operator && r.open && r.hold && !r.subject.startsWith(SOL_PREFIX) && (
                  <div>
                    <button type="button" disabled={busy} onClick={() => void lift(r.subject)} className="btn-frame pill-32 text-small">
                      Lift hold on {r.name}
                    </button>
                  </div>
                )}
              </div>
            </details>
          ))
        ) : (
          <Notice tone="good">No sign in 30 days</Notice>
        )}
      </div>
    </Panel>
  )
}

function Timeline({ report: r }: { report: Report }) {
  const sol = r.subject.startsWith(SOL_PREFIX)
  const steps: { at: string | null; text: ReactNode; tone: Tone }[] = [
    { at: r.firstAt, text: `Seen: ${r.reason}`, tone: "warning" },
  ]
  if (r.hold && !sol) steps.push({ at: r.firstAt, text: `New deposits into ${r.name} paused, 25 points off its score. Withdrawals stayed open`, tone: "critical" })
  if (sol) steps.push({ at: r.firstAt, text: r.exposure.some((e) => e.action !== "record") ? "Routes exposed to it got their own sign" : "No Hermes route exposed above the alert line", tone: "info" })
  else steps.push({ at: null, text: `${num(r.alertsSent)} ${r.alertsSent === 1 ? "alert" : "alerts"} and ${num(r.webhooksSent)} ${r.webhooksSent === 1 ? "webhook" : "webhooks"} sent`, tone: "info" })
  if (r.lastAt !== r.firstAt) steps.push({ at: r.lastAt, text: "Last seen", tone: "warning" })
  if (r.clearedAt) steps.push({ at: r.clearedAt, text: `Lifted${r.clearedBy ? ` by ${r.clearedBy}` : ""}`, tone: "good" })
  else if (!r.open) steps.push({ at: null, text: r.kind === "collateral" ? "Closed an hour after the last sign" : "Closed a day after the last sign", tone: "good" })
  return (
    <ol className="flex flex-col gap-2">
      {steps.map((step, i) => (
        <li key={i} className="flex items-start gap-3">
          <Dot tone={step.tone} className="mt-1.5" />
          <div className="min-w-0">
            {step.text}
            {step.at && <span className="text-muted-foreground"> · {dateTime(step.at)}</span>}
          </div>
        </li>
      ))}
    </ol>
  )
}

const ACTION: Record<Exposure["action"], { tone: Tone; label: string }> = {
  pause: { tone: "critical", label: "Pauses deposits" },
  alert: { tone: "warning", label: "Alerts" },
  record: { tone: "info", label: "Recorded" },
}

function ExposureTable({ exposure }: { exposure: Exposure[] }) {
  return (
    <Table head={["Exposed route", "How", "Share of it", "Rule"]} align={["left", "left", "right", "left"]}>
      {exposure.map((e) => (
        <tr key={`${e.routeId}-${e.how}`}>
          <Td>
            <div className="flex items-center gap-2">
              <RouteLogo routeId={e.routeId} name={e.name} className="size-6 text-micro" />
              <span className="font-medium">{e.name}</span>
            </div>
          </Td>
          <Td className="text-muted-foreground">
            {e.how === "infinity" ? `Infinity holds ${e.symbol}${e.inputEnabled ? " and takes it in" : ""}` : `${e.symbol} posted as collateral`}
          </Td>
          <Td className="text-right tabular-nums">{pct(e.share, 2)}</Td>
          <Td>
            <Badge tone={ACTION[e.action].tone}>{ACTION[e.action].label}</Badge>
          </Td>
        </tr>
      ))}
    </Table>
  )
}

// ---------- Across Solana ----------

function SolanaPanel({ watch }: { watch: SolanaWatch }) {
  const [all, setAll] = useState(false)
  const shown = all ? watch.pools : watch.pools.slice(0, 25)
  const pass = watch.lastPass
  return (
    <Panel
      title="Across Solana"
      note={`Every stake pool holding ${num(watch.minSol)} SOL or more, every token Sanctum Infinity holds and every collateral token, read every ${Math.round(watch.everyMs / 1000)} seconds. Hermes's own routes are read here too`}
    >
      <div className="flex flex-col gap-5">
        {watch.discoveryError && <Notice tone="warning">Stake pools not listed: {watch.discoveryError}</Notice>}
        {pass?.error && <Notice tone="warning">Last read failed for {num(pass.failed)} pools: {pass.error}</Notice>}
        {watch.basket.error && <Notice tone="warning">Infinity's tokens not read: {watch.basket.error}</Notice>}
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-field bg-plate p-4 text-small sm:grid-cols-4">
          {watch.programs.map((p) => (
            <div key={p.program} className="min-w-0">
              <div className="text-muted-foreground">{p.name}</div>
              <div className="mt-1 font-semibold tabular-nums">
                {num(p.watched)} of {num(p.pools)}
              </div>
            </div>
          ))}
          <div className="min-w-0">
            <div className="text-muted-foreground">Last pass</div>
            <div className="mt-1 font-semibold tabular-nums">{pass ? `${num(pass.read)} read in ${(pass.ms / 1000).toFixed(1)} s` : "Not yet"}</div>
            {pass && <div className="text-muted-foreground">{ago(pass.at)}{pass.via === "main" ? ", on the main RPC" : ""}</div>}
          </div>
        </div>
        <Table head={["Token", "Program", "SOL in it", "Value in SOL", "Epoch", "In Infinity", "Why watched"]} align={["left", "left", "right", "right", "right", "right", "left"]}>
          {shown.map((p) => (
            <tr key={p.address}>
              <Td>
                <a href={solscanAccount(p.address)} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                  {p.symbol}
                </a>
              </Td>
              <Td className="text-muted-foreground">{p.programName}</Td>
              <Td className="text-right tabular-nums">{num(p.sol)}</Td>
              <Td className="text-right tabular-nums">{p.value !== null ? p.value.toFixed(6) : "–"}</Td>
              <Td className="text-right tabular-nums text-muted-foreground">{p.epoch ?? "–"}</Td>
              <Td className="text-right tabular-nums">{p.infinityShare !== null ? pct(p.infinityShare, 2) : "–"}</Td>
              <Td className="text-muted-foreground">{p.why.join(", ")}</Td>
            </tr>
          ))}
        </Table>
        {watch.pools.length > 25 && (
          <div>
            <button type="button" onClick={() => setAll(!all)} className="btn-soft pill-32 text-small">
              {all ? "Show the largest 25" : `Show all ${num(watch.pools.length)}`}
            </button>
          </div>
        )}
      </div>
    </Panel>
  )
}

