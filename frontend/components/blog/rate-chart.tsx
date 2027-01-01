"use client"

import { useState } from "react"

import { LineChart, type ChartEvent, type ChartView } from "@/components/charts/chart-kit"

const day = (at: string) => new Date(`${at.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
const percent = (v: number) => `${v.toFixed(2)}%`

// A route's APY through a paper's days: the app's own line chart, with its table one tap away. max fixes the scale, so
// two charts side by side compare.
export function RateChart({ name, days, apy, max, events, height = 240 }: { name: string; days: string[]; apy: (number | null)[]; max: number; events?: ChartEvent[]; height?: number }) {
  const [view, setView] = useState<ChartView>("chart")
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-4 text-small">
        <span className="font-semibold">{name}</span>
        <button
          type="button"
          onClick={() => setView(view === "chart" ? "table" : "chart")}
          className="-my-2 py-2 text-muted-foreground underline underline-offset-4 transition-colors duration-150 hover:text-foreground print:hidden"
        >
          {view === "chart" ? "Show as a table" : "Show the chart"}
          <span className="sr-only">, {name}</span>
        </button>
      </div>
      <LineChart
          data={days.map((at, i) => ({ at, value: apy[i] }))}
          format={percent}
          axisFormat={(v) => `${v.toFixed(0)}%`}
          axis
          min={0}
          max={max}
          height={height}
          view={view}
          events={events}
          label={`${name} APY, day by day`}
          tableHead={["Day", "APY"]}
          when={day}
      />
    </div>
  )
}
