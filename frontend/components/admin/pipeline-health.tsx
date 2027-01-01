"use client"

import { AdminApiError } from "@/lib/admin/api"
import { ago, dateTime, num, shortDay } from "@/lib/admin/format"
import type { PipelineHealth as Health } from "@/lib/admin/insights"
import { cn } from "@/lib/utils"
import { EmptyNote, ErrorNote, Facts, Notice, Panel, Stat, StatStrip, Table, Td, useAdminData } from "./ui"

// The records pipeline on Data health: events from the app and the API into the buffer and the database, and each
// transaction from its build through the chain check. Problems lead, then the daily counts the API keeps.

const BUFFER_MAX = 5000 // the API's in-memory event buffer; past it the oldest events drop
const STALE_MS = 30 * 60_000

const METRIC_LABEL: Record<string, string> = {
  events_received: "Events received",
  events_written: "Events written",
  events_rejected: "Events refused",
  events_duplicate: "Events already recorded",
  events_dropped: "Events dropped",
  events_write_failed: "Event writes failed",
  tx_recorded: "Transactions built",
  tx_confirmed: "Confirmed",
  tx_finalized: "Finalized",
  tx_failed: "Failed on chain",
  tx_expired: "Never landed",
  tx_abandoned: "Never signed",
  tx_mismatch: "Not this build",
  tx_amount_mismatch: "Amount off",
  tx_duplicate_signature: "Signature already claimed",
  tx_signature_replaced: "Signature replaced",
  tx_verify_error: "Chain check errors",
  tx_record_failed: "Record writes failed",
}

// The order rows read in: events, then transactions from build to end, then what went wrong
const ORDER = Object.keys(METRIC_LABEL)

// Plain words for the details the API writes beside a count
const DETAIL_LABEL: Record<string, string> = {
  web: "from the site",
  android: "from Android",
  api: "from the API",
  buffer_full: "buffer full",
  unknown_event: "unknown event",
  bad_id: "bad id",
  bad_wallet: "bad wallet",
  bad_session: "bad visit id",
  bad_time: "bad time",
  bad_field: "bad field",
  too_many: "batch too large",
  finality: "reading finality",
  missing: "transaction missing",
  record: "writing the result",
  build: "at build",
  signature: "saving the signature",
  deposit: "deposit",
  split: "split part",
  withdraw: "withdrawal",
  move: "Reroute",
  "move-out": "Reroute, first step",
  gift: "claim link made",
  claim: "claim link claimed",
  step: "step of a flow",
}

// Counts that mean something needs a look whenever they are above zero
const PROBLEM = new Set(["events_rejected", "events_dropped", "events_write_failed", "tx_failed", "tx_mismatch", "tx_amount_mismatch", "tx_verify_error", "tx_record_failed", "tx_duplicate_signature"])

const metricLabel = (metric: string) => METRIC_LABEL[metric] ?? metric.replace(/_/g, " ")
const detailLabel = (detail: string) => (detail ? (DETAIL_LABEL[detail] ?? detail) : "")

export function PipelineHealth() {
  const { data, error, loading } = useAdminData<Health>("/insights/pipeline?days=14", 60_000)
  const off = error instanceof AdminApiError && error.status === 503

  return (
    <section className="flex flex-col gap-4" aria-labelledby="records-pipeline">
      <div>
        <h2 id="records-pipeline" className="text-lead font-semibold">
          Records pipeline
        </h2>
        <p className="mt-1 text-small text-muted-foreground">Events from the app and the API, and every built transaction checked against the chain</p>
      </div>
      {off ? (
        <Notice tone="info">The records need DATABASE_URL on the API. Nothing is recorded until it is set.</Notice>
      ) : (
        <ErrorNote error={error} />
      )}
      {data && !off && (
        <div className={cn("flex flex-col gap-4 transition-opacity duration-150", loading && "opacity-60")}>
          <Problems data={data} />
          <Now data={data} />
          <Daily data={data} />
        </div>
      )}
    </section>
  )
}

function Problems({ data }: { data: Health }) {
  const q = data.queue
  const oldestMs = q.oldestPending ? Date.now() - Date.parse(q.oldestPending) : 0
  const notes: { tone: "warning" | "critical"; text: string }[] = []
  if (data.unlinked > 0)
    notes.push({
      tone: "warning",
      text: `${num(data.unlinked)} ${data.unlinked === 1 ? "transaction has" : "transactions have"} no stage event from the API in 30 days. Their events failed to write`,
    })
  if (q.errors > 0)
    notes.push({ tone: "warning", text: `${num(q.errors)} ${q.errors === 1 ? "transaction is" : "transactions are"} retrying after a chain check failed` })
  if (oldestMs > STALE_MS) notes.push({ tone: "warning", text: `The oldest transaction waiting on a chain check has waited ${ago(q.oldestPending).replace(" ago", "")}` })
  if (data.buffer >= BUFFER_MAX * 0.8)
    notes.push({
      tone: "critical",
      text: `${num(data.buffer)} events wait in the buffer, close to its ${num(BUFFER_MAX)}. Past it the oldest are dropped`,
    })
  if (!notes.length) return null
  return (
    <div className="flex flex-col gap-2">
      {notes.map((note) => (
        <Notice key={note.text} tone={note.tone}>
          {note.text}
        </Notice>
      ))}
    </div>
  )
}

function Now({ data }: { data: Health }) {
  const q = data.queue
  const e = data.events
  const oldestMs = q.oldestPending ? Date.now() - Date.parse(q.oldestPending) : 0
  return (
    <>
      <StatStrip label="Records pipeline now" className="md:grid-cols-4">
        <Stat label="Last event from the app" value={ago(e.lastClient)} sub={`${num(e.clientHour)} in the last hour`} />
        <Stat label="Last event from the API" value={ago(e.lastServer)} sub={`${num(e.serverHour)} in the last hour`} />
        <Stat
          label="Events in the buffer"
          tone={data.buffer >= BUFFER_MAX * 0.8 ? "critical" : undefined}
          value={num(data.buffer)}
          sub={`Written every 5 seconds, ${num(BUFFER_MAX)} at most`}
        />
        <Stat label="Built, not signed yet" value={num(q.initiated)} sub="Waiting on the wallet" />
        <Stat label="Signed, waiting on a check" tone={q.awaiting ? "warning" : undefined} value={num(q.awaiting)} sub="Read from the chain next" />
        <Stat label="Check failed, retrying" tone={q.errors ? "warning" : undefined} value={num(q.errors)} sub={`${num(q.retried)} rows retried, ${num(q.attempts)} attempts`} />
        <Stat
          label="Oldest waiting"
          tone={oldestMs > STALE_MS ? "warning" : undefined}
          value={q.oldestPending ? ago(q.oldestPending) : "None"}
          sub={q.oldestPending ? dateTime(q.oldestPending) : "Nothing waits on a check"}
        />
        <Stat label="Last verified" value={ago(q.lastVerified)} sub={q.lastVerified ? dateTime(q.lastVerified) : "No transaction read yet"} />
      </StatStrip>
      <Facts
        className="md:grid-cols-3 xl:grid-cols-5"
        items={[
          { label: "Last finalized", value: ago(q.lastFinalized), sub: q.lastFinalized ? dateTime(q.lastFinalized) : undefined },
          { label: "Last built", value: ago(q.lastRecorded), sub: q.lastRecorded ? dateTime(q.lastRecorded) : undefined },
          { label: "Confirmed, not finalized", value: num(q.unfinalized), sub: "After 10 minutes" },
          {
            label: "No stage event",
            value: <span className={cn(data.unlinked > 0 && "text-warning")}>{num(data.unlinked)}</span>,
            sub: "Transactions in 30 days",
          },
          { label: "Read through", value: <span className="font-mono text-small">{data.provider || "–"}</span>, sub: "The chain check's RPC" },
        ]}
      />
    </>
  )
}

function Daily({ data }: { data: Health }) {
  const days = [...new Set(data.counts.map((c) => c.day))].sort().reverse()
  const rows = new Map<string, { metric: string; detail: string; byDay: Map<string, number>; total: number }>()
  for (const c of data.counts) {
    const key = `${c.metric}\u0000${c.detail}`
    const row = rows.get(key) ?? { metric: c.metric, detail: c.detail, byDay: new Map(), total: 0 }
    row.byDay.set(c.day, (row.byDay.get(c.day) ?? 0) + c.count)
    row.total += c.count
    rows.set(key, row)
  }
  const rank = (metric: string) => {
    const i = ORDER.indexOf(metric)
    return i === -1 ? ORDER.length : i
  }
  const sorted = [...rows.values()].sort((a, b) => rank(a.metric) - rank(b.metric) || a.metric.localeCompare(b.metric) || b.total - a.total)

  return (
    <Panel title="Per day" note={`What the API counted over the last ${data.days} days, UTC. Newest first`}>
      {sorted.length ? (
        <Table head={["Count", ...days.map((d) => shortDay(d)), "Total"]} align={["left", ...days.map(() => "right" as const), "right"]}>
          {sorted.map((row, i) => {
            const firstOfMetric = i === 0 || sorted[i - 1].metric !== row.metric
            const problem = PROBLEM.has(row.metric) && row.total > 0
            return (
              <tr key={`${row.metric}-${row.detail}`}>
                <Td>
                  <span className={cn("font-medium", !firstOfMetric && "text-muted-foreground", problem && "text-warning")}>
                    {firstOfMetric ? metricLabel(row.metric) : ""}
                  </span>
                  {row.detail && <span className={cn("text-muted-foreground", firstOfMetric && "ml-1.5")}>{detailLabel(row.detail)}</span>}
                </Td>
                {days.map((day) => (
                  <Td key={day} className="text-right tabular-nums">
                    {row.byDay.get(day) ? num(row.byDay.get(day)) : <span className="text-muted-foreground">·</span>}
                  </Td>
                ))}
                <Td className="text-right font-semibold tabular-nums">{num(row.total)}</Td>
              </tr>
            )
          })}
        </Table>
      ) : (
        <EmptyNote>Nothing counted in this range</EmptyNote>
      )}
    </Panel>
  )
}
