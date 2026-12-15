"use client"

import { useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { Segmented } from "./ui"
import { DataTable, Hatch, arrowKeys, niceMax, usePatternId, useWidth, type ChartView } from "@/components/charts/chart-kit"

export { DataTable, LineChart, type ChartView, type Point } from "@/components/charts/chart-kit"

// Charts for the admin, one series each, in one hue (--chart-1 in globals.css: teal, the same as the site's charts,
// checked for contrast on both themes' cards). Columns are hatched capsules, the one in focus solid under a tag with
// its figure, so the eye lands on one figure at a time; its day is the bold label under it. Hairline grid, the focus
// moves with the pointer and the arrow keys, and every chart has a table view (the Chart and Table switch in its
// card's header), so no value needs the pointer.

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

export interface Column {
  key: string
  label: string // the axis label, short
  title: string // the tooltip's and table's label
  value: number
}

// Columns over time: value routed per day, builds per day. Capsules, after the payments dashboard the owner shared
// (15 Dec 2026): hatched, the one in focus solid under a tag carrying its figure and day. The focus is the last
// column (today) until the pointer or the arrow keys pick another.
export function ColumnChart({
  data,
  format,
  axisFormat = format,
  height = 240,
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
  const padT = 40 // room for the tag over the tallest column
  const plotW = Math.max(0, width - padL)
  const plotH = height - padB - padT
  const peak = Math.max(0, ...data.map((d) => d.value))
  const { max, step } = niceMax(peak)
  const band = data.length ? plotW / data.length : 0
  const barW = Math.max(3, Math.min(28, band * 0.62))
  const y = (v: number) => padT + plotH - (v / max) * plotH
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step)
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 56))))
  const focus = active ?? data.length - 1
  const focused = peak > 0 ? data[focus] : undefined
  const tagX = padL + focus * band + band / 2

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
            const h = padT + plotH - top
            const solid = peak > 0 && i === focus
            // A capsule: both ends round, the radius half its width, or half its height while it is shorter
            const r = Math.min(barW / 2, h / 2)
            return (
              <g key={d.key} onPointerMove={() => setActive(i)}>
                <rect x={padL + i * band} y={0} width={band} height={height - padB} fill="transparent" />
                {h > 0.5 && (
                  <rect
                    x={x + 0.5}
                    y={top + 0.5}
                    width={Math.max(0, barW - 1)}
                    height={Math.max(0, h - 1)}
                    rx={Math.max(0, r - 0.5)}
                    fill={solid ? "var(--chart-1)" : `url(#${hatch})`}
                    stroke="var(--chart-1)"
                    strokeWidth={1}
                    strokeOpacity={solid ? 1 : 0.6}
                  />
                )}
                {(i % labelEvery === 0 || i === focus) && (
                  <text
                    x={padL + i * band + band / 2}
                    y={height - 6}
                    textAnchor="middle"
                    className={cn("text-micro", i === focus && peak > 0 ? "fill-foreground font-semibold" : "fill-muted-foreground")}
                    opacity={i !== focus && Math.abs(i - focus) * band < 44 && peak > 0 ? 0 : 1}
                  >
                    {d.label}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      )}
      {peak === 0 && empty && (
        <div className="pointer-events-none absolute inset-x-0 grid place-items-center pl-[52px] text-small text-muted-foreground" style={{ top: padT, height: plotH }}>
          <span className="rounded-row bg-card px-3 py-1.5">{empty}</span>
        </div>
      )}
      {focused && width > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute"
          style={{
            left: tagX,
            top: y(focused.value) - 8,
            transform: `translate(${tagX < padL + 64 ? "-16px" : tagX > width - 64 ? "calc(-100% + 16px)" : "-50%"}, -100%)`,
          }}
        >
          <span className="pill pill-28 whitespace-nowrap bg-foreground text-small font-semibold tabular-nums text-background shadow-menu">
            <span>{format(focused.value)}</span>
          </span>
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

// Ranked rows, largest first: the name and its note on one line, the figure at the right, a thin meter under it.
// Value routed per protocol, the funnel's steps. The figure is printed, so the meters need no tooltip.
export function RankedBars({ data, format, ranked = true, className }: { data: Bar[]; format: (v: number) => string; ranked?: boolean; className?: string }) {
  const rows = ranked ? [...data].sort((a, b) => b.value - a.value) : data
  const max = Math.max(0, ...rows.map((r) => r.value))
  return (
    <ul className={cn("flex flex-col gap-4", className)}>
      {rows.map((row) => (
        <li key={row.key} className="min-w-0">
          <div className="flex items-center gap-2 text-small">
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

