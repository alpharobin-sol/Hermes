import { useMemo, useState } from 'react'
import { View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native'
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg'

import type { PegPoint } from './api'
import { gapText } from './format'
import { Num, Txt } from './ui'
import { colors, fonts, type } from './theme'

const HEIGHT = 180
const PAD_TOP = 12
const PAD_BOTTOM = 20
const PAD_RIGHT = 52 // room for the axis labels

// The gap between market and value over time: one line, the zero line and the −1% line as guides.
// Gaps in the record stay gaps. Drag across it to read a point.
export function PegChart({ points, bin }: { points: PegPoint[]; bin: string }) {
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState<number | null>(null)

  const usable = useMemo(() => points.filter((p) => p.gap !== null), [points])
  const geometry = useMemo(() => {
    if (width === 0 || usable.length < 2) return null
    const times = points.map((p) => Date.parse(p.at))
    const t0 = Math.min(...times)
    const t1 = Math.max(...times)
    const gaps = usable.map((p) => (p.gap as number) * 100)
    // Always show zero and −1%, so a flat line near zero reads as flat, not as a swing
    const lo = Math.min(-1.2, ...gaps)
    const hi = Math.max(0.3, ...gaps)
    const plotW = width - PAD_RIGHT
    const plotH = HEIGHT - PAD_TOP - PAD_BOTTOM
    const x = (t: number) => (t1 === t0 ? 0 : ((t - t0) / (t1 - t0)) * plotW)
    const y = (pct: number) => PAD_TOP + ((hi - pct) / (hi - lo)) * plotH
    let d = ''
    let open = false
    points.forEach((p, i) => {
      if (p.gap === null) {
        open = false
        return
      }
      d += `${open ? 'L' : 'M'}${x(times[i]).toFixed(1)},${y(p.gap * 100).toFixed(1)}`
      open = true
    })
    return { d, x, y, times, plotW, lo, hi }
  }, [points, usable, width])

  function onLayout(event: LayoutChangeEvent) {
    setWidth(Math.round(event.nativeEvent.layout.width))
  }

  function scrub(event: GestureResponderEvent) {
    if (!geometry) return
    const tx = event.nativeEvent.locationX
    let best: number | null = null
    let bestDistance = Infinity
    points.forEach((p, i) => {
      if (p.gap === null) return
      const distance = Math.abs(geometry.x(geometry.times[i]) - tx)
      if (distance < bestDistance) {
        bestDistance = distance
        best = i
      }
    })
    setActive(best)
  }

  const shown = active !== null ? points[active] : usable[usable.length - 1]

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Num style={{ ...type.lead, fontFamily: fonts.semibold }}>{shown ? gapText(shown.gap) : '—'}</Num>
        <Txt muted style={type.micro}>
          {shown ? new Date(shown.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric' }) : ''}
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
        accessibilityLabel={`Gap over time, ${bin} bins. Latest ${shown ? gapText(shown.gap) : 'unknown'}.`}
      >
        {geometry ? (
          <Svg width={width} height={HEIGHT}>
            {[0, -1].map((pct) => (
              <Line
                key={pct}
                x1={0}
                x2={geometry.plotW}
                y1={geometry.y(pct)}
                y2={geometry.y(pct)}
                stroke={pct === 0 ? colors.hairline : colors.destructiveLine}
                strokeDasharray={pct === 0 ? undefined : '4 4'}
                strokeWidth={1}
              />
            ))}
            <SvgText
              x={geometry.plotW + 8}
              y={geometry.y(0) + 4}
              fill={colors.muted}
              fontSize={11}
              fontFamily={fonts.regular}
            >
              0%
            </SvgText>
            <SvgText
              x={geometry.plotW + 8}
              y={geometry.y(-1) + 4}
              fill={colors.muted}
              fontSize={11}
              fontFamily={fonts.regular}
            >
              −1%
            </SvgText>
            <Path
              d={geometry.d}
              stroke={colors.foreground}
              strokeWidth={2}
              fill="none"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {active !== null && points[active]?.gap !== null ? (
              <>
                <Line
                  x1={geometry.x(geometry.times[active])}
                  x2={geometry.x(geometry.times[active])}
                  y1={PAD_TOP}
                  y2={HEIGHT - PAD_BOTTOM}
                  stroke={colors.gilt}
                  strokeWidth={1}
                />
                <Circle
                  cx={geometry.x(geometry.times[active])}
                  cy={geometry.y((points[active].gap as number) * 100)}
                  r={5}
                  fill={colors.foreground}
                  stroke={colors.card}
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
