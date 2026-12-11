"use client"

import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react"

// Chart parts shared by the app and the admin: one series in one hue (--chart-1, set by the page that holds the
// chart: bronze on Aurora, amber on Night, both checked for contrast and lightness on their surface). Hairline grid,
// a dark tooltip on hover and on the arrow keys, and a table of every value, so no value needs the pointer.

export type ChartView = "chart" | "table"

// A callback ref, so the chart is measured again when it comes back from the table view
export function useWidth<T extends HTMLElement>() {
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
export function usePatternId(prefix: string) {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9]/g, "")}`
}

export function Hatch({ id, strength = 0.55 }: { id: string; strength?: number }) {
  return (
    <pattern id={id} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width={6} height={6} fill="var(--chart-1)" fillOpacity={0.08} />
      <line x1={0} y1={0} x2={0} y2={6} stroke="var(--chart-1)" strokeOpacity={strength} strokeWidth={1.5} />
    </pattern>
  )
}

// Round axis steps: 1, 2 or 5 times a power of ten
export function niceMax(value: number): { max: number; step: number } {
  if (value <= 0) return { max: 1, step: 0.5 }
  const rough = value / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power
  return { max: Math.ceil(value / step) * step, step }
}

// A cut axis around a series: four round steps from just under its lowest value to just over its highest
export function niceRange(values: number[]): { min: number; max: number } {
  let lo = Math.min(...values)
  let hi = Math.max(...values)
  const flat = Math.abs(hi) * 0.02 || 1e-4
  if (hi - lo < flat) {
    lo -= flat
    hi += flat
  }
  const power = 10 ** Math.floor(Math.log10((hi - lo) / 4))
  for (const multiple of [1, 2, 2.5, 5, 10, 20]) {
    const step = multiple * power
    const min = Math.max(0, Math.floor(lo / step) * step)
    if (min + 4 * step >= hi) return { min, max: min + 4 * step }
  }
  return { min: 0, max: hi }
}

export function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(x, 72), Math.max(72, width - 72))
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-tile bg-foreground px-2.5 py-1.5 text-background shadow-lg"
      style={{ left, top: y - 10 }}
    >
      {children}
    </div>
  )
}

export function arrowKeys(length: number, setActive: (update: (a: number | null) => number | null) => void) {
  return (event: KeyboardEvent) => {
    if (!length) return
    if (event.key === "ArrowRight") setActive((a) => Math.min(length - 1, (a ?? -1) + 1))
    else if (event.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? length) - 1))
    else if (event.key === "Escape") setActive(() => null)
    else return
    event.preventDefault()
  }
}

export interface Point {
  at: string
  value: number | null
}

// A line over time: a route's Safety Score or APY. Gaps where the value was missing. A reference line (what the money
// would be without the route, say) is dashed in the muted ink and named where it ends, so it never reads as a second
// series. The ground under the line is
// hatched only when the axis starts at zero: a fill reads as an amount from the baseline, so over a cut axis (an APY
// between 4.6% and 5.4%) it would make a small move look large. The audit of 6 Dec 2026 caught that on the app's chart.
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
  reference,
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
  reference?: { value: number; label: string }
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
  const filled = lo === 0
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
  // The date under every few points, each date once: hourly points over a week would print a day several times
  const axisLabels: { i: number; text: string }[] = []
  data.forEach((d, i) => {
    if (i % labelEvery !== 0) return
    const text = when(d.at).split(",")[0]
    if (text !== axisLabels[axisLabels.length - 1]?.text) axisLabels.push({ i, text })
  })
  const current = active !== null ? data[active] : null
  const lastValue = lastIndex >= 0 ? data[lastIndex].value! : null
  const showReference = reference && reference.value >= lo && reference.value <= top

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
          {axisLabels.map(({ i, text }) => (
            <text key={data[i].at} x={x(i)} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-micro">
              {text}
            </text>
          ))}
          {showReference && (
            <g aria-hidden="true">
              <line
                x1={padL}
                x2={width - padR}
                y1={y(reference.value)}
                y2={y(reference.value)}
                stroke="var(--muted-foreground)"
                strokeOpacity={0.8}
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              {/* Named at its end, on the side away from where the line finishes, unless that side is the axis */}
              <text
                x={width - padR - 4}
                y={y(reference.value) + ((lastValue === null || lastValue >= reference.value) && y(reference.value) + 16 < plotH ? 14 : -7)}
                textAnchor="end"
                className="fill-muted-foreground text-micro"
              >
                {reference.label}
              </text>
            </g>
          )}
          {filled && runs.map((run, i) => <path key={`a${i}`} d={run.area} fill={`url(#${hatch})`} />)}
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

export function DataTable({ head, rows }: { head: [string, string]; rows: string[][] }) {
  return (
    <div className="max-h-[220px] overflow-y-auto">
      <table className="w-full border-collapse text-small">
        <thead className="sticky top-0">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="label-caps bg-plate px-3 py-2 text-left first:rounded-l-row last:rounded-r-row last:text-right">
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
