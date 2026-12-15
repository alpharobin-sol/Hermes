import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native'
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Pattern,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg'

import { fonts, type, useTheme, type Palette } from './theme'
import { Num, Txt } from './ui'

// A line over time, drawn as the website draws it (frontend/components/charts/chart-kit.tsx), after the owner's
// reference (15 Dec 2026): one teal line, a fade under it, a dashed crosshair and a ringed dot.
// - Smooth but never past a reading (monotone curves), or in steps for a score, with a hatched band where Hermes has
//   no reading.
// - A fade under the line from its colour to nothing at the foot, never a solid area: over a cut axis (an APY between
//   4.6% and 5.4%) a solid area reads as an amount from the baseline and makes a small move look large.
// - A hairline over the plot and one under it. axis: the values on the right with dotted lines and a tag with the
//   latest value; a chart with guides always has it.
// - Drag along it to read each value: a dashed crosshair and a ringed dot, and onActive hands the point to a headline
//   over the chart (then the chart draws none of its own).
// - events: pins on a rail under the line, each at its time (a dot, a triangle for a move the wrong way, a square for a
//   sign that paused deposits). Pins closer than 12px merge into a count. A tap on the rail picks the nearest.
// guides: values always drawn as dashed lines and kept in range (the gap chart's 0% and −1%).

export interface ChartPoint {
  at: string
  value: number | null
}

export interface ChartEvent {
  at: string
  title: string
  detail?: string
  tone: 'hold' | 'warn' | 'info'
}

export const eventColor = (c: Palette, tone: ChartEvent['tone']) =>
  tone === 'hold' ? c.destructive : tone === 'warn' ? c.warning : c.muted

const PAD_TOP_PLAIN = 12
const PAD_TOP_EXTREMES = 22
const RAIL = 24
const X_LABELS = 20
const INSET = 12 // the latest point sits in from the axis, so its dot and the tag don't meet
const AXIS_FONT = 11

// d3's monotone cubic: smooth, and never above or below the readings it joins
function monotone(points: [number, number][]): string {
  const n = points.length
  const f = (v: number) => v.toFixed(1)
  if (n === 0) return ''
  if (n < 3) return points.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)},${f(y)}`).join('')
  const h: number[] = []
  const s: number[] = []
  for (let i = 0; i < n - 1; i++) {
    h.push(points[i + 1][0] - points[i][0])
    s.push(h[i] ? (points[i + 1][1] - points[i][1]) / h[i] : 0)
  }
  const t: number[] = new Array(n).fill(0)
  for (let i = 1; i < n - 1; i++) {
    const p = (s[i - 1] * h[i] + s[i] * h[i - 1]) / (h[i - 1] + h[i] || 1)
    t[i] =
      (Math.sign(s[i - 1]) + Math.sign(s[i])) * Math.min(Math.abs(s[i - 1]), Math.abs(s[i]), 0.5 * Math.abs(p)) || 0
  }
  t[0] = h[0] ? (3 * s[0] - t[1]) / 2 : t[1]
  t[n - 1] = h[n - 2] ? (3 * s[n - 2] - t[n - 2]) / 2 : t[n - 2]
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

const stepPath = (points: [number, number][]) =>
  points
    .map(([x, y], i) => (i === 0 ? `M${x.toFixed(1)},${y.toFixed(1)}` : `H${x.toFixed(1)}V${y.toFixed(1)}`))
    .join('')

// Four round steps around the readings, from just under the lowest to just over the highest. The axis stays at zero
// or above for a series that never goes below it.
function niceRange(lo: number, hi: number): { lo: number; hi: number; step: number } {
  const flat = Math.abs(hi) * 0.02 || 1e-4
  if (hi - lo < flat) {
    lo -= flat
    hi += flat
  }
  const power = 10 ** Math.floor(Math.log10((hi - lo) / 4))
  for (const multiple of [1, 2, 2.5, 5, 10, 20]) {
    const step = multiple * power
    const min = lo >= 0 ? Math.max(0, Math.floor(lo / step) * step) : Math.floor(lo / step) * step
    if (min + 4 * step >= hi) return { lo: min, hi: min + 4 * step, step }
  }
  return { lo, hi, step: (hi - lo) / 4 }
}

const shortDay = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

export function LineChart({
  points,
  format,
  label,
  guides = [],
  floor,
  reference,
  axisFormat,
  tagFormat,
  when,
  height = 180,
  curve = 'smooth',
  extremes = false,
  axis = false,
  tag = true,
  area = true,
  ground,
  events,
  activeEvent = null,
  onEventChange,
  onActive,
}: {
  points: ChartPoint[]
  format: (value: number) => string
  label: string
  guides?: { value: number; tone: 'plain' | 'warn'; text: string }[]
  floor?: { lo: number; hi: number } // the least range shown, so a flat line reads flat
  reference?: { value: number; label: string } // a dashed line named inside the plot: "Held as SOL, 10"
  axisFormat?: (value: number) => string // the axis labels, when they read shorter than the value
  tagFormat?: (value: number) => string // the tag on the axis, when it reads shorter than the value
  when?: (at: string) => string // the date over the chart, as the data's bins call for
  height?: number // the plot's own height, the rail and dates below it
  curve?: 'smooth' | 'step'
  extremes?: boolean // name the highest and lowest readings
  axis?: boolean // the values on the right; a chart with guides always shows them
  tag?: boolean // with the axis, the latest value in a pill on it
  area?: boolean // the fade under the line
  ground?: string // what the chart sits on, for the ring around the dots: the card unless given
  events?: ChartEvent[]
  activeEvent?: number | null
  onEventChange?: (index: number | null) => void
  onActive?: (index: number | null) => void // a headline over the chart follows the finger; the chart draws none
}) {
  const { c } = useTheme()
  const [width, setWidth] = useState(0)
  const [touched, setActive] = useState<number | null>(null)
  // A reading index from before the data changed (a new range) is no reading
  const active = touched !== null && touched < points.length && points[touched]?.value != null ? touched : null
  // Ids per chart: several charts share a screen, and on the web one document
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const ids = { fade: `fade${uid}`, gap: `gap${uid}` }
  const showAxis = axis || guides.length > 0
  const withTag = showAxis && tag
  const bg = ground ?? c.card

  // Tell the headline after the render, never inside one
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

  const usable = useMemo(() => points.filter((p) => p.value !== null), [points])
  const rail = events?.length ? RAIL : 0
  const padTop = extremes ? PAD_TOP_EXTREMES : PAD_TOP_PLAIN
  const plotBottom = padTop + height
  const total = plotBottom + rail + X_LABELS

  const geometry = useMemo(() => {
    if (width === 0 || usable.length < 2) return null
    const times = points.map((p) => Date.parse(p.at))
    const t0 = Math.min(...times)
    const t1 = Math.max(...times)
    const values = usable.map((p) => p.value as number)
    const kept = [...guides.map((g) => g.value), ...(reference ? [reference.value] : [])]
    let lo = Math.min(...values, ...kept, floor?.lo ?? Infinity)
    let hi = Math.max(...values, ...kept, floor?.hi ?? -Infinity)
    let ticks: number[]
    if (guides.length) {
      // A chart with guides keeps its own range, padded, and labels only its guides
      const pad = hi - lo < 1e-9 ? Math.abs(hi) * 0.05 || 0.01 : (hi - lo) * 0.08
      const floorAtZero = lo >= 0
      lo -= pad
      hi += pad
      if (floorAtZero) lo = Math.max(0, lo)
      ticks = guides.map((g) => g.value)
    } else {
      const nice = niceRange(lo, hi)
      lo = nice.lo
      hi = nice.hi
      ticks = [0, 1, 2, 3, 4].map((i) => lo + i * nice.step)
    }
    const axisText = (v: number) => (axisFormat ?? format)(v)
    const tagText = (v: number) => (tagFormat ?? axisFormat ?? format)(v)
    const lastValue = values[values.length - 1]
    const longest = Math.max(
      ...(guides.length ? guides.map((g) => g.text.length) : ticks.map((t) => axisText(t).length)),
      withTag ? tagText(lastValue).length : 0,
    )
    // Without an axis, room each side for the ring around the first and last readings
    const padL = showAxis ? 0 : 8
    const axisW = showAxis ? Math.max(34, Math.ceil(longest * 6.6) + (withTag ? 18 : 10)) : 8
    const plotW = width - axisW
    const usableW = plotW - padL - (withTag ? INSET : 0)
    const x = (t: number) => padL + (t1 === t0 ? 0 : ((t - t0) / (t1 - t0)) * usableW)
    const y = (v: number) => padTop + ((hi - v) / (hi - lo || 1)) * height

    // Runs of readings, and the gaps between them
    const runs: [number, number][][] = []
    let run: [number, number][] = []
    const gaps: { from: number; to: number }[] = []
    let lastX: number | null = null
    points.forEach((p, i) => {
      if (p.value === null) {
        if (run.length) runs.push(run)
        run = []
        return
      }
      const px = x(times[i])
      if (!run.length && lastX !== null) gaps.push({ from: lastX, to: px })
      run.push([px, y(p.value)])
      lastX = px
    })
    if (run.length) runs.push(run)
    const draw = curve === 'step' ? stepPath : monotone
    const line = runs.map(draw).join('')
    // Each run closed down to the foot of the plot, for the fade
    const fill = runs
      .map((r) => `${draw(r)}L${r[r.length - 1][0].toFixed(1)},${plotBottom}L${r[0][0].toFixed(1)},${plotBottom}Z`)
      .join('')

    let hiIndex = -1
    let loIndex = -1
    points.forEach((p, i) => {
      if (p.value === null) return
      if (hiIndex < 0 || p.value > (points[hiIndex].value as number)) hiIndex = i
      if (loIndex < 0 || p.value < (points[loIndex].value as number)) loIndex = i
    })
    let lastIndex = -1
    for (let i = points.length - 1; i >= 0; i--)
      if (points[i].value !== null) {
        lastIndex = i
        break
      }
    return {
      times,
      t0,
      t1,
      x,
      y,
      plotW,
      usableW,
      axisW,
      lo,
      hi,
      ticks,
      line,
      fill,
      padL,
      gaps,
      hiIndex,
      loIndex,
      lastIndex,
      tagText,
      axisText,
    }
  }, [
    points,
    usable,
    width,
    guides,
    floor,
    reference,
    axisFormat,
    tagFormat,
    format,
    withTag,
    showAxis,
    curve,
    height,
    padTop,
    plotBottom,
  ])

  // Pins: each event at the reading nearest its time, merged when closer than 12px
  const pins = useMemo(() => {
    if (!geometry || !events?.length) return []
    const out: { px: number; events: number[] }[] = []
    events
      .map((event, i) => ({ i, t: Date.parse(event.at) }))
      .filter(({ t }) => t >= geometry.t0 - 86_400_000 && t <= geometry.t1 + 86_400_000)
      .sort((a, b) => a.t - b.t)
      .forEach(({ i, t }) => {
        const px = geometry.x(Math.max(geometry.t0, Math.min(geometry.t1, t)))
        const last = out[out.length - 1]
        if (last && px - last.px < 12) last.events.push(i)
        else out.push({ px, events: [i] })
      })
    return out
  }, [geometry, events])

  function onLayout(event: LayoutChangeEvent) {
    setWidth(Math.round(event.nativeEvent.layout.width))
  }

  function nearest(tx: number) {
    if (!geometry) return null
    let best: number | null = null
    let bestDistance = Infinity
    points.forEach((p, i) => {
      if (p.value === null) return
      const distance = Math.abs(geometry.x(geometry.times[i]) - tx)
      if (distance < bestDistance) {
        bestDistance = distance
        best = i
      }
    })
    return best
  }

  function touch(event: GestureResponderEvent, start: boolean) {
    if (!geometry) return
    const { locationX, locationY } = event.nativeEvent
    // A tap on the rail picks the nearest pin; a drag on the plot reads the line
    if (start && rail && locationY > plotBottom && locationY < plotBottom + rail + 6) {
      let best: (typeof pins)[number] | undefined
      for (const pin of pins) {
        if (
          Math.abs(pin.px - locationX) <= 20 &&
          (!best || Math.abs(pin.px - locationX) < Math.abs(best.px - locationX))
        )
          best = pin
      }
      const next = best ? best.events[best.events.length - 1] : null
      onEventChange?.(next === activeEvent ? null : next)
      return
    }
    if (start && activeEvent !== null) onEventChange?.(null)
    setActive(nearest(locationX))
  }

  const shown = active !== null ? points[active] : usable[usable.length - 1]
  const last = usable.length ? (usable[usable.length - 1].value as number) : null

  // The pin the list or a tap picked, and its point on the line
  const eventPin = activeEvent !== null ? pins.find((pin) => pin.events.includes(activeEvent)) : undefined
  const eventIndex = eventPin && geometry ? nearest(eventPin.px) : null

  const tagValue = geometry ? (active !== null ? points[active]?.value : points[geometry.lastIndex]?.value) : null
  const tagY = geometry && tagValue != null ? geometry.y(tagValue) : null

  return (
    <View style={{ gap: 8 }}>
      {onActive ? null : (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Num style={{ ...type.lead, fontFamily: fonts.semibold }}>
            {shown?.value !== null && shown?.value !== undefined ? format(shown.value) : '—'}
          </Num>
          <Txt muted style={type.micro}>
            {shown
              ? when
                ? when(shown.at)
                : new Date(shown.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric' })
              : ''}
            {active === null && shown ? ' · latest' : ''}
          </Txt>
        </View>
      )}
      <View
        onLayout={onLayout}
        style={{ height: total }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(event) => touch(event, true)}
        onResponderMove={(event) => touch(event, false)}
        onResponderRelease={() => setActive(null)}
        onResponderTerminate={() => setActive(null)}
        accessible
        accessibilityLabel={`${label}. Latest ${shown?.value != null ? format(shown.value) : 'unknown'}.${events?.length ? ` ${events.length} ${events.length === 1 ? 'event' : 'events'} pinned under the line.` : ''}`}
      >
        {geometry ? (
          <Svg width={width} height={total}>
            <Defs>
              {/* From the line's colour at its highest reading to nothing at the foot of the plot */}
              <LinearGradient id={ids.fade} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={c.chart} stopOpacity={0.28} />
                <Stop offset="0.65" stopColor={c.chart} stopOpacity={0.07} />
                <Stop offset="1" stopColor={c.chart} stopOpacity={0} />
              </LinearGradient>
              <Pattern id={ids.gap} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <Line x1={0} y1={0} x2={0} y2={6} stroke={c.muted} strokeOpacity={0.22} strokeWidth={1} />
              </Pattern>
            </Defs>

            {/* Gaps with no reading */}
            {geometry.gaps.map((gap, i) => (
              <Rect
                key={`gap-${i}`}
                x={gap.from}
                y={padTop}
                width={Math.max(0, gap.to - gap.from)}
                height={height}
                fill={`url(#${ids.gap})`}
                opacity={0.8}
              />
            ))}

            {/* Grid and axis, or a hairline over the plot and one under it */}
            {!showAxis ? (
              <G>
                <Line x1={0} x2={width} y1={0.5} y2={0.5} stroke={c.rowLine} strokeWidth={1} />
                <Line
                  x1={0}
                  x2={width}
                  y1={plotBottom + 0.5}
                  y2={plotBottom + 0.5}
                  stroke={c.rowLine}
                  strokeWidth={1}
                />
              </G>
            ) : null}
            {(!showAxis
              ? []
              : guides.length
                ? guides.map((g) => ({ value: g.value, warn: g.tone === 'warn', text: g.text }))
                : geometry.ticks.map((t) => ({ value: t, warn: false, text: geometry.axisText(t) }))
            ).map((tick, i) => {
              const ty = geometry.y(tick.value)
              const base = !guides.length && i === 0
              const hidden = withTag && tagY !== null && Math.abs(ty - tagY) < 14
              return (
                <G key={`tick-${i}`}>
                  <Line
                    x1={0}
                    x2={geometry.plotW}
                    y1={ty}
                    y2={ty}
                    stroke={tick.warn ? c.destructiveLine : base ? c.hairline : c.rowLine}
                    strokeWidth={1}
                    strokeDasharray={base ? undefined : guides.length ? '4 4' : '1 4'}
                    strokeLinecap="round"
                  />
                  {hidden ? null : (
                    <SvgText
                      x={geometry.plotW + 8}
                      y={ty + 4}
                      fill={c.muted}
                      fontSize={AXIS_FONT}
                      fontFamily={fonts.regular}
                    >
                      {tick.text}
                    </SvgText>
                  )}
                </G>
              )
            })}

            {reference ? (
              <>
                <Line
                  x1={geometry.padL}
                  x2={geometry.plotW}
                  y1={geometry.y(reference.value)}
                  y2={geometry.y(reference.value)}
                  stroke={c.muted}
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
                {/* Named at its end, on the side away from where the line finishes */}
                <SvgText
                  x={geometry.usableW - 4}
                  y={
                    geometry.y(reference.value) +
                    ((last === null || last >= reference.value) && geometry.y(reference.value) + 16 < plotBottom
                      ? 14
                      : -7)
                  }
                  textAnchor="end"
                  fill={c.muted}
                  fontSize={AXIS_FONT}
                  fontFamily={fonts.regular}
                >
                  {reference.label}
                </SvgText>
              </>
            ) : null}

            {/* The fade, then the line */}
            {area && !guides.length ? <Path d={geometry.fill} fill={`url(#${ids.fade})`} /> : null}
            <Path
              d={geometry.line}
              stroke={c.chart}
              strokeWidth={2}
              fill="none"
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* High and low, named beside their readings */}
            {extremes &&
            active === null &&
            geometry.hiIndex >= 0 &&
            geometry.loIndex >= 0 &&
            geometry.hiIndex !== geometry.loIndex
              ? (
                  [
                    { i: geometry.hiIndex, word: 'High', above: true },
                    { i: geometry.loIndex, word: 'Low', above: false },
                  ] as const
                ).map(({ i, word, above }) => {
                  const px = geometry.x(geometry.times[i])
                  const py = geometry.y(points[i].value as number)
                  // On the reference line, the line names it already ("Held as SOL, 10")
                  if (reference && Math.abs(py - geometry.y(reference.value)) < 16) return null
                  const text = `${word} ${format(points[i].value as number)}`
                  const w = text.length * 6.2
                  // Above the high and under the low; beside the reading when that runs off the plot
                  const room = above ? py - 8 >= 11 : py + 16 <= plotBottom - 2
                  const right = geometry.padL + geometry.usableW
                  const side = px > right / 2 ? 'end' : 'start'
                  const anchor = !room ? side : px - w / 2 < 0 ? 'start' : px + w / 2 > right ? 'end' : 'middle'
                  const ty = !room ? py + 4 : above ? py - 8 : py + 16
                  const tx = !room
                    ? side === 'end'
                      ? px - 8
                      : px + 8
                    : anchor === 'start'
                      ? Math.max(0, px - 4)
                      : anchor === 'end'
                        ? px + 4
                        : px
                  return (
                    <G key={word}>
                      <Circle cx={px} cy={py} r={2.5} fill={bg} stroke={c.chart} strokeWidth={1.5} />
                      <SvgText
                        x={tx}
                        y={ty}
                        textAnchor={anchor}
                        fill={c.muted}
                        fontSize={AXIS_FONT}
                        fontFamily={fonts.regular}
                      >
                        {text}
                      </SvgText>
                    </G>
                  )
                })
              : null}

            {/* An event picked in the list or on the rail: a dotted line from its pin up to the reading */}
            {eventPin && eventIndex !== null && points[eventIndex]?.value != null ? (
              <G>
                <Line
                  x1={eventPin.px}
                  x2={eventPin.px}
                  y1={geometry.y(points[eventIndex].value as number)}
                  y2={plotBottom + rail / 2}
                  stroke={eventColor(c, events![activeEvent!].tone)}
                  strokeWidth={1.25}
                  strokeDasharray="4 4"
                />
                <RingDot c={c} bg={bg} cx={eventPin.px} cy={geometry.y(points[eventIndex].value as number)} />
              </G>
            ) : null}

            {/* Reading under the finger */}
            {active !== null && points[active]?.value != null ? (
              <G>
                <Line
                  x1={geometry.x(geometry.times[active])}
                  x2={geometry.x(geometry.times[active])}
                  y1={showAxis ? padTop : 0.5}
                  y2={plotBottom}
                  stroke={c.chart}
                  strokeWidth={1.25}
                  strokeDasharray="4 4"
                />
                <RingDot
                  c={c}
                  bg={bg}
                  cx={geometry.x(geometry.times[active])}
                  cy={geometry.y(points[active].value as number)}
                />
              </G>
            ) : geometry.lastIndex >= 0 && !eventPin ? (
              <RingDot
                c={c}
                bg={bg}
                cx={geometry.x(geometry.times[geometry.lastIndex])}
                cy={geometry.y(points[geometry.lastIndex].value as number)}
              />
            ) : null}

            {/* The tag on the axis: the latest value, or the one under the finger */}
            {withTag && tagValue != null && tagY !== null
              ? (() => {
                  const text = geometry.tagText(tagValue)
                  const w = Math.ceil(text.length * 6.6) + 12
                  const scrubbing = active !== null
                  return (
                    <G>
                      <Rect
                        x={geometry.plotW + 4}
                        y={tagY - 10}
                        width={w}
                        height={20}
                        rx={10}
                        fill={scrubbing ? c.foreground : c.chart}
                      />
                      <SvgText
                        x={geometry.plotW + 4 + w / 2}
                        y={tagY + 4}
                        textAnchor="middle"
                        fill={scrubbing ? c.background : c.tealInk}
                        fontSize={AXIS_FONT}
                        fontFamily={fonts.semibold}
                      >
                        {text}
                      </SvgText>
                    </G>
                  )
                })()
              : null}

            {/* The event rail */}
            {rail ? (
              <G>
                {pins.map((pin, i) => {
                  const cy = plotBottom + rail / 2
                  const on = activeEvent !== null && pin.events.includes(activeEvent)
                  if (pin.events.length > 1) {
                    const tones = pin.events.map((e) => events![e].tone)
                    const tone = tones.includes('hold') ? 'hold' : tones.includes('warn') ? 'warn' : 'info'
                    return (
                      <G key={`pin-${i}`}>
                        {on ? <Circle cx={pin.px} cy={cy} r={12} fill={c.chart} fillOpacity={0.2} /> : null}
                        <Circle cx={pin.px} cy={cy} r={8} fill={bg} stroke={eventColor(c, tone)} strokeWidth={1.5} />
                        <SvgText
                          x={pin.px}
                          y={cy + 3.5}
                          textAnchor="middle"
                          fill={c.foreground}
                          fontSize={AXIS_FONT}
                          fontFamily={fonts.semibold}
                        >
                          {String(pin.events.length)}
                        </SvgText>
                      </G>
                    )
                  }
                  const tone = events![pin.events[0]].tone
                  const color = eventColor(c, tone)
                  return (
                    <G key={`pin-${i}`}>
                      {on ? <Circle cx={pin.px} cy={cy} r={11} fill={c.chart} fillOpacity={0.2} /> : null}
                      {tone === 'warn' ? (
                        <Path
                          d={`M${pin.px - 5},${cy - 4}L${pin.px + 5},${cy - 4}L${pin.px},${cy + 4.5}Z`}
                          fill={color}
                          strokeLinejoin="round"
                        />
                      ) : tone === 'hold' ? (
                        <Rect x={pin.px - 4.5} y={cy - 4.5} width={9} height={9} rx={1.5} fill={color} />
                      ) : (
                        <Circle cx={pin.px} cy={cy} r={4} fill={color} />
                      )}
                    </G>
                  )
                })}
              </G>
            ) : null}

            {/* Dates under the plot */}
            {(() => {
              const slots = Math.max(2, Math.min(4, Math.floor(geometry.usableW / 84)))
              return Array.from({ length: slots }, (_, i) => {
                const t = geometry.t0 + ((i + 0.5) / slots) * (geometry.t1 - geometry.t0)
                return (
                  <SvgText
                    key={`date-${i}`}
                    x={geometry.x(t)}
                    y={plotBottom + rail + 15}
                    textAnchor="middle"
                    fill={c.muted}
                    fontSize={AXIS_FONT}
                    fontFamily={fonts.regular}
                  >
                    {shortDay(t)}
                  </SvgText>
                )
              })
            })()}
          </Svg>
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Txt muted style={type.small}>
              {width === 0 ? '' : 'Not enough readings yet'}
            </Txt>
          </View>
        )}
      </View>
    </View>
  )
}

// The point being read, as the reference draws it: a dot in the line's colour in a ring of it, the ground between
function RingDot({ c, bg, cx, cy }: { c: Palette; bg: string; cx: number; cy: number }) {
  return (
    <G>
      <Circle cx={cx} cy={cy} r={7} fill={bg} stroke={c.chart} strokeWidth={1.5} />
      <Circle cx={cx} cy={cy} r={3.5} fill={c.chart} />
    </G>
  )
}
