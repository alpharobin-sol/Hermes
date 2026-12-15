"use client"

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"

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

// half: half the tooltip's widest, so it stays inside the chart near either edge
export function Tooltip({ x, y, width, half = 72, children }: { x: number; y: number; width: number; half?: number; children: ReactNode }) {
  const left = Math.min(Math.max(x, half), Math.max(half, width - half))
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 w-max -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-tile bg-foreground px-2.5 py-1.5 text-background shadow-lg"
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

// Something that happened on the route, pinned under the line at its time: a sign the watch saw, a change to the
// route's terms, the Safety Score crossing the Top rated line. Facts Hermes recorded, never a signal to buy or sell.
export interface ChartEvent {
  at: string
  title: string
  detail?: string
  tone: "hold" | "warn" | "info"
}

const EVENT_TONE: Record<ChartEvent["tone"], string> = {
  hold: "var(--destructive)",
  warn: "var(--warning)",
  info: "var(--muted-foreground)",
}
export const eventTone = (tone: ChartEvent["tone"]) => EVENT_TONE[tone]

// A smooth line through the readings that never overshoots them (monotone cubic, as d3's curveMonotoneX): between
// two readings it rises or falls only as they do, so it draws no peak or dip Hermes didn't read
function monotone(points: [number, number][]): string {
  const n = points.length
  const f = (v: number) => v.toFixed(1)
  if (n === 0) return ""
  if (n < 3) return points.map(([x, y], i) => `${i ? "L" : "M"}${f(x)},${f(y)}`).join("")
  const h: number[] = []
  const s: number[] = []
  for (let i = 0; i < n - 1; i++) {
    h.push(points[i + 1][0] - points[i][0])
    s.push(h[i] ? (points[i + 1][1] - points[i][1]) / h[i] : 0)
  }
  const t: number[] = new Array(n).fill(0)
  for (let i = 1; i < n - 1; i++) {
    const p = (s[i - 1] * h[i] + s[i] * h[i - 1]) / (h[i - 1] + h[i] || 1)
    t[i] = (Math.sign(s[i - 1]) + Math.sign(s[i])) * Math.min(Math.abs(s[i - 1]), Math.abs(s[i]), 0.5 * Math.abs(p)) || 0
  }
  t[0] = h[0] ? (3 * s[0] - t[1]) / 2 : t[1]
  t[n - 1] = h[n - 2] ? (3 * s[n - 2] - t[n - 2]) / 2 : t[n - 2]
  // The ends keep the sign of their segment, so the line leaves and meets them without a hook
  if (Math.sign(t[0]) !== Math.sign(s[0])) t[0] = 0
  if (Math.sign(t[n - 1]) !== Math.sign(s[n - 2])) t[n - 1] = 0
  let d = `M${f(points[0][0])},${f(points[0][1])}`
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i]
    const [x1, y1] = points[i + 1]
    const dx = (x1 - x0) / 3
    d += `C${f(x0 + dx)},${f(y0 + t[i] * dx)},${f(x1 - dx)},${f(y1 - t[i + 1] * dx)},${f(x1)},${f(y1)}`
  }
  return d
}

// A line over time: a route's APY, deposits or Safety Score, a staking token's year, a token's holders.
// - The line is smooth but never overshoots a reading, with gaps where Hermes has no reading (a hatched band).
// - The axis sits on the right, as trading charts put it, so the line gets the width, and a tag on it carries the
//   latest value, or the one under the pointer.
// - Under the line, a soft glow of fixed depth, never an area: over a cut axis (an APY between 4.6% and 5.4%) an area
//   reads as an amount from the baseline and makes a small move look large (the audit of 6 Dec 2026). An axis that
//   starts at zero gets its hatched area as before.
// - Pointing or dragging along it reads each value: the line past that point dims, the way Coinbase's charts do, and
//   onActive hands the point to a headline over the chart (then there is no floating tooltip).
// - events: pins on a rail under the line, each at its time. Pins closer than 12px merge into a count.
// - extremes: the range's high and low, named on the line. tag: the latest value (or the one under the pointer) in
//   a pill on the axis, in tagFormat.
// - reference: a dashed line in the muted ink, named where it ends; between fills the gap between it and the line
//   (what 10 SOL in a staking token made over holding it, say).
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
  between = false,
  events,
  activeEvent = null,
  onEventChange,
  onActive,
  extremes = false,
  tag = false,
  tagFormat,
  curve = "smooth",
  area,
  revealKey,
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
  between?: boolean
  events?: ChartEvent[]
  activeEvent?: number | null
  onEventChange?: (index: number | null) => void
  onActive?: (index: number | null) => void
  extremes?: boolean
  tag?: boolean
  tagFormat?: (v: number) => string
  curve?: "smooth" | "step"
  area?: boolean // hatched area to the axis: by default only when the axis starts at zero
  revealKey?: string
}) {
  const { ref, width } = useWidth<HTMLDivElement>()
  const [active, setActiveState] = useState<number | null>(null)
  const [hoverEvent, setHoverEvent] = useState<number | null>(null)
  const hatch = usePatternId("area")
  const gapHatch = usePatternId("gap")
  const under = usePatternId("under")
  const soft = usePatternId("soft")
  const upTo = usePatternId("upto")

  const setActive = setActiveState
  // Tell the headline after the render, never inside a state update
  const told = useRef<number | null>(null)
  const onActiveRef = useRef(onActive)
  useEffect(() => {
    onActiveRef.current = onActive
  })
  useEffect(() => {
    if (told.current === active) return
    told.current = active
    onActiveRef.current?.(active)
  }, [active])

  if (view === "table") return <DataTable head={tableHead} rows={[...data].reverse().map((d) => [when(d.at), d.value == null ? "–" : format(d.value)])} />

  const values = data.map((d) => d.value).filter((v): v is number => v != null)
  const lo = min ?? 0
  const filled = (area ?? lo === 0) && !between
  const { max, step } = fixedMax != null ? { max: fixedMax, step: (fixedMax - lo) / 4 } : niceMax(Math.max(lo + 1e-9, ...values) - lo)
  const top = fixedMax != null ? max : lo + max
  const ticks = Array.from({ length: Math.round((top - lo) / step) + 1 }, (_, i) => lo + i * step)

  // The axis gutter fits its longest label: about 6.4px a character at 11px
  const tagText = (v: number) => (tagFormat ?? format)(v)
  const longest = Math.max(...ticks.map((t) => axisFormat(t).length), values.length ? tagText(values[values.length - 1]).length : 0)
  const axisW = Math.max(30, Math.ceil(longest * 6.4) + (tag ? 18 : 10))
  const padL = 2
  const padT = extremes ? 20 : 10
  const rail = events && events.length ? 22 : 0
  const padB = 22 + rail
  const plotW = Math.max(0, width - padL - axisW)
  const plotTop = padT
  const plotBottom = height - padB
  const plotH = Math.max(1, plotBottom - plotTop)
  const right = padL + plotW
  // The latest reading sits a little in from the axis, so its dot and the tag beside it don't touch
  const inset = tag ? 12 : 0
  const x = (i: number) => padL + (data.length > 1 ? (i / (data.length - 1)) * (plotW - inset) : plotW / 2)
  const y = (v: number) => plotTop + plotH - ((v - lo) / (top - lo || 1)) * plotH

  // A score moves in whole steps, so it is drawn as steps; everything else as a smooth line
  const draw = (pts: [number, number][]) =>
    curve === "step"
      ? pts.map(([px, py], j) => (j ? `H${px.toFixed(1)}V${py.toFixed(1)}` : `M${px.toFixed(1)},${py.toFixed(1)}`)).join("")
      : monotone(pts)

  // One path per unbroken run, and the gaps between runs
  const runs: { line: string; area: string; from: number; to: number }[] = []
  const gaps: { from: number; to: number }[] = []
  let points: [number, number][] = []
  let runStart = -1
  let lastValid = -1
  data.forEach((d, i) => {
    if (d.value == null) {
      if (points.length) {
        const line = draw(points)
        runs.push({
          line,
          area: `${line}L${points[points.length - 1][0].toFixed(1)},${plotBottom}L${points[0][0].toFixed(1)},${plotBottom}Z`,
          from: runStart,
          to: i - 1,
        })
      }
      points = []
      return
    }
    if (!points.length) {
      runStart = i
      if (lastValid >= 0 && i - lastValid > 1) gaps.push({ from: lastValid, to: i })
    }
    points.push([x(i), y(d.value)])
    lastValid = i
  })
  if (points.length) {
    const line = draw(points)
    runs.push({ line, area: `${line}L${points[points.length - 1][0].toFixed(1)},${plotBottom}L${points[0][0].toFixed(1)},${plotBottom}Z`, from: runStart, to: data.length - 1 })
  }
  const lastIndex = data.map((d) => d.value).findLastIndex((v) => v != null)
  const lastValue = lastIndex >= 0 ? data[lastIndex].value! : null
  const showReference = reference && reference.value >= lo && reference.value <= top
  const refY = showReference ? y(reference.value) : null

  // The range's high and low, each at its first reading
  let hiIndex = -1
  let loIndex = -1
  if (extremes && values.length > 2) {
    data.forEach((d, i) => {
      if (d.value == null) return
      if (hiIndex < 0 || d.value > data[hiIndex].value!) hiIndex = i
      if (loIndex < 0 || d.value < data[loIndex].value!) loIndex = i
    })
    if (data[hiIndex].value === data[loIndex].value) hiIndex = loIndex = -1
  }

  // Events at their nearest point in time, merged where their pins would touch
  const times = data.map((d) => Date.parse(d.at))
  const nearest = (at: number) => {
    let best = 0
    for (let i = 1; i < times.length; i++) if (Math.abs(times[i] - at) < Math.abs(times[best] - at)) best = i
    return best
  }
  const pins: { index: number; px: number; events: number[] }[] = []
  ;(events ?? []).forEach((event, e) => {
    const at = Date.parse(event.at)
    if (!times.length || at < times[0] - 86_400_000 || at > times[times.length - 1] + 86_400_000) return
    const index = nearest(at)
    const px = x(index)
    const last = pins[pins.length - 1]
    if (last && px - last.px < 12) last.events.push(e)
    else pins.push({ index, px, events: [e] })
  })
  const shownEvent = hoverEvent ?? activeEvent
  const eventPin = shownEvent != null ? pins.find((pin) => pin.events.includes(shownEvent)) : undefined

  const pickPoint = (clientX: number, rect: DOMRect) => {
    if (!data.length) return
    const i = Math.round(((clientX - rect.left - padL) / Math.max(1, plotW)) * (data.length - 1))
    setActive(Math.max(0, Math.min(data.length - 1, i)))
  }
  const pickPin = (clientX: number, rect: DOMRect) => {
    const px = clientX - rect.left
    let best: (typeof pins)[number] | undefined
    for (const pin of pins) if (Math.abs(pin.px - px) <= 14 && (!best || Math.abs(pin.px - px) < Math.abs(best.px - px))) best = pin
    const next = best ? best.events[0] : null
    setHoverEvent(next)
    onEventChange?.(next)
    return !!best
  }
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const py = event.clientY - rect.top
    if (rail && py > plotBottom + 2 && py < plotBottom + rail + 4) {
      if (pickPin(event.clientX, rect)) {
        setActive(null)
        return
      }
    } else if (hoverEvent != null) {
      setHoverEvent(null)
      onEventChange?.(null)
    }
    pickPoint(event.clientX, rect)
  }
  const leave = () => {
    setActive(null)
    if (hoverEvent != null) {
      setHoverEvent(null)
      onEventChange?.(null)
    }
  }

  // Up to five dates along the bottom, fewer on a narrow chart, each date once
  const slots = Math.max(2, Math.min(5, Math.floor(plotW / 76)))
  const axisLabels: { i: number; text: string }[] = []
  if (data.length > 1) {
    for (let k = 0; k < slots; k++) {
      const i = Math.round(((k + 0.5) / slots) * (data.length - 1))
      const text = when(data[i].at).split(",")[0]
      if (text !== axisLabels[axisLabels.length - 1]?.text) axisLabels.push({ i, text })
    }
  }
  const current = active !== null ? data[active] : null
  const tagIndex = current?.value != null ? active! : lastIndex
  const tagValue = tagIndex >= 0 ? data[tagIndex].value : null
  const tagY = tagValue != null ? Math.min(plotBottom - 9, Math.max(plotTop + 9, y(tagValue))) : null
  const dimmed = active !== null || eventPin !== undefined
  const cut = active !== null ? x(active) : eventPin ? eventPin.px : right
  const lineColor = "var(--chart-1)"

  return (
    <div ref={ref} className="relative select-none" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${label}. Use the arrow keys to read each value.`}
          tabIndex={0}
          onKeyDown={arrowKeys(data.length, setActive)}
          onBlur={() => setActive(null)}
          onPointerMove={move}
          onPointerDown={move}
          onPointerLeave={leave}
          onPointerUp={(event) => event.pointerType !== "mouse" && leave()}
          onPointerCancel={leave}
          className="touch-pan-y overflow-visible outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          <defs>
            <Hatch id={hatch} strength={0.35} />
            <pattern id={gapHatch} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1={0} y1={0} x2={0} y2={6} stroke="var(--muted-foreground)" strokeOpacity={0.22} strokeWidth={1} />
            </pattern>
            <clipPath id={under}>
              {runs.map((run, i) => (
                <path key={i} d={run.area} />
              ))}
            </clipPath>
            <clipPath id={upTo}>
              <rect x={0} y={0} width={Math.max(0, cut)} height={height} />
            </clipPath>
            <filter id={soft} x="-10%" y="-60%" width="120%" height="220%">
              <feGaussianBlur stdDeviation={8} />
            </filter>
          </defs>

          {ticks.map((t) => {
            const ty = y(t)
            const hidden = tag && tagY != null && Math.abs(ty - tagY) < 14
            return (
              <g key={t}>
                <line x1={padL} x2={right} y1={ty} y2={ty} stroke="var(--row-line)" strokeWidth={1} strokeDasharray={t === lo ? undefined : "1 4"} strokeLinecap="round" />
                {!hidden && (
                  <text x={right + 8} y={ty} dy="0.32em" className="fill-muted-foreground text-micro tabular-nums">
                    {axisFormat(t)}
                  </text>
                )}
              </g>
            )
          })}
          {axisLabels.map(({ i, text }) => (
            <text key={data[i].at} x={x(i)} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-micro">
              {text}
            </text>
          ))}

          {gaps.map((gap) => (
            <rect key={gap.from} x={x(gap.from)} y={plotTop} width={Math.max(0, x(gap.to) - x(gap.from))} height={plotH} fill={`url(#${gapHatch})`} opacity={0.7} />
          ))}

          {showReference && (
            <g aria-hidden="true">
              {between &&
                runs.map((run, i) => {
                  const startX = x(run.from)
                  const endX = x(run.to)
                  const line = run.line
                  return <path key={`b${i}`} d={`${line}L${endX.toFixed(1)},${refY!.toFixed(1)}L${startX.toFixed(1)},${refY!.toFixed(1)}Z`} fill={lineColor} fillOpacity={0.1} />
                })}
              <line x1={padL} x2={right} y1={refY!} y2={refY!} stroke="var(--muted-foreground)" strokeOpacity={0.8} strokeWidth={1.5} strokeDasharray="5 4" />
              {/* Named at its end, on the side away from where the line finishes, unless that side is the axis */}
              <text
                x={right - 4}
                y={refY! + ((lastValue === null || lastValue >= reference.value) && refY! + 16 < plotBottom ? 14 : -7)}
                textAnchor="end"
                className="fill-muted-foreground text-micro"
              >
                {reference.label}
              </text>
            </g>
          )}

          <g key={revealKey} className={revealKey ? "chart-reveal" : undefined}>
            {filled && runs.map((run, i) => <path key={`a${i}`} d={run.area} fill={`url(#${hatch})`} />)}
            {!filled && !between && (
              <g clipPath={`url(#${under})`} aria-hidden="true">
                {runs.map((run, i) => (
                  <path
                    key={`g${i}`}
                    d={run.line}
                    fill="none"
                    stroke={lineColor}
                    strokeOpacity={dimmed ? 0.05 : 0.11}
                    strokeWidth={22}
                    transform="translate(0 11)"
                    filter={`url(#${soft})`}
                  />
                ))}
              </g>
            )}
            {runs.map((run, i) => (
              <path
                key={`l${i}`}
                d={run.line}
                fill="none"
                stroke={lineColor}
                strokeOpacity={dimmed ? 0.32 : 1}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {dimmed && (
              <g clipPath={`url(#${upTo})`}>
                {runs.map((run, i) => (
                  <path key={`u${i}`} d={run.line} fill="none" stroke={lineColor} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                ))}
              </g>
            )}
          </g>

          {hiIndex >= 0 && (
            <ExtremeLabel x={x(hiIndex)} y={y(data[hiIndex].value!)} above text={`High ${format(data[hiIndex].value!)}`} left={padL} right={right} top={plotTop} bottom={plotBottom} faded={dimmed} />
          )}
          {loIndex >= 0 && (
            <ExtremeLabel x={x(loIndex)} y={y(data[loIndex].value!)} text={`Low ${format(data[loIndex].value!)}`} left={padL} right={right} top={plotTop} bottom={plotBottom} faded={dimmed} />
          )}

          {lastIndex >= 0 && !dimmed && (
            <g>
              <circle cx={x(lastIndex)} cy={y(lastValue!)} r={10} fill={lineColor} fillOpacity={0.16} />
              <circle key={`ping-${revealKey ?? ""}`} cx={x(lastIndex)} cy={y(lastValue!)} r={6} fill="none" stroke={lineColor} strokeWidth={1.5} className="chart-ping" />
              <circle cx={x(lastIndex)} cy={y(lastValue!)} r={4} fill={lineColor} stroke="var(--card)" strokeWidth={2} />
            </g>
          )}

          {current && (
            <>
              <line x1={x(active!)} x2={x(active!)} y1={plotTop - 4} y2={plotBottom} stroke="var(--muted-foreground)" strokeOpacity={0.6} strokeWidth={1} strokeDasharray="1 3" strokeLinecap="round" />
              {current.value != null && (
                <>
                  <circle cx={x(active!)} cy={y(current.value)} r={10} fill={lineColor} fillOpacity={0.16} />
                  <circle cx={x(active!)} cy={y(current.value)} r={4} fill={lineColor} stroke="var(--card)" strokeWidth={2} />
                </>
              )}
            </>
          )}

          {eventPin && (
            <line
              x1={eventPin.px}
              x2={eventPin.px}
              y1={data[eventPin.index].value != null ? y(data[eventPin.index].value!) : plotTop}
              y2={plotBottom + rail / 2 + 2}
              stroke={eventTone(events![eventPin.events[0]].tone)}
              strokeWidth={1}
              strokeDasharray="1 3"
              strokeLinecap="round"
            />
          )}
          {eventPin && data[eventPin.index].value != null && (
            <circle cx={eventPin.px} cy={y(data[eventPin.index].value!)} r={4} fill={lineColor} stroke="var(--card)" strokeWidth={2} />
          )}

          {rail > 0 && (
            <g aria-hidden="true">
              <line x1={padL} x2={right} y1={plotBottom + rail / 2 + 2} y2={plotBottom + rail / 2 + 2} stroke="var(--row-line)" strokeWidth={1} />
              {pins.map((pin) => {
                const first = events![pin.events[0]]
                const tone = pin.events.some((e) => events![e].tone === "hold") ? "hold" : pin.events.some((e) => events![e].tone === "warn") ? "warn" : first.tone
                const on = eventPin === pin
                const cy = plotBottom + rail / 2 + 2
                return (
                  <g key={pin.index}>
                    {on && <circle cx={pin.px} cy={cy} r={11} fill={eventTone(tone)} fillOpacity={0.2} />}
                    {pin.events.length > 1 ? (
                      // Several events in one place: their count, ringed in the colour of the most serious
                      <>
                        <circle cx={pin.px} cy={cy} r={8.5} fill="var(--card)" stroke={eventTone(tone)} strokeWidth={1.5} />
                        <text x={pin.px} y={cy} dy="0.34em" textAnchor="middle" className="fill-foreground text-micro font-semibold tabular-nums">
                          {pin.events.length}
                        </text>
                      </>
                    ) : (
                      <PinMark cx={pin.px} cy={cy} tone={tone} />
                    )}
                  </g>
                )
              })}
            </g>
          )}

          {tag && tagValue != null && tagY != null && (
            <g aria-hidden="true">
              <rect x={right + 3} y={tagY - 9} width={axisW - 4} height={18} rx={9} fill={current ? "var(--foreground)" : lineColor} />
              <text x={right + 3 + (axisW - 4) / 2} y={tagY} dy="0.34em" textAnchor="middle" className="fill-background text-micro font-semibold tabular-nums">
                {tagText(tagValue)}
              </text>
            </g>
          )}
        </svg>
      )}
      {current && !onActive && (
        <Tooltip x={x(active!)} y={current.value != null ? y(current.value) : plotH / 2} width={width}>
          <div className="text-small font-semibold tabular-nums">{current.value == null ? "No reading" : format(current.value)}</div>
          <div className="text-micro opacity-70">{when(current.at)}</div>
        </Tooltip>
      )}
      {eventPin && (
        <Tooltip x={eventPin.px} y={data[eventPin.index].value != null ? y(data[eventPin.index].value!) : plotTop + 24} width={width} half={Math.min(128, width / 2)}>
          <div className="max-w-[240px] whitespace-normal text-small font-semibold">{events![shownEvent!].title}</div>
          {events![shownEvent!].detail && <div className="text-micro tabular-nums">{events![shownEvent!].detail}</div>}
          <div className="text-micro opacity-70">
            {when(events![shownEvent!].at)}
            {eventPin.events.length > 1 ? ` · ${eventPin.events.length - 1} more here` : ""}
          </div>
        </Tooltip>
      )}
    </div>
  )
}

// The range's high or low, named beside its reading, kept inside the plot: over a high and under a low where there is
// room, else beside it, on the side with more room
function ExtremeLabel({
  x,
  y,
  text,
  above = false,
  left,
  right,
  top,
  bottom,
  faded,
}: {
  x: number
  y: number
  text: string
  above?: boolean
  left: number
  right: number
  top: number
  bottom: number
  faded: boolean
}) {
  const room = above ? y - top >= 14 : bottom - y >= 18
  let tx = x
  let ty = above ? y - 9 : y + 16
  let anchor: "start" | "middle" | "end" = x - left < 48 ? "start" : right - x < 48 ? "end" : "middle"
  if (!room) {
    const leftSide = x - left > right - x
    tx = leftSide ? x - 8 : x + 8
    ty = y + 4
    anchor = leftSide ? "end" : "start"
  }
  return (
    <g aria-hidden="true" opacity={faded ? 0.35 : 1}>
      <circle cx={x} cy={y} r={2.5} fill="var(--card)" stroke="var(--chart-1)" strokeWidth={1.5} />
      <text x={tx} y={ty} textAnchor={anchor} className="fill-muted-foreground text-micro tabular-nums">
        {text}
      </text>
    </g>
  )
}

// A pin's mark: a dot for a fact, a triangle pointing down for something that went the wrong way, a square for a sign
// that paused deposits. Shape and colour both, so a pin reads without its colour.
function PinMark({ cx, cy, tone, size = 4.5 }: { cx: number; cy: number; tone: ChartEvent["tone"]; size?: number }) {
  const fill = eventTone(tone)
  if (tone === "warn") {
    const h = size * 1.9
    return (
      <path
        d={`M${cx - h / 1.6},${cy - h / 2.4}L${cx + h / 1.6},${cy - h / 2.4}L${cx},${cy + h / 1.9}Z`}
        fill={fill}
        stroke="var(--card)"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    )
  }
  if (tone === "hold") return <rect x={cx - size} y={cy - size} width={size * 2} height={size * 2} rx={1.5} fill={fill} stroke="var(--card)" strokeWidth={1.5} />
  return <circle cx={cx} cy={cy} r={size} fill={fill} stroke="var(--card)" strokeWidth={2} />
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
