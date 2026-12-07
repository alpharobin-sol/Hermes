"use client"

import { Fragment, useEffect, useState } from "react"
import { adminFetch, type AuditRow } from "@/lib/admin/api"
import { dateTime, shortAddress } from "@/lib/admin/format"
import { Badge, EmptyNote, ErrorNote, Notice, PageHeader, Panel, Table, Td } from "../ui"

const FILTERS = [
  { value: "", label: "Everything" },
  { value: "route.", label: "Routes" },
  { value: "controls.", label: "Controls" },
  { value: "safety.", label: "Route score" },
  { value: "alerts.", label: "Alerts" },
  { value: "burn.", label: "Burns" },
  { value: "access.", label: "Access" },
  { value: "auth.", label: "Sign-ins" },
]

const PAGE = 100

// What changed, field by field: only the fields that differ
function diff(before: unknown, after: unknown): { key: string; from: string; to: string }[] {
  const show = (v: unknown) => (v === null || v === undefined ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v))
  if (before && after && typeof before === "object" && typeof after === "object" && !Array.isArray(before)) {
    const keys = [...new Set([...Object.keys(before as object), ...Object.keys(after as object)])]
    return keys
      .filter((k) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((after as Record<string, unknown>)[k]))
      .map((k) => ({ key: k, from: show((before as Record<string, unknown>)[k]), to: show((after as Record<string, unknown>)[k]) }))
  }
  if (before === null && after === null) return []
  return [{ key: "", from: show(before), to: show(after) }]
}

export function AuditPage() {
  const [filter, setFilter] = useState("")
  const [rows, setRows] = useState<AuditRow[]>([])
  const [chain, setChain] = useState<{ ok: boolean; rows: number; brokenAt: number | null } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [more, setMore] = useState(false)
  const [open, setOpen] = useState<number | null>(null)

  async function load(before?: number) {
    try {
      const data = await adminFetch<{ rows: AuditRow[]; chain: { ok: boolean; rows: number; brokenAt: number | null } }>(
        `/audit?limit=${PAGE}${filter ? `&action=${encodeURIComponent(filter)}` : ""}${before ? `&before=${before}` : ""}`
      )
      setRows((current) => (before ? [...current, ...data.rows] : data.rows))
      setChain(data.chain)
      setMore(data.rows.length === PAGE)
      setError(null)
    } catch (err) {
      setError(err)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Audit log" note="Every change, who made it, before and after">
        <select
          aria-label="Show"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="h-9 rounded-row border border-hairline bg-card px-3 text-small transition-colors duration-150 hover:border-frame"
        >
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </PageHeader>
      {chain && (
        <Notice tone={chain.ok ? "good" : "critical"}>
          {chain.ok
            ? `The chain checks out: all ${chain.rows} entries carry the hash of the one before. The database refuses edits and deletes`
            : `The chain breaks at entry ${chain.brokenAt}: a row was changed or removed outside Hermes. Check the database's own logs`}
        </Notice>
      )}
      <ErrorNote error={error} />
      <Panel title="Changes" note={FILTERS.find((f) => f.value === filter)?.label ?? "Everything"}>
        {rows.length === 0 ? (
          <EmptyNote>Nothing logged{filter ? " of this kind" : ""} yet</EmptyNote>
        ) : (
          <Table head={["When", "Who", "Action", "On", "Change", "From"]}>
            {rows.map((row) => {
              const changes = diff(row.before, row.after)
              return (
                <Fragment key={row.id}>
                  <tr>
                    <Td className="text-muted-foreground">{dateTime(row.at)}</Td>
                    <Td>
                      <span className="font-medium" title={row.actor}>
                        {row.actor === "unknown" || row.actor === "system" ? row.actor : shortAddress(row.actor)}
                      </span>
                      {row.role && <span className="ml-1.5 text-micro text-muted-foreground">{row.role}</span>}
                    </Td>
                    <Td>
                      {row.action.endsWith(".failed") || row.action === "auth.failed" || row.action === "auth.ip-refused" ? (
                        <Badge tone="critical">{row.action}</Badge>
                      ) : (
                        <span className="font-medium">{row.action}</span>
                      )}
                    </Td>
                    <Td>{row.target ?? "–"}</Td>
                    <Td className="whitespace-normal">
                      {changes.length === 0 ? (
                        <span className="text-muted-foreground">–</span>
                      ) : (
                        <button type="button" aria-expanded={open === row.id} onClick={() => setOpen(open === row.id ? null : row.id)} className="text-left text-teal underline-offset-2 hover:underline">
                          {changes.length === 1 && changes[0].key ? `${changes[0].key}: ${changes[0].from} → ${changes[0].to}`.slice(0, 80) : `${changes.length} changes`}
                        </button>
                      )}
                    </Td>
                    <Td className="text-muted-foreground">{row.ip ?? "–"}</Td>
                  </tr>
                  {open === row.id && (
                    <tr>
                      <Td colSpan={6} className="whitespace-normal bg-plate px-4">
                        <dl className="grid gap-2 text-small">
                          {changes.map((c) => (
                            <div key={c.key} className="grid gap-1 md:grid-cols-[160px_1fr]">
                              <dt className="label-caps">{c.key || "Value"}</dt>
                              <dd className="min-w-0 break-words">
                                <span className="text-muted-foreground">{c.from}</span> → <span className="font-medium">{c.to}</span>
                              </dd>
                            </div>
                          ))}
                          <div className="grid gap-1 md:grid-cols-[160px_1fr]">
                            <dt className="label-caps">Hash</dt>
                            <dd className="break-all text-muted-foreground">{row.hash}</dd>
                          </div>
                        </dl>
                      </Td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </Table>
        )}
        {more && (
          <button type="button" onClick={() => void load(rows[rows.length - 1]?.id)} className="btn-frame mt-4 pill-36 text-small">
            Show older
          </button>
        )}
      </Panel>
    </div>
  )
}
