"use client"

// The trouble model (GET /api/admin/intelligence/model, the API's services/intel-model.ts, 2 Jan 2027): a logistic
// regression Hermes trains once a day on its own readings, in shadow mode, and the second voices it learns from.

import { dateTime, num, pct } from "@/lib/admin/format"
import { EmptyNote, ErrorNote, Notice, Panel, RoleNote, Stat, StatStrip, Table, Td, useAdminAction, useAdminData, useCan } from "./ui"

interface HeldOut {
  rows: number
  trouble: number
  caught: number
  falseAlarms: number
  quiet: number
}

interface ModelReport {
  model: { trainedAt: string; rows: number; trouble: number; heldOut: HeldOut | null; note: string } | null
  features: { key: string; label: string; source: string; weight: number | null; odds: number | null }[]
  history: { trainedAt: string; rows: number; trouble: number; caught: number | null; falseAlarms: number | null }[]
  voices: { routeId: string; metric: string; source: string; ours: number; theirs: number; at: string }[]
}

const gap = (ours: number, theirs: number) => (ours ? Math.abs(theirs - ours) / Math.abs(ours) : 0)

export function ModelPanel() {
  const { data, error, reload } = useAdminData<ModelReport>("/intelligence/model", 300_000)
  const operator = useCan("operator")
  const { busy, error: actionError, run } = useAdminAction()
  const m = data?.model
  const held = m?.heldOut
  const features = [...(data?.features ?? [])].sort((a, b) => Math.abs(b.weight ?? 0) - Math.abs(a.weight ?? 0))
  return (
    <Panel
      title="Trouble model"
      note="A logistic regression Hermes trains every day on its own readings: which signs came before trouble within 24 hours. Shadow mode: it scores, the watch's rules decide"
      action={
        operator ? (
          <button type="button" disabled={busy} onClick={async () => (await run("/intelligence/model/train", "POST")) && void reload()} className="btn-frame pill-28 text-small">
            <span>{busy ? "Training" : "Train now"}</span>
          </button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        <ErrorNote error={error ?? actionError} />
        <RoleNote min="operator" />
        {!m ? (
          <EmptyNote>Not trained yet. It trains within an hour of a restart, then daily</EmptyNote>
        ) : (
          <>
            <StatStrip label="The model now" inset className="sm:grid-cols-4">
              <Stat label="Hours learned from" value={num(m.rows)} sub={`Trained ${dateTime(m.trainedAt)}`} />
              <Stat label="Hours before trouble" value={num(m.trouble)} sub={m.rows ? pct(m.trouble / m.rows, 1) : "–"} />
              <Stat
                label="Caught, held out"
                value={held ? `${held.caught} of ${held.trouble}` : "–"}
                sub="The last fifth of the time, unseen in training"
                tone={held && held.trouble ? (held.caught / held.trouble >= 0.5 ? "good" : "warning") : undefined}
              />
              <Stat
                label="False alarms, held out"
                value={held ? num(held.falseAlarms) : "–"}
                sub={held ? `Of ${num(held.falseAlarms + held.quiet)} calm hours` : "–"}
                tone={held && held.falseAlarms + held.quiet ? (held.falseAlarms / (held.falseAlarms + held.quiet) <= 0.05 ? "good" : "warning") : undefined}
              />
            </StatStrip>
            <Notice tone="info">{m.note}</Notice>
            <Table head={["Feature", "Source", "Weight", "Odds per σ"]}>
              {features.map((f) => (
                <tr key={f.key}>
                  <Td>{f.label}</Td>
                  <Td className="text-muted-foreground">{f.source}</Td>
                  <Td className="tabular-nums">{f.weight === null ? "–" : f.weight.toFixed(2)}</Td>
                  <Td className="tabular-nums">{f.odds === null ? "–" : `×${f.odds.toFixed(2)}`}</Td>
                </tr>
              ))}
            </Table>
          </>
        )}
        {data && data.history.length > 1 && (
          <details className="text-small">
            <summary className="cursor-pointer text-muted-foreground">Every fit ({data.history.length})</summary>
            <Table className="mt-3" head={["Trained", "Hours", "Trouble", "Caught", "False alarms"]}>
              {data.history.map((h) => (
                <tr key={h.trainedAt}>
                  <Td>{dateTime(h.trainedAt)}</Td>
                  <Td className="tabular-nums">{num(h.rows)}</Td>
                  <Td className="tabular-nums">{num(h.trouble)}</Td>
                  <Td className="tabular-nums">{h.caught ?? "–"}</Td>
                  <Td className="tabular-nums">{h.falseAlarms ?? "–"}</Td>
                </tr>
              ))}
            </Table>
          </details>
        )}
        {data && (
          <details className="text-small">
            <summary className="cursor-pointer text-muted-foreground">Second voices, latest ({data.voices.length})</summary>
            {data.voices.length ? (
              <Table className="mt-3" head={["Route", "What", "Source", "Hermes", "Theirs", "Gap", "Read"]}>
                {data.voices.map((v) => (
                  <tr key={`${v.routeId}-${v.metric}`}>
                    <Td>{v.routeId}</Td>
                    <Td>{v.metric === "apy" ? "APY" : v.metric === "tvl" ? "TVL" : "Market price, SOL"}</Td>
                    <Td className="text-muted-foreground">{v.source}</Td>
                    <Td className="tabular-nums">{v.metric === "apy" ? pct(v.ours, 2) : v.metric === "tvl" ? `$${num(Math.round(v.ours))}` : v.ours.toFixed(5)}</Td>
                    <Td className="tabular-nums">{v.metric === "apy" ? pct(v.theirs, 2) : v.metric === "tvl" ? `$${num(Math.round(v.theirs))}` : v.theirs.toFixed(5)}</Td>
                    <Td className="tabular-nums">{pct(gap(v.ours, v.theirs), 2)}</Td>
                    <Td className="text-muted-foreground">{dateTime(v.at)}</Td>
                  </tr>
                ))}
              </Table>
            ) : (
              <EmptyNote>None read yet: the first come within the hour</EmptyNote>
            )}
          </details>
        )}
      </div>
    </Panel>
  )
}
