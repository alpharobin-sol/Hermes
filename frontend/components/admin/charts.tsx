"use client"

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { cn } from "@/lib/utils"

// Charts for the admin, one series each, in one hue (--chart-1, set on the admin's root: bronze on Aurora, amber on
// Night, both checked for contrast and lightness on their surface). Thin marks, hairline grid, a tooltip on hover and
// on the arrow keys, and every chart has a table view, so no value needs the pointer.

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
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
  const left = Math.min(Math.max(x, 70), Math.max(70, width - 70))
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-[4px] border border-frame bg-card px-2.5 py-1.5 shadow-sm"
      style={{ left, top: y - 8 }}
    >
      {children}
    </div>
  )
}

export interface Column {
  key: string
  label: string // the axis label, short
  title: string // the tooltip's and table's label
  value: number
}

// Columns over time: value routed per day, builds per day
export function ColumnChart({
  data,
  format,
  axisFormat = format,
  height = 200,
  label,
  tableHead,
}: {
  data: Column[]
  format: (v: number) => string
  axisFormat?: (v: number) => string
  height?: number
  label: string
  tableHead: [string, string]
}) {
  const { ref, width } = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const [table, setTable] = useState(false)

  const padL = 52
  const padB = 24
  const plotW = Math.max(0, width - padL)
  const plotH = height - padB
  const { max, step } = niceMax(Math.max(0, ...data.map((d) => d.value)))
  const band = data.length ? plotW / data.length : 0
  const barW = Math.max(2, Math.min(24, band - 2))
  const y = (v: number) => plotH - (v / max) * plotH
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step)
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 56))))

  const onKey = (event: KeyboardEvent) => {
    if (!data.length) return
    if (event.key === "ArrowRight") setActive((a) => Math.min(data.length - 1, (a ?? -1) + 1))
    else if (event.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? data.length) - 1))
    else if (event.key === "Escape") setActive(null)
    else return
    event.preventDefault()
  }

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button type="button" onClick={() => setTable((t) => !t)} className="text-small text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
          {table ? "Show chart" : "Show as table"}
        </button>
      </div>
      {table ? (
        <DataTable head={tableHead} rows={data.map((d) => [d.title, format(d.value)])} />
      ) : (
        <div ref={ref} className="relative" style={{ height }}>
          {width > 0 && (
            <svg
              width={width}
              height={height}
              role="img"
              aria-label={`${label}. Use the arrow keys to read each value.`}
              tabIndex={0}
              onKeyDown={onKey}
              onBlur={() => setActive(null)}
              onPointerLeave={() => setActive(null)}
              className="overflow-visible outline-none focus-visible:outline-2 focus-visible:outline-ring"
            >
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={padL} x2={width} y1={y(t)} y2={y(t)} stroke="var(--row-line)" strokeWidth={1} />
                  <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-micro tabular-nums">
                    {axisFormat(t)}
                  </text>
                </g>
              ))}
              {data.map((d, i) => {
                const x = padL + i * band + (band - barW) / 2
                const top = y(d.value)
                const h = plotH - top
                const r = Math.min(4, h, barW / 2)
                return (
                  <g key={d.key} onPointerMove={() => setActive(i)}>
                    <rect x={padL + i * band} y={0} width={band} height={plotH} fill="transparent" />
                    {h > 0 && (
                      <path
                        d={`M${x},${plotH} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${plotH} Z`}
                        fill="var(--chart-1)"
                        opacity={active === null || active === i ? 1 : 0.55}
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
          {active !== null && data[active] && (
            <Tooltip x={padL + active * band + band / 2} y={y(data[active].value)} width={width}>
              <div className="text-body font-semibold">{format(data[active].value)}</div>
              <div className="text-micro text-muted-foreground">{data[active].title}</div>
            </Tooltip>
          )}
        </div>
      )}
    </div>
  )
}

export interface Point {
  at: string
  value: number | null
}

// A line over time: a route's Safety Score or APY. Gaps where the value was missing.
export function LineChart({
  data,
  format,
  axisFormat = format,
  height = 200,
  label,
  min,
  max: fixedMax,
  tableHead,
  when,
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
}) {
  const { ref, width } = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const [table, setTable] = useState(false)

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

  // One path per unbroken run
  const runs: string[] = []
  let run = ""
  data.forEach((d, i) => {
    if (d.value == null) {
      if (run) runs.push(run)
      run = ""
      return
    }
    run += `${run ? "L" : "M"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`
  })
  if (run) runs.push(run)
  const lastIndex = data.map((d) => d.value).findLastIndex((v) => v != null)

  const pick = (clientX: number, rect: DOMRect) => {
    if (!data.length) return
    const i = Math.round(((clientX - rect.left - padL) / Math.max(1, plotW)) * (data.length - 1))
    setActive(Math.max(0, Math.min(data.length - 1, i)))
  }
  const onKey = (event: KeyboardEvent) => {
    if (!data.length) return
    if (event.key === "ArrowRight") setActive((a) => Math.min(data.length - 1, (a ?? -1) + 1))
    else if (event.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? data.length) - 1))
    else if (event.key === "Escape") setActive(null)
    else return
    event.preventDefault()
  }
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 72))))
  const current = active !== null ? data[active] : null

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button type="button" onClick={() => setTable((t) => !t)} className="text-small text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
          {table ? "Show chart" : "Show as table"}
        </button>
      </div>
      {table ? (
        <DataTable head={tableHead} rows={[...data].reverse().map((d) => [when(d.at), d.value == null ? "–" : format(d.value)])} />
      ) : (
        <div ref={ref} className="relative" style={{ height }}>
          {width > 0 && (
            <svg
              width={width}
              height={height}
              role="img"
              aria-label={`${label}. Use the arrow keys to read each value.`}
              tabIndex={0}
              onKeyDown={onKey}
              onBlur={() => setActive(null)}
              onPointerMove={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
              onPointerLeave={() => setActive(null)}
              className="overflow-visible outline-none focus-visible:outline-2 focus-visible:outline-ring"
            >
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke="var(--row-line)" strokeWidth={1} />
                  <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-micro tabular-nums">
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
              {runs.map((d, i) => (
                <path key={i} d={d} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              ))}
              {lastIndex >= 0 && active === null && (
                <circle cx={x(lastIndex)} cy={y(data[lastIndex].value!)} r={4} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={2} />
              )}
              {current && (
                <>
                  <line x1={x(active!)} x2={x(active!)} y1={0} y2={plotH} stroke="var(--frame)" strokeWidth={1} />
                  {current.value != null && <circle cx={x(active!)} cy={y(current.value)} r={4} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={2} />}
                </>
              )}
            </svg>
          )}
          {current && (
            <Tooltip x={x(active!)} y={current.value != null ? y(current.value) : plotH / 2} width={width}>
              <div className="text-body font-semibold">{current.value == null ? "No reading" : format(current.value)}</div>
              <div className="text-micro text-muted-foreground">{when(current.at)}</div>
            </Tooltip>
          )}
        </div>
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

// Ranked bars, largest first, one hue: value routed per protocol, the funnel's steps. The figure is printed at each
// bar's end, so the bars need no tooltip.
export function RankedBars({ data, format, ranked = true, className }: { data: Bar[]; format: (v: number) => string; ranked?: boolean; className?: string }) {
  const rows = ranked ? [...data].sort((a, b) => b.value - a.value) : data
  const max = Math.max(0, ...rows.map((r) => r.value))
  return (
    <ul className={cn("flex flex-col gap-3", className)}>
      {rows.map((row) => (
        <li key={row.key} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 max-sm:grid-cols-[1fr_auto]">
          <div className="min-w-0 truncate text-small font-medium max-sm:col-span-1">
            {row.label}
            {row.sub && <div className="truncate text-micro font-normal text-muted-foreground">{row.sub}</div>}
          </div>
          <div className="h-2.5 rounded-full bg-secondary max-sm:order-3 max-sm:col-span-2">
            <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${max > 0 ? Math.max(row.value > 0 ? 1.5 : 0, (row.value / max) * 100) : 0}%` }} />
          </div>
          <div className="text-right text-small font-semibold tabular-nums">{format(row.value)}</div>
        </li>
      ))}
    </ul>
  )
}

export function DataTable({ head, rows }: { head: [string, string]; rows: string[][] }) {
  return (
    <div className="max-h-72 overflow-y-auto rounded-[4px] border border-hairline">
      <table className="w-full text-small">
        <thead className="sticky top-0 bg-card">
          <tr className="border-b border-hairline">
            {head.map((h) => (
              <th key={h} className="label-caps px-3 py-2 text-left last:text-right">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-row-line last:border-b-0">
              {row.map((cell, j) => (
                <td key={j} className="px-3 py-1.5 last:text-right tabular-nums">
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
