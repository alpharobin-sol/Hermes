"use client"

// Hermes's mark (GET /api/admin/intelligence/marks, 2 Jan 2027, the owner's ask: everything Hermes builds carries it):
// of what Hermes built and what landed in 30 days, how much carries the mark, by kind. A gap here is a transaction
// nothing on chain shows as Hermes's.

import { num } from "@/lib/admin/format"
import { EmptyNote, ErrorNote, Panel, Stat, StatStrip, Table, Td, useAdminData } from "./ui"

interface MarkRow {
  kind: string
  built: number
  built_unmarked: number
  landed: number
  landed_unmarked: number
}

export function MarksPanel() {
  const { data, error } = useAdminData<{ kinds: MarkRow[] }>("/intelligence/marks", 300_000)
  const kinds = data?.kinds ?? []
  const sum = (key: keyof Omit<MarkRow, "kind">) => kinds.reduce((a, r) => a + r[key], 0)
  const builtGap = sum("built_unmarked")
  const landedGap = sum("landed_unmarked")
  return (
    <Panel title="Hermes's mark" note="Every transaction Hermes builds carries a mark anyone can find on chain. What went out without it in 30 days">
      <div className="flex flex-col gap-4">
        <ErrorNote error={error} />
        {data && !kinds.length ? (
          <EmptyNote>No transactions in 30 days</EmptyNote>
        ) : (
          data && (
            <>
              <StatStrip label="Marks in 30 days" inset className="sm:grid-cols-2">
                <Stat label="Built without it" value={num(builtGap)} sub={`Of ${num(sum("built"))} built`} tone={builtGap ? "warning" : "good"} />
                <Stat label="Landed without it" value={num(landedGap)} sub={`Of ${num(sum("landed"))} landed`} tone={landedGap ? "critical" : "good"} />
              </StatStrip>
              <Table head={["Kind", "Built", "Without", "Landed", "Without"]}>
                {kinds.map((r) => (
                  <tr key={r.kind}>
                    <Td>{r.kind}</Td>
                    <Td className="tabular-nums">{num(r.built)}</Td>
                    <Td className="tabular-nums">{num(r.built_unmarked)}</Td>
                    <Td className="tabular-nums">{num(r.landed)}</Td>
                    <Td className="tabular-nums">{num(r.landed_unmarked)}</Td>
                  </tr>
                ))}
              </Table>
            </>
          )
        )}
      </div>
    </Panel>
  )
}
