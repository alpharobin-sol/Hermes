"use client"

import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { Segmented } from "./ui"

// Charts for the admin, one series each, in one hue (--chart-1, set on the admin's root: bronze on Aurora, amber on
// Night, both checked for contrast and lightness on their surface). Bars are outlined and hatched, the one in focus
// solid, so the eye lands on one figure at a time. Hairline grid, a dark tooltip on hover and on the arrow keys, and
// every chart has a table view (the Chart and Table switch in its card's header), so no value needs the pointer.

export type ChartView = "chart" | "table"

export function ViewToggle({ value, onChange, label }: { value: ChartView; onChange: (view: ChartView) => void; label: string }) {
  return (
    <Segmented
      size="sm"
      label={`${label}: chart or table`}
      value={value}
      onChange={onChange}
      options={[
        { value: "chart", label: "Chart" },
        { value: "table", label: "Table" },
      ]}
    />
  )
}

// A callback ref, so the chart is measured again when it comes back from the table view
function useWidth<T extends HTMLElement>() {
  const [node, setNode] = useState<T | null>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!node) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])
  return { ref: setNode, width }
}

// An id safe inside url(#…): React's ids carry colons or guillemets
function usePatternId(prefix: string) {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9]/g, "")}`
}

function Hatch({ id, strength = 0.55 }: { id: string; strength?: number }) {
  return (
    <pattern id={id} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width={6} height={6} fill="var(--chart-1)" fillOpacity={0.08} />
      <line x1={0} y1={0} x2={0} y2={6} stroke="var(--chart-1)" strokeOpacity={strength} strokeWidth={1.5} />
    </pattern>
  )
}

// Round axis steps: 1, 2 or 5 times a power of ten
function niceMax(value: number): { max: number; step: number } {
  if (value <= 0) return { max: 1, step: 0.5 }
  const rough = value / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power
  return { max: Math.ceil(value / step) * step, step }
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(x, 72), Math.max(72, width - 72))
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-[6px] bg-foreground px-2.5 py-1.5 text-background shadow-lg"
      style={{ left, top: y - 10 }}
    >
      {children}
    </div>
  )
}

function arrowKeys(length: number, setActive: (update: (a: number | null) => number | null) => void) {
  return (event: KeyboardEvent) => {
    if (!length) return
    if (event.key === "ArrowRight") setActive((a) => Math.min(length - 1, (a ?? -1) + 1))
    else if (event.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? length) - 1))
    else if (event.key === "Escape") setActive(() => null)
    else return
    event.preventDefault()
  }
}

export interface Column {
  key: string
  label: string // the axis label, short
  title: string // the tooltip's and table's label
  value: number
}

// Columns over time: value routed per day, builds per day. The last column (today) is solid until another is read.
export function ColumnChart({
  data,
  format,
  axisFormat = format,
  height = 220,
  label,
  tableHead,
  view = "chart",
  empty,
}: {
  data: Column[]
  format: (v: number) => string
  axisFormat?: (v: number) => string
  height?: number
  label: string
  tableHead: [string, string]
  view?: ChartView
  empty?: ReactNode // shown over the axes while every column is zero
}) {
  const { ref, width } = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const hatch = usePatternId("hatch")

  if (view === "table") return <DataTable head={tableHead} rows={[...data].reverse().map((d) => [d.title, format(d.value)])} />

  const padL = 52
  const padB = 24
  const plotW = Math.max(0, width - padL)
  const plotH = height - padB
  const peak = Math.max(0, ...data.map((d) => d.value))
  const { max, step } = niceMax(peak)
  const band = data.length ? plotW / data.length : 0
  const barW = Math.max(2, Math.min(28, band - Math.max(2, band * 0.28)))
  const y = (v: number) => plotH - (v / max) * plotH
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step)
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 56))))
  const focus = active ?? data.length - 1

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${label}. Use the arrow keys to read each value.`}
          tabIndex={0}
          onKeyDown={arrowKeys(data.length, setActive)}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
          className="overflow-visible outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          <defs>
            <Hatch id={hatch} />
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width} y1={y(t)} y2={y(t)} stroke="var(--row-line)" strokeWidth={1} strokeDasharray={t === 0 ? undefined : "2 4"} />
              <text x={padL - 10} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-micro tabular-nums">
                {axisFormat(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = padL + i * band + (band - barW) / 2
            const top = y(d.value)
            const h = plotH - top
            const r = Math.min(4, h, barW / 2)
            const solid = peak > 0 && i === focus
            return (
              <g key={d.key} onPointerMove={() => setActive(i)}>
                <rect x={padL + i * band} y={0} width={band} height={plotH} fill="transparent" />
                {h > 0.5 && (
                  <path
                    d={`M${x + 0.5},${plotH} V${top + r} Q${x + 0.5},${top + 0.5} ${x + r},${top + 0.5} H${x + barW - r} Q${x + barW - 0.5},${top + 0.5} ${x + barW - 0.5},${top + r} V${plotH} Z`}
                    fill={solid ? "var(--chart-1)" : `url(#${hatch})`}
                    stroke="var(--chart-1)"
                    strokeWidth={1}
                    strokeOpacity={solid ? 1 : 0.7}
                  />
                )}
                {i % labelEvery === 0 && (
                  <text x={padL + i * band + band / 2} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-micro">
                    {d.label}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      )}
      {peak === 0 && empty && (
        <div className="pointer-events-none absolute inset-x-0 top-0 grid place-items-center pl-[52px] text-small text-muted-foreground" style={{ height: plotH }}>
          <span className="rounded-[6px] bg-card px-3 py-1.5">{empty}</span>
        </div>
      )}
      {active !== null && data[active] && (
        <Tooltip x={padL + active * band + band / 2} y={y(data[active].value)} width={width}>
          <div className="text-small font-semibold tabular-nums">{format(data[active].value)}</div>
          <div className="text-micro opacity-70">{data[active].title}</div>
        </Tooltip>
      )}
    </div>
  )
}

export interface Point {
  at: string
  value: number | null
}

// A line over time: a route's Safety Score or APY, with the ground under it hatched. Gaps where the value was missing.
export function LineChart({
  data,
  format,
  axisFormat = format,
  height = 220,
  label,
  min,
  max: fixedMax,
  tableHead,
  when,
  view = "chart",
}: {
  data: Point[]
  format: (v: number) => string
  axisFormat?: (v: number) => string
  height?: number
  label: string
  min?: number
  max?: number
  tableHead: [string, string]
  when: (at: string) => string
  view?: ChartView
}) {
  const { ref, width } = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const hatch = usePatternId("area")

  if (view === "table") return <DataTable head={tableHead} rows={[...data].reverse().map((d) => [when(d.at), d.value == null ? "–" : format(d.value)])} />

  const padL = 52
  const padR = 12
  const padB = 24
  const plotW = Math.max(0, width - padL - padR)
  const plotH = height - padB
  const values = data.map((d) => d.value).filter((v): v is number => v != null)
  const lo = min ?? 0
  const { max, step } = fixedMax != null ? { max: fixedMax, step: (fixedMax - lo) / 4 } : niceMax(Math.max(lo + 1e-9, ...values) - lo)
  const top = fixedMax != null ? max : lo + max
  const x = (i: number) => padL + (data.length > 1 ? (i / (data.length - 1)) * plotW : plotW / 2)
  const y = (v: number) => plotH - ((v - lo) / (top - lo)) * plotH
  const ticks = Array.from({ length: Math.round((top - lo) / step) + 1 }, (_, i) => lo + i * step)

  // One line and one area per unbroken run
  const runs: { line: string; area: string }[] = []
  let points: [number, number][] = []
  const flush = () => {
    if (points.length) {
      const line = points.map(([px, py], j) => `${j ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join("")
      const area = `${line}L${points[points.length - 1][0].toFixed(1)},${plotH}L${points[0][0].toFixed(1)},${plotH}Z`
      runs.push({ line, area })
    }
    points = []
  }
  data.forEach((d, i) => (d.value == null ? flush() : points.push([x(i), y(d.value)])))
  flush()
  const lastIndex = data.map((d) => d.value).findLastIndex((v) => v != null)

  const pick = (clientX: number, rect: DOMRect) => {
    if (!data.length) return
    const i = Math.round(((clientX - rect.left - padL) / Math.max(1, plotW)) * (data.length - 1))
    setActive(Math.max(0, Math.min(data.length - 1, i)))
  }
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 72))))
  const current = active !== null ? data[active] : null

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${label}. Use the arrow keys to read each value.`}
          tabIndex={0}
          onKeyDown={arrowKeys(data.length, setActive)}
          onBlur={() => setActive(null)}
          onPointerMove={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setActive(null)}
          className="overflow-visible outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          <defs>
            <Hatch id={hatch} strength={0.35} />
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke="var(--row-line)" strokeWidth={1} strokeDasharray={t === lo ? undefined : "2 4"} />
              <text x={padL - 10} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-micro tabular-nums">
                {axisFormat(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) =>
            i % labelEvery === 0 ? (
              <text key={d.at} x={x(i)} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-micro">
                {when(d.at).split(",")[0]}
              </text>
            ) : null
          )}
          {runs.map((run, i) => (
            <path key={`a${i}`} d={run.area} fill={`url(#${hatch})`} />
          ))}
          {runs.map((run, i) => (
            <path key={`l${i}`} d={run.line} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {lastIndex >= 0 && active === null && (
            <circle cx={x(lastIndex)} cy={y(data[lastIndex].value!)} r={4} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={2} />
          )}
          {current && (
            <>
              <line x1={x(active!)} x2={x(active!)} y1={0} y2={plotH} stroke="var(--frame)" strokeWidth={1} strokeDasharray="3 3" />
              {current.value != null && <circle cx={x(active!)} cy={y(current.value)} r={4} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={2} />}
            </>
          )}
        </svg>
      )}
      {current && (
        <Tooltip x={x(active!)} y={current.value != null ? y(current.value) : plotH / 2} width={width}>
          <div className="text-small font-semibold tabular-nums">{current.value == null ? "No reading" : format(current.value)}</div>
          <div className="text-micro opacity-70">{when(current.at)}</div>
        </Tooltip>
      )}
    </div>
  )
}

export interface Bar {
  key: string
  label: ReactNode
  value: number
  sub?: ReactNode
}

// Ranked rows, largest first: the name and its note on one line, the figure at the right, a thin meter under it.
// Value routed per protocol, the funnel's steps. The figure is printed, so the meters need no tooltip.
export function RankedBars({ data, format, ranked = true, className }: { data: Bar[]; format: (v: number) => string; ranked?: boolean; className?: string }) {
  const rows = ranked ? [...data].sort((a, b) => b.value - a.value) : data
  const max = Math.max(0, ...rows.map((r) => r.value))
  return (
    <ul className={cn("flex flex-col gap-4", className)}>
      {rows.map((row) => (
        <li key={row.key} className="min-w-0">
          <div className="flex items-baseline gap-2 text-small">
            <span className="min-w-0 truncate font-medium">{row.label}</span>
            {row.sub && <span className="min-w-0 shrink truncate text-muted-foreground">{row.sub}</span>}
            <span className="ml-auto shrink-0 font-semibold tabular-nums">{format(row.value)}</span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
            <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${max > 0 ? Math.max(row.value > 0 ? 1.5 : 0, (row.value / max) * 100) : 0}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

export function DataTable({ head, rows }: { head: [string, string]; rows: string[][] }) {
  return (
    <div className="max-h-[220px] overflow-y-auto">
      <table className="w-full border-collapse text-small">
        <thead className="sticky top-0">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="label-caps bg-plate px-3 py-2 text-left first:rounded-l-[4px] last:rounded-r-[4px] last:text-right">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-row-line last:border-b-0">
              {row.map((cell, j) => (
                <td key={j} className="px-3 py-2 tabular-nums last:text-right">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
