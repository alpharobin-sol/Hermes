"use client"

import { Fragment, useMemo, useState, type ReactNode } from "react"
import { ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { ago, dateTime, num, pct, solscanAccount } from "@/lib/admin/format"
import { protocolName } from "@/lib/protocol-logos"
import { RouteLogo } from "@/components/route-logo"
import { Badge, Dot, EmptyNote, ErrorNote, LIST, Notice, PageHeader, Panel, RoleNote, RouteName, Stat, StatStrip, Table, Td, toneText, useAdminAction, useAdminData, useCan, type Tone } from "../ui"
import { StatusIcon, type StatusIconName } from "@/components/ui/status-chip"
import { StakeMapPanel } from "../stake-map"
import { ModelPanel } from "../model-panel"
import { MarksPanel } from "../marks-panel"

// The intelligence report (GET /api/admin/intelligence, the API's services/intel.ts): every check Hermes runs around
// the clock, where each protocol stands on it, and a report for every sign the watch raised in 30 days. Added after
// the Hylo exploit of 11 Dec 2026, at the owner's ask: "so we know what failed or is failing with each protocol".

type CheckStatus = "failing" | "watching" | "ok" | "no-data"
type CheckKey = "rate" | "value" | "outflow" | "collateral" | "exposure" | "code" | "backing" | "terms" | "exit" | "peg" | "pools" | "incidents" | "sends"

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
  depends?: Dependency[]
}

interface Dependency {
  kind: "program" | "value" | "token" | "collateral" | "stake"
  name: string
  detail: string
  share: number | null
  status: CheckStatus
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
  tokens?: { routeId: string; name: string; symbol: string; value: number | null; readAt: string | null; error: string | null }[]
  code?: { program: string; name: string; slot: number | null; authority: string | null; readAt: string | null; routes: string[] }[]
  programError?: string | null
  collateral?: { priced: number; pricedAt: string | null }
}

interface IntelReport {
  checks: CheckDef[]
  summary: { protocols: number; routes: number; failing: number; watching: number; ok: number; noData: number; openSigns: number; paused: number }
  protocols: ProtocolIntel[]
  reports: Report[]
  solana: SolanaWatch
  generatedAt: string
}

const STATUS: Record<CheckStatus, { tone: Tone; label: string; icon: StatusIconName }> = {
  failing: { tone: "critical", label: "Failing", icon: "failed" },
  watching: { tone: "warning", label: "Watching", icon: "progress" },
  "no-data": { tone: "info", label: "Not read", icon: "pending" },
  ok: { tone: "good", label: "OK", icon: "done" },
}

const KIND: Record<string, string> = {
  "value-jump": "Value jump",
  "value-fall": "Value fall",
  "fast-outflow": "Deposits running",
  collateral: "Collateral",
  exposure: "Exposure",
  program: "Program code",
}

const SOL_PREFIX = "sol:"
const PROGRAM_PREFIX = "prog:"
// A sign on a token Hermes doesn't route to, or on a program: never a route's hold or alert
const offRoute = (subject: string) => subject.startsWith(SOL_PREFIX) || subject.startsWith(PROGRAM_PREFIX)
const DEPENDS: Record<Dependency["kind"], string> = {
  program: "Program",
  value: "Its value",
  stake: "Stake",
  token: "Holds",
  collateral: "Collateral",
}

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
            <ul className={cn("-my-3 text-small", LIST)}>
              {problems.map(({ route, check }) => (
                <li key={`${route.id}-${check.key}`} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4">
                  <div className="min-w-0 sm:w-64 sm:shrink-0">
                    <RouteName id={route.id} name={route.name} token={route.token} sub={label.get(check.key)} />
                  </div>
                  <div className="min-w-0 flex-1 text-muted-foreground">{check.detail}</div>
                  <Badge tone={STATUS[check.status].tone} icon={STATUS[check.status].icon}>
                    {STATUS[check.status].label}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <Notice tone="good">Every check on every route is OK or not read yet</Notice>
          )}
        </Panel>
      )}

      {data && <MarksPanel />}
      {data && <ModelPanel />}
      {data && <StakeMapPanel />}
      {data && <ProtocolsPanel protocols={data.protocols} checks={checks} />}
      {data && <ReportsPanel reports={data.reports} onChange={() => void reload()} />}
      {data && <SolanaPanel watch={data.solana} />}

      {data && (
        <Panel title="What Hermes checks" note="Around the clock, on every route. Docs' What Hermes checks page says what each one does, without these lines and timings">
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
      {data && <WatchPlaybook />}
      {!data && !error && <EmptyNote>Reading every check</EmptyNote>}
    </div>
  )
}

// ---------- Protocols ----------

function CheckIcon({ status, className }: { status: CheckStatus; className?: string }) {
  const tone = STATUS[status].tone
  return <StatusIcon name={STATUS[status].icon} className={cn("size-4", tone === "info" ? "text-muted-foreground/70" : toneText(tone), className)} />
}

// A check's state as its icon alone, in its tone's colour: the grid has a cell per check, too narrow for the word
function StatusDot({ status, title }: { status: CheckStatus; title: string }) {
  return (
    <span className="inline-flex items-center justify-center" title={title}>
      <CheckIcon status={status} />
      <span className="sr-only">{STATUS[status].label}</span>
    </span>
  )
}

function ProtocolsPanel({ protocols, checks }: { protocols: ProtocolIntel[]; checks: CheckDef[] }) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <Panel title="By protocol" note="An icon per check on each route. Select a route for what each check found">
      <Table head={["Route", "State", ...checks.map((c) => c.label)]}>
        {protocols.map((p) => (
          <Fragment key={p.protocol}>
            <tr>
              <Td colSpan={checks.length + 2} className="bg-plate/50">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold">{protocolName(p.protocol)}</span>
                  <Badge tone={STATUS[p.status].tone} icon={STATUS[p.status].icon}>
                    {STATUS[p.status].label}
                  </Badge>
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
                  <tr data-on={expanded}>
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
                    <tr data-detail>
                      <Td colSpan={checks.length + 2}>
                        <dl className="grid max-w-[1100px] grid-cols-1 gap-x-8 gap-y-3 whitespace-normal py-1 md:grid-cols-2">
                          {r.checks.map((c) => (
                            <div key={c.key} className="min-w-0">
                              <dt className="flex items-center gap-2 font-medium">
                                <CheckIcon status={c.status} />
                                {checks.find((d) => d.key === c.key)?.label}
                                <span className="font-normal text-muted-foreground">{STATUS[c.status].label}</span>
                              </dt>
                              <dd className="mt-0.5 text-muted-foreground">{c.detail}</dd>
                            </div>
                          ))}
                        </dl>
                        {r.depends && r.depends.length > 0 && <DependsOn depends={r.depends} />}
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

function DependsOn({ depends }: { depends: Dependency[] }) {
  return (
    <div className="mt-4 max-w-[1100px] whitespace-normal border-t border-row-line pt-4">
      <div className="label-caps text-muted-foreground">What it depends on</div>
      <ul className="mt-2 grid grid-cols-1 gap-x-8 gap-y-2 md:grid-cols-2">
        {depends.map((d, i) => (
          <li key={`${d.kind}-${d.name}-${i}`} className="flex min-w-0 items-start gap-2">
            <CheckIcon status={d.status} className="mt-0.5" />
            <div className="min-w-0">
              <span className="font-medium">{d.name}</span>
              <span className="text-muted-foreground">
                {" "}
                · {DEPENDS[d.kind]}
                {d.share !== null ? `, ${pct(d.share, 2)} of the route` : ""}
              </span>
              <div className="text-muted-foreground">{d.detail}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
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
                    {KIND[r.kind] ?? r.kind} · {r.subject.startsWith(SOL_PREFIX) ? `${r.name}, across Solana` : r.subject.startsWith(PROGRAM_PREFIX) ? `${r.name}, program` : r.name} · {dateTime(r.firstAt)}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {r.hold && !offRoute(r.subject) && <Badge tone={r.open ? "critical" : "info"} icon="paused">
                      Deposits paused
                    </Badge>}
                  {r.clearedAt ? (
                    <Badge tone="info" icon="off">
                      Lifted{r.clearedBy ? ` by ${r.clearedBy}` : ""}
                    </Badge>
                  ) : r.open ? (
                    <Badge tone="warning" icon="progress">
                      Open
                    </Badge>
                  ) : (
                    <Badge tone="good">Closed</Badge>
                  )}
                </div>
              </summary>
              <div className="flex flex-col gap-4 px-4 pb-4 pl-12 text-small">
                <p className="max-w-[860px] text-muted-foreground">{r.detail}</p>
                <Timeline report={r} />
                {r.exposure.length > 0 && <ExposureTable exposure={r.exposure} />}
                {operator && r.open && r.hold && !offRoute(r.subject) && (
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
  const program = r.subject.startsWith(PROGRAM_PREFIX)
  const steps: { at: string | null; text: ReactNode; tone: Tone }[] = [
    { at: r.firstAt, text: `Seen: ${r.reason}`, tone: "warning" },
  ]
  if (r.hold && !offRoute(r.subject)) steps.push({ at: r.firstAt, text: `New deposits into ${r.name} paused, 25 points off its score. Withdrawals stayed open`, tone: "critical" })
  if (program) steps.push({ at: null, text: "Recorded for the admin only: no pause, no alert. Check the protocol's announcement", tone: "info" })
  else if (sol) steps.push({ at: r.firstAt, text: r.exposure.some((e) => e.action !== "record") ? "Routes exposed to it got their own sign" : "No Hermes route exposed above the alert line", tone: "info" })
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
        {watch.tokens && watch.tokens.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="label-caps text-muted-foreground">Staking tokens outside the stake pool programs</div>
            <Table head={["Token", "Value in SOL", "Read"]} align={["left", "right", "left"]}>
              {watch.tokens.map((t) => (
                <tr key={t.routeId}>
                  <Td>
                    <RouteName id={t.routeId} name={t.name} token={t.symbol} />
                  </Td>
                  <Td className="text-right tabular-nums">{t.value !== null ? t.value.toFixed(6) : "–"}</Td>
                  <Td className="text-muted-foreground">{t.error ?? (t.readAt ? ago(t.readAt) : "Not yet")}</Td>
                </tr>
              ))}
            </Table>
          </div>
        )}
        {watch.code && watch.code.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="label-caps text-muted-foreground">Program code, every program a route runs on</div>
            {watch.programError && <Notice tone="warning">{watch.programError}</Notice>}
            <Table head={["Program", "Last deployed (slot)", "Upgrade authority", "Routes on it", "Read"]} align={["left", "right", "left", "right", "left"]}>
              {watch.code.map((c) => (
                <tr key={c.program}>
                  <Td>
                    <a href={solscanAccount(c.program)} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                      {c.name}
                    </a>
                  </Td>
                  <Td className="text-right tabular-nums">{c.slot !== null ? num(c.slot) : "–"}</Td>
                  <Td className="text-muted-foreground">
                    {c.slot === null ? "–" : c.authority ? <a href={solscanAccount(c.authority)} target="_blank" rel="noreferrer" className="hover:underline">{`${c.authority.slice(0, 4)}…${c.authority.slice(-4)}`}</a> : "No one (immutable)"}
                  </Td>
                  <Td className="text-right tabular-nums">{num(c.routes.length)}</Td>
                  <Td className="text-muted-foreground">{c.readAt ? ago(c.readAt) : "Not yet"}</Td>
                </tr>
              ))}
            </Table>
          </div>
        )}
        {watch.collateral && (
          <p className="text-small text-muted-foreground">
            Collateral priced in the last pass: {num(watch.collateral.priced)} {watch.collateral.priced === 1 ? "token" : "tokens"} worth 0.5% or more of a route
            {watch.collateral.pricedAt ? `, ${ago(watch.collateral.pricedAt)}` : ""}.
          </p>
        )}
      </div>
    </Panel>
  )
}

// ---------- How the watch works (kept off the public Docs, owner's call, 12 Dec 2026) ----------

function WatchPlaybook() {
  return (
    <Panel title="How the watch works" note="For Hermes's team. The public Docs say what Hermes checks and what it does, never these lines, timings or reads">
      <div className="flex flex-col gap-6 text-small">
        <div className="flex flex-col gap-2">
          <div className="label-caps text-muted-foreground">What each pass reads</div>
          <Table head={["Read", "How often", "From"]}>
            {[
              ["Every stake pool of the SPL and both Sanctum programs, kept: 1,000 SOL or more, a route's pool, a token Infinity holds, collateral behind a lending route", "Listed every hour, read every 15 seconds", "getProgramAccounts on SOLANA_GPA_RPC_URL, PROJECT0_GPA_RPC_URL or api.mainnet-beta. Reads on SOLANA_WATCH_RPC_URL or api.mainnet-beta, 100 accounts a call; the main RPC 10 a call if that fails"],
              ["mSOL's price in Marinade's state, INF's SOL and supply, Infinity's list (shares, input, calculators)", "Every 15 seconds", "The same read, one call"],
              ["Every program a route runs on and Infinity's price calculators: last deploy slot and upgrade authority", "Every 15 seconds", "The first 45 bytes of each program's data account, one call. Marks kept in app_settings (program_marks)"],
              ["Collateral worth 0.5% or more of a route, and every flagged one, up to 50 tokens", "Every 15 seconds", "Jupiter's price API, one call"],
              ["Every route's rate, value and deposits; the rest of the collateral", "Every minute", "Each protocol's source; Jupiter's price API for the largest 100"],
              ["Backing and market terms", "Every 10 minutes", "The chain and each protocol's API"],
            ].map(([read, often, from]) => (
              <tr key={read}>
                <Td>
                  <div className="max-w-[420px] whitespace-normal">{read}</div>
                </Td>
                <Td>
                  <div className="max-w-[200px] whitespace-normal text-muted-foreground">{often}</div>
                </Td>
                <Td>
                  <div className="max-w-[420px] whitespace-normal text-muted-foreground">{from}</div>
                </Td>
              </tr>
            ))}
          </Table>
        </div>

        <div className="flex flex-col gap-2">
          <div className="label-caps text-muted-foreground">One exposure rule for every protocol</div>
          <Table head={["Route", "Exposed how", "What Hermes does"]}>
            {[
              ["Sanctum Infinity", "Holds the token and still takes it in", "Pauses deposits when the token jumps inside one epoch, at any share. Otherwise alerts from 0.5% of INF, pauses from 5%"],
              ["Kamino Lend, Jupiter Lend, Project 0, Nysa RWA Prime", "Borrowers may post the token as collateral, in any market the route lends into", "Pauses deposits when the token jumps inside one epoch, at any share. Otherwise alerts from 0.5% of the route, pauses from 5%"],
              ["Every staking route", "Its own token (stake pools, mSOL, INF)", "A jump of 0.25% or more (or 4 times its largest rise in 30 days) pauses at once; a fall of 0.05% or more pauses once the next reading holds it"],
              ["Any route", "Under 0.5%, any move but an in-epoch jump", "Recorded here, no alert"],
              ["Any route", "A program it runs on was upgraded or changed hands", "Recorded here for a day, no pause or alert"],
            ].map(([route, how, does]) => (
              <tr key={`${route}-${how}`}>
                <Td>
                  <div className="max-w-[260px] whitespace-normal font-medium">{route}</div>
                </Td>
                <Td>
                  <div className="max-w-[320px] whitespace-normal text-muted-foreground">{how}</div>
                </Td>
                <Td>
                  <div className="max-w-[420px] whitespace-normal">{does}</div>
                </Td>
              </tr>
            ))}
          </Table>
        </div>

        <div className="flex flex-col gap-2">
          <div className="label-caps text-muted-foreground">Hylo, replayed (11 Dec 2026, UTC)</div>
          <Table head={["Time", "What happened"]}>
            {[
              ["22:16:01", "hyloSOL worth 1.0894 SOL in its pool (Kamino's Scope)"],
              ["22:16:29", "The first of 11 flash loan transactions: 1.2309 SOL"],
              ["22:16:29 to 22:16:43", "Hermes flags the jump at its next reading, 0 to 14 seconds later (7 on average over all 15 read phases), and pauses INF in the same pass"],
              ["22:16:41", "1.2451 SOL, 14.3% up inside epoch 1112"],
              ["22:29", "Hylo pauses, after losing 9.86M hyUSD"],
            ].map(([at, what]) => (
              <tr key={at}>
                <Td className="tabular-nums">{at}</Td>
                <Td>
                  <div className="max-w-[640px] whitespace-normal">{what}</div>
                </Td>
              </tr>
            ))}
          </Table>
          <p className="text-muted-foreground">Quiet in the same replay: an epoch update, a pool catching up 10 epochs, a 0.01% move, one stray reading, a node one epoch behind.</p>
        </div>

        <div className="flex flex-col gap-2">
          <div className="label-caps text-muted-foreground">What the watch can't see</div>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
            <li>A push that starts and ends inside one transaction leaves no reading. Only what stays on chain between reads is seen.</li>
            <li>A stake pool under 1,000 SOL that no route holds or lends against isn&apos;t read.</li>
            <li>Lending shares are read every minute, not every 15 seconds: their value can&apos;t be pushed the way a pool&apos;s can.</li>
            <li>Collateral that isn&apos;t a stake pool (dollar tokens, JLP, BTC) is checked by price, every 15 seconds only when it is 0.5% or more of a route.</li>
            <li>A program change is seen, not read: Hermes doesn&apos;t diff the code.</li>
            <li>Without the database a restart forgets the program marks, so an upgrade while the API was down is missed.</li>
            <li>A pause protects new deposits. It can&apos;t undo a loss inside a protocol that already happened.</li>
          </ul>
        </div>
      </div>
    </Panel>
  )
}

