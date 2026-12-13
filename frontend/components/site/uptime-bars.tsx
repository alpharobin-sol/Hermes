"use client"

import { useEffect, useRef, useState, type KeyboardEvent } from "react"

import { Tooltip, useWidth } from "@/components/charts/chart-kit"
import type { Uptime, UptimeDay } from "@/lib/api/health"
import { cn } from "@/lib/utils"

// The status page's 90 days: a bar a day for the API and for live rates, coloured by the share that day (good from
// 99.5%, a warning from 95%), each with its number in a tooltip on hover and on the arrow keys, and a table of every
// day, so no value rests on colour or the pointer. Phones show 30 days, tablets 60, from 1024px all 90.

const DAYS = 90
const GOOD = 0.995
const FAIR = 0.95

type Metric = "api" | "rates"
type View = "chart" | "table"

const tone = (value: number | null) =>
  value === null ? "bg-hairline" : value >= GOOD ? "bg-success" : value >= FAIR ? "bg-warning" : "bg-destructive"

/** 99.93%, never rounded up to 100% */
export function share(value: number | null): string {
  if (value === null) return "No record"
  if (value >= 1) return "100%"
  return `${(Math.floor(value * 10_000) / 100).toFixed(2)}%`
}

const dayLabel = (day: string, year = true) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: year ? "numeric" : undefined, timeZone: "UTC" })

interface Slot {
  day: string
  record: UptimeDay | null
}

// 90 days ending today (UTC), the days before the record began left empty
function padded(days: UptimeDay[], asOf: string): Slot[] {
  const byDay = new Map(days.map((d) => [d.day, d]))
  const today = Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`)
  return Array.from({ length: DAYS }, (_, i) => {
    const day = new Date(today - (DAYS - 1 - i) * 86_400_000).toISOString().slice(0, 10)
    const record = byDay.get(day)
    return { day, record: record && record.expected > 0 ? record : null }
  })
}

// How many days show at this width, so the arrow keys stay on the bars in view
function useVisibleDays() {
  const [count, setCount] = useState(DAYS)
  useEffect(() => {
    const lg = window.matchMedia("(min-width: 1024px)")
    const sm = window.matchMedia("(min-width: 640px)")
    const update = () => setCount(lg.matches ? 90 : sm.matches ? 60 : 30)
    update()
    lg.addEventListener("change", update)
    sm.addEventListener("change", update)
    return () => {
      lg.removeEventListener("change", update)
      sm.removeEventListener("change", update)
    }
  }, [])
  return count
}

// The oldest 30 days only from 1024px, the next 30 from 640px
const hiddenBelow = (i: number) => (i < 30 ? "hidden lg:block" : i < 60 ? "hidden sm:block" : "block")

function Row({ label, metric, slots, today }: { label: string; metric: Metric; slots: Slot[]; today: string }) {
  const visible = useVisibleDays()
  const first = slots.length - visible
  const [active, setActive] = useState<number | null>(null)
  const bars = useRef<(HTMLSpanElement | null)[]>([])
  const { ref, width } = useWidth<HTMLDivElement>()
  // The share over the days in view, each weighted by its checks due, so the number matches the bars beside it
  const shown = slots.slice(first).flatMap((s) => (s.record ? [s.record] : []))
  const due = shown.reduce((sum, d) => sum + d.expected, 0)
  const total = due ? shown.reduce((sum, d) => sum + (d[metric] ?? 0) * d.expected, 0) / due : null
  const counted = shown.length

  const onKey = (event: KeyboardEvent) => {
    const last = slots.length - 1
    if (event.key === "ArrowRight") setActive((a) => (a === null || a < first ? first : Math.min(last, a + 1)))
    else if (event.key === "ArrowLeft") setActive((a) => (a === null || a < first ? last : Math.max(first, a - 1)))
    else if (event.key === "Home") setActive(first)
    else if (event.key === "End") setActive(last)
    else if (event.key === "Escape") setActive(null)
    else return
    event.preventDefault()
  }

  const bar = active === null ? null : bars.current[active]
  const slot = active === null ? null : slots[active]
  const value = slot?.record ? slot.record[metric] : null

  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="text-body font-semibold">{label}</h3>
        <p className="text-small text-muted-foreground">
          <span className="font-semibold text-foreground tabular-nums">{share(total)}</span>
          {counted > 0 && <> over {counted === 1 ? "1 day" : `${counted} days`}</>}
        </p>
      </div>
      <div
        ref={ref}
        role="group"
        tabIndex={0}
        aria-label={`${label}, a bar a day. Arrow keys read each day.`}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        onMouseLeave={() => setActive(null)}
        className="relative flex h-8 gap-0.5 rounded-tile outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card md:h-9"
      >
        {slots.map((s, i) => (
          <span
            key={s.day}
            ref={(node) => {
              bars.current[i] = node
            }}
            onMouseEnter={() => setActive(i)}
            className={cn(
              "min-w-0 flex-1 rounded-full transition-opacity duration-150",
              hiddenBelow(i),
              tone(s.record ? s.record[metric] : null),
              active !== null && active !== i && "opacity-40"
            )}
          />
        ))}
        {bar && slot && (
          <Tooltip x={bar.offsetLeft + bar.offsetWidth / 2} y={0} width={width}>
            <div className="text-small font-semibold tabular-nums">
              {label} {share(value)}
            </div>
            <div className="text-micro opacity-70">
              {dayLabel(slot.day)}
              {slot.day === today && ", so far"}
              {metric === "api" && slot.record && ` · ${slot.record.slots} of ${slot.record.expected} checks`}
            </div>
          </Tooltip>
        )}
      </div>
      <div className="mt-2 flex justify-between text-micro text-muted-foreground" aria-hidden="true">
        <span>
          <span className="sm:hidden">30 days ago</span>
          <span className="hidden sm:inline lg:hidden">60 days ago</span>
          <span className="hidden lg:inline">90 days ago</span>
        </span>
        <span>Today</span>
      </div>
    </div>
  )
}

const LEGEND = [
  { label: "99.5% or more", className: tone(1) },
  { label: "95 to 99.5%", className: tone(0.97) },
  { label: "Under 95%", className: tone(0.5) },
  { label: "No record", className: tone(null) },
]

export function UptimePanel({ uptime, asOf }: { uptime: Uptime; asOf: string }) {
  const [view, setView] = useState<View>("chart")
  const slots = padded(uptime.days, asOf)
  const today = asOf.slice(0, 10)
  const rows = [...uptime.days].filter((d) => d.expected > 0).reverse()

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="uptime-title" className="font-display text-heading font-semibold">
            Uptime
          </h2>
          <p className="mt-1 text-small text-muted-foreground">
            {uptime.since ? `Hermes's own record since ${dayLabel(uptime.since.slice(0, 10))}, a check every ${uptime.slotMinutes} minutes` : "The record starts with the API's first check"}
          </p>
        </div>
        <div role="radiogroup" aria-label="Uptime: chart or table" className="segmented pill-32 border-frame">
          {(["chart", "table"] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={view === option}
              onClick={() => setView(option)}
              className={cn(
                "pill text-small font-semibold transition-colors duration-150",
                view === option ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {option === "chart" ? "Chart" : "Table"}
            </button>
          ))}
        </div>
      </div>

      {view === "chart" ? (
        <>
          <div className="mt-8 grid gap-8">
            <Row label="API" metric="api" slots={slots} today={today} />
            <Row label="Live rates" metric="rates" slots={slots} today={today} />
          </div>
          <ul className="m-0 mt-6 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-micro text-muted-foreground">
            {LEGEND.map((item) => (
              <li key={item.label} className="flex items-center gap-2">
                <span aria-hidden="true" className={cn("h-3.5 w-2 rounded-full", item.className)} />
                {item.label}
              </li>
            ))}
          </ul>
        </>
      ) : rows.length === 0 ? (
        <p className="mt-8 text-small text-muted-foreground">No full check yet. The first one lands within 5 minutes.</p>
      ) : (
        <div className="mt-6 max-h-[440px] overflow-y-auto">
          <table className="w-full border-collapse text-small">
            <caption className="sr-only">Uptime by day, newest first</caption>
            <thead className="sticky top-0">
              <tr>
                {["Day", "API", "Live rates", "Deposits"].map((head, i) => (
                  <th
                    key={head}
                    scope="col"
                    className={cn("label-caps bg-plate px-2 py-2 first:rounded-l-row last:rounded-r-row sm:px-3", i === 0 ? "text-left" : "text-right")}
                  >
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.day} className="border-b border-row-line last:border-b-0">
                  <th scope="row" className="whitespace-nowrap px-2 py-2 text-left font-normal sm:px-3">
                    {d.day === today ? "Today" : dayLabel(d.day, false)}
                  </th>
                  <td className="px-2 py-2 text-right tabular-nums sm:px-3">{share(d.api)}</td>
                  <td className="px-2 py-2 text-right tabular-nums sm:px-3">{share(d.rates)}</td>
                  <td className="px-2 py-2 text-right tabular-nums sm:px-3">{share(d.deposits)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
