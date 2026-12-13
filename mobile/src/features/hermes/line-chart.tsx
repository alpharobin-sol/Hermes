import { useMemo, useState } from 'react'
import { View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native'
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg'

import { fonts, type, useTheme } from './theme'
import { Num, Txt } from './ui'

const HEIGHT = 180
const PAD_TOP = 12
const PAD_BOTTOM = 20
const PAD_RIGHT = 56 // room for the axis labels

export interface ChartPoint {
  at: string
  value: number | null
}

// One line over time, the way the website draws a route's APY: a line only (its axis starts near the lowest reading,
// and an area under a cut axis would overstate the moves), gaps where there's no reading, drag to read a point.
// guides: values always drawn as dashed lines and kept in range (the gap chart's 0% and −1%).
export function LineChart({
  points,
  format,
  label,
  guides = [],
  floor,
  reference,
  axisFormat,
  when,
}: {
  points: ChartPoint[]
  format: (value: number) => string
  label: string
  guides?: { value: number; tone: 'plain' | 'warn'; text: string }[]
  floor?: { lo: number; hi: number } // the least range shown, so a flat line reads flat
  reference?: { value: number; label: string } // a dashed line named inside the plot: "Held as SOL, 10"
  axisFormat?: (value: number) => string // the axis labels, when they read shorter than the value
  when?: (at: string) => string // the date over the chart, as the data's bins call for
}) {
  const { c } = useTheme()
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState<number | null>(null)

  const usable = useMemo(() => points.filter((p) => p.value !== null), [points])
  const geometry = useMemo(() => {
    if (width === 0 || usable.length < 2) return null
    const times = points.map((p) => Date.parse(p.at))
    const t0 = Math.min(...times)
    const t1 = Math.max(...times)
    const values = usable.map((p) => p.value as number)
    const kept = [...guides.map((g) => g.value), ...(reference ? [reference.value] : [])]
    let lo = Math.min(...values, ...kept, floor?.lo ?? Infinity)
    let hi = Math.max(...values, ...kept, floor?.hi ?? -Infinity)
    if (hi - lo < 1e-9) {
      const pad = Math.abs(hi) * 0.05 || 0.01
      lo -= pad
      hi += pad
    } else {
      const pad = (hi - lo) * 0.08
      // A series that never goes below zero (an APY, deposits, a count) keeps its axis at zero or above, as the site's
      const floorAtZero = lo >= 0
      lo -= pad
      hi += pad
      if (floorAtZero) lo = Math.max(0, lo)
    }
    const plotW = width - PAD_RIGHT
    const plotH = HEIGHT - PAD_TOP - PAD_BOTTOM
    const x = (t: number) => (t1 === t0 ? 0 : ((t - t0) / (t1 - t0)) * plotW)
    const y = (v: number) => PAD_TOP + ((hi - v) / (hi - lo)) * plotH
    let d = ''
    let open = false
    points.forEach((p, i) => {
      if (p.value === null) {
        open = false
        return
      }
      d += `${open ? 'L' : 'M'}${x(times[i]).toFixed(1)},${y(p.value).toFixed(1)}`
      open = true
    })
    return { d, x, y, times, plotW, lo, hi }
  }, [points, usable, width, guides, floor, reference])

  function onLayout(event: LayoutChangeEvent) {
    setWidth(Math.round(event.nativeEvent.layout.width))
  }

  function scrub(event: GestureResponderEvent) {
    if (!geometry) return
    const tx = event.nativeEvent.locationX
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
    setActive(best)
  }

  const shown = active !== null ? points[active] : usable[usable.length - 1]
  const last = usable.length ? (usable[usable.length - 1].value as number) : null
  // Axis labels: the top and bottom of the range, unless a guide sits there
  const axis = geometry
    ? [
        ...guides.map((g) => ({ value: g.value, text: g.text })),
        ...(guides.length
          ? []
          : [
              { value: geometry.hi, text: (axisFormat ?? format)(geometry.hi) },
              { value: geometry.lo, text: (axisFormat ?? format)(geometry.lo) },
            ]),
      ]
    : []

  return (
    <View style={{ gap: 8 }}>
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
      <View
        onLayout={onLayout}
        style={{ height: HEIGHT }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={scrub}
        onResponderMove={scrub}
        onResponderRelease={() => setActive(null)}
        onResponderTerminate={() => setActive(null)}
        accessible
        accessibilityLabel={`${label}. Latest ${shown?.value != null ? format(shown.value) : 'unknown'}.`}
      >
        {geometry ? (
          <Svg width={width} height={HEIGHT}>
            {(guides.length
              ? guides
              : [
                  { value: geometry.hi, tone: 'plain' as const },
                  { value: geometry.lo, tone: 'plain' as const },
                ]
            ).map((g, i) => (
              <Line
                key={i}
                x1={0}
                x2={geometry.plotW}
                y1={geometry.y(g.value)}
                y2={geometry.y(g.value)}
                stroke={g.tone === 'warn' ? c.destructiveLine : c.hairline}
                strokeDasharray="4 4"
                strokeWidth={1}
              />
            ))}
            {axis.map((a, i) => (
              <SvgText
                key={i}
                x={geometry.plotW + 8}
                y={geometry.y(a.value) + 4}
                fill={c.muted}
                fontSize={11}
                fontFamily={fonts.regular}
              >
                {a.text}
              </SvgText>
            ))}
            {reference ? (
              <>
                <Line
                  x1={0}
                  x2={geometry.plotW}
                  y1={geometry.y(reference.value)}
                  y2={geometry.y(reference.value)}
                  stroke={c.muted}
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
                {/* Named at its end, on the side away from where the line finishes, as on the website */}
                <SvgText
                  x={geometry.plotW - 4}
                  y={
                    geometry.y(reference.value) +
                    ((last === null || last >= reference.value) &&
                    geometry.y(reference.value) + 16 < HEIGHT - PAD_BOTTOM
                      ? 14
                      : -7)
                  }
                  textAnchor="end"
                  fill={c.muted}
                  fontSize={11}
                  fontFamily={fonts.regular}
                >
                  {reference.label}
                </SvgText>
              </>
            ) : null}
            <Path
              d={geometry.d}
              stroke={c.foreground}
              strokeWidth={2}
              fill="none"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {active !== null && points[active]?.value !== null ? (
              <>
                <Line
                  x1={geometry.x(geometry.times[active])}
                  x2={geometry.x(geometry.times[active])}
                  y1={PAD_TOP}
                  y2={HEIGHT - PAD_BOTTOM}
                  stroke={c.gilt}
                  strokeWidth={1}
                />
                <Circle
                  cx={geometry.x(geometry.times[active])}
                  cy={geometry.y(points[active].value as number)}
                  r={5}
                  fill={c.foreground}
                  stroke={c.card}
                  strokeWidth={2}
                />
              </>
            ) : null}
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
