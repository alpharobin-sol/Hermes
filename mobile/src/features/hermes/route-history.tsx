import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'

import { Hermes, type Route, type RouteHistory } from './api'
import { eventColor, LineChart, type ChartEvent, type ChartPoint } from './line-chart'
import { apyWindowText, sourceName } from './route-facts'
import { useChanges, type RouteChanges } from './route-data'
import { TOP_RATED_MIN_SCORE } from './route-words'
import { usdShort } from './routes'
import { fonts, radius, type, useTheme } from './theme'
import { Button, LabelCaps, Loading, Num, Plaque, SectionHead, Segmented, Txt } from './ui'

// A route's APY, deposits or Safety Score over 7, 30 or 90 days from Hermes's own readings, as the website's picked
// route draws it (frontend/components/app/route-detail.tsx): the reading under the finger as the headline, with its
// move since the range began, and everything that happened to the route pinned under the line and listed below: the
// watch's signs, changes to its terms and its score crossing the Top rated line. So a reader can trace a move on the
// line back to what caused it.

type Range = 7 | 30 | 90
type Metric = 'apy' | 'deposits' | 'score'

const RANGES = [
  { value: '7', label: '7D' },
  { value: '30', label: '30D' },
  { value: '90', label: '90D' },
] as const
const BIN_MS: Record<Range, number> = { 7: 3_600_000, 30: 21_600_000, 90: 86_400_000 }
const BIN_WORDS: Record<Range, string> = { 7: 'each hour', 30: 'each 6 hours', 90: 'each day' }
const EVENTS_SHOWN = 5

// The points in order, with a gap where no reading came for more than a bin and a half
function series(history: RouteHistory, metric: Metric, inToken: boolean): ChartPoint[] {
  const bin = BIN_MS[history.days]
  const out: ChartPoint[] = []
  let last: number | null = null
  for (const point of history.points) {
    const at = Date.parse(point.at)
    if (last !== null && at - last > bin * 1.5) out.push({ at: new Date(last + bin).toISOString(), value: null })
    out.push({
      at: point.at,
      value:
        metric === 'apy'
          ? point.apy
          : metric === 'score'
            ? (point.score ?? null)
            : inToken
              ? point.deposits
              : point.tvlUsd,
    })
    last = at
  }
  return out
}

const shortDay = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

// Everything Hermes can say happened to the route in the range, the same list the website pins
function routeEvents(history: RouteHistory | undefined, changes: RouteChanges | undefined): ChartEvent[] {
  if (!history) return []
  const from = history.points.length ? Date.parse(history.points[0].at) : Date.now() - history.days * 86_400_000
  const out: ChartEvent[] = []
  for (const sign of history.watch ?? []) {
    out.push({
      at: sign.at,
      title: sign.title,
      detail: `${sign.hold ? 'Deposits paused' : 'Alert sent'} · ${sign.until ? `cleared ${shortDay(sign.until)}` : 'still open'}`,
      tone: sign.hold ? 'hold' : 'warn',
    })
  }
  for (const change of changes?.changes ?? []) {
    if (Date.parse(change.at) < from) continue
    out.push({ at: change.at, title: change.label, detail: `${change.before} → ${change.after}`, tone: 'info' })
  }
  // The score crossing the Top rated line, and moves of 10 points or more. A dip that recovers within a day is one event.
  let previous: number | null = null
  let dip: { at: string; from: number; low: number } | null = null
  for (const point of history.points) {
    const score = point.score
    if (score == null) continue
    if (previous != null && score !== previous) {
      if (previous >= TOP_RATED_MIN_SCORE && score < TOP_RATED_MIN_SCORE) {
        dip = { at: point.at, from: previous, low: score }
      } else if (dip && score < TOP_RATED_MIN_SCORE) {
        dip.low = Math.min(dip.low, score)
      } else if (previous < TOP_RATED_MIN_SCORE && score >= TOP_RATED_MIN_SCORE) {
        if (dip) {
          const hours = Math.max(1, Math.round((Date.parse(point.at) - Date.parse(dip.at)) / 3_600_000))
          out.push(
            hours < 24
              ? {
                  at: dip.at,
                  title: `Out of Top rated for ${hours === 1 ? 'an hour' : `${hours} hours`}`,
                  detail: `Safety ${dip.from} → ${dip.low} → ${score}`,
                  tone: 'warn',
                }
              : { at: dip.at, title: 'Left Top rated', detail: `Safety ${dip.from} → ${dip.low}`, tone: 'warn' },
          )
          if (hours >= 24)
            out.push({
              at: point.at,
              title: `Safety back to ${TOP_RATED_MIN_SCORE} or more`,
              detail: `Safety ${previous} → ${score}`,
              tone: 'info',
            })
          dip = null
        } else {
          out.push({
            at: point.at,
            title: `Safety back to ${TOP_RATED_MIN_SCORE} or more`,
            detail: `Safety ${previous} → ${score}`,
            tone: 'info',
          })
        }
      } else if (Math.abs(score - previous) >= 10) {
        out.push({
          at: point.at,
          title: `Safety Score ${score < previous ? 'fell' : 'rose'} ${Math.abs(score - previous)} points`,
          detail: `Safety ${previous} → ${score}`,
          tone: score < previous ? 'warn' : 'info',
        })
      }
    }
    previous = score
  }
  if (dip) out.push({ at: dip.at, title: 'Left Top rated', detail: `Safety ${dip.from} → ${dip.low}`, tone: 'warn' })
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

// The move from the range's first reading. A neutral arrow, never green or red: a falling APY is not a loss.
function changeText(metric: Metric, from: number, to: number, format: (v: number) => string): string {
  const diff = to - from
  if (Math.abs(diff) < 1e-12) return 'No change'
  const arrow = diff > 0 ? '▲' : '▼'
  if (metric === 'apy') return `${arrow} ${(Math.abs(diff) * 100).toFixed(2)} pts`
  if (metric === 'score') return `${arrow} ${Math.abs(diff)} ${Math.abs(diff) === 1 ? 'point' : 'points'}`
  const share = from ? ` (${((Math.abs(diff) / from) * 100).toFixed(1)}%)` : ''
  return `${arrow} ${format(Math.abs(diff))}${share}`
}

const tokenAmount = (value: number, token: string) => {
  const short =
    value >= 1e9
      ? `${(value / 1e9).toFixed(2)}B`
      : value >= 1e6
        ? `${(value / 1e6).toFixed(2)}M`
        : value >= 1e3
          ? `${(value / 1e3).toFixed(1)}K`
          : value.toFixed(0)
  return `${short} ${token}`.trim()
}

const dateTime = (at: string, days: Range) =>
  new Date(at).toLocaleString('en-GB', {
    ...(days === 7 ? { weekday: 'short' as const } : {}),
    day: 'numeric',
    month: 'short',
    ...(days === 90 ? {} : { hour: '2-digit' as const, minute: '2-digit' as const, hour12: false }),
  })

// The pin's shape beside its row, so the list and the pins read alike
function EventMark({ tone }: { tone: ChartEvent['tone'] }) {
  const { c } = useTheme()
  const color = eventColor(c, tone)
  return (
    <Svg width={12} height={12} viewBox="0 0 12 12">
      {tone === 'warn' ? (
        <Path d="M1.5,2.5L10.5,2.5L6,10Z" fill={color} strokeLinejoin="round" />
      ) : tone === 'hold' ? (
        <Rect x={1.5} y={1.5} width={9} height={9} rx={1.5} fill={color} />
      ) : (
        <Circle cx={6} cy={6} r={4} fill={color} />
      )}
    </Svg>
  )
}

export function HistorySection({ route }: { route: Route }) {
  const { c } = useTheme()
  const [range, setRange] = useState<Range>(30)
  const [metric, setMetric] = useState<Metric>('apy')
  const [active, setActive] = useState<number | null>(null)
  const [activeEvent, setActiveEvent] = useState<number | null>(null)
  const [allEvents, setAllEvents] = useState(false)
  const history = useQuery({
    queryKey: ['history', route.id, range],
    queryFn: () => Hermes.history(route.id, range),
    staleTime: 5 * 60_000,
  })
  const changes = useChanges(route.id)
  const data = history.data
  const inToken = !!data?.points.some((point) => point.deposits != null)
  const scored = !!data?.points.some((point) => point.score != null)
  const shownMetric: Metric = metric === 'score' && !scored ? 'apy' : metric
  const points = data ? series(data, shownMetric, inToken) : []
  const values = points.filter((point) => point.value !== null).length
  const enough = values >= 2
  const format = (value: number) =>
    shownMetric === 'apy'
      ? `${(value * 100).toFixed(2)}%`
      : shownMetric === 'score'
        ? `${Math.round(value)}`
        : inToken
          ? tokenAmount(value, route.token)
          : usdShort(value)
  // The axis in as few decimals as its steps need, as the site's: 5.2%, 40%
  const span = (() => {
    const shownValues = points.map((point) => point.value).filter((value): value is number => value !== null)
    return shownValues.length ? Math.max(...shownValues) - Math.min(...shownValues) : 0
  })()
  const axisFormat = (value: number) =>
    shownMetric === 'apy'
      ? `${(value * 100).toFixed(span * 25 < 0.1 ? 2 : span * 25 >= 5 ? 0 : 1)}%`
      : shownMetric === 'score'
        ? `${Math.round(value)}`
        : inToken
          ? tokenAmount(value, '')
          : usdShort(value)
  const since = data?.since ? new Date(data.since) : null
  const partial = since !== null && history.dataUpdatedAt - since.getTime() < range * 86_400_000
  const metricName = shownMetric === 'apy' ? 'APY' : shownMetric === 'score' ? 'Safety Score' : 'Deposits'
  const events = routeEvents(data, changes.data)

  // The headline: the latest reading, or the one under the finger, and its move since the range began
  let lastIndex = -1
  for (let i = points.length - 1; i >= 0; i--)
    if (points[i].value !== null) {
      lastIndex = i
      break
    }
  const firstIndex = points.findIndex((point) => point.value !== null)
  const shownIndex = active !== null && active < points.length ? active : lastIndex
  const shown = shownIndex >= 0 ? points[shownIndex] : null
  const first = firstIndex >= 0 ? points[firstIndex] : null
  const move =
    shown?.value != null && first?.value != null ? changeText(shownMetric, first.value, shown.value, format) : null
  const listed = [...events].reverse()
  const visible = allEvents ? listed : listed.slice(0, EVENTS_SHOWN)
  const termsSince = changes.data?.since ? shortDay(changes.data.since) : null
  const picked = activeEvent !== null ? events[activeEvent] : null

  return (
    <View style={{ gap: 16 }}>
      <SectionHead eyebrow="History" title="What happened, and when" />
      <Plaque>
        <View style={{ gap: 2 }} accessibilityLiveRegion="polite">
          <LabelCaps>{active !== null && shown ? dateTime(shown.at, range) : `${metricName} now`}</LabelCaps>
          <Num style={type.displaySm}>
            {history.isLoading || !shown ? '–' : shown.value == null ? 'No reading' : format(shown.value)}
          </Num>
          <Txt muted style={type.small}>
            {move && first ? (
              <>
                <Txt style={[type.small, { fontFamily: fonts.semibold }]}>{move}</Txt> since {shortDay(first.at)}
              </>
            ) : (
              ' '
            )}
          </Txt>
        </View>
        <Segmented
          label="Chart"
          size={32}
          options={[
            { value: 'apy' as Metric, label: 'APY' },
            { value: 'deposits' as Metric, label: 'Deposits' },
            ...(scored ? [{ value: 'score' as Metric, label: 'Safety' }] : []),
          ]}
          value={shownMetric}
          onChange={(next) => {
            setMetric(next)
            setActive(null)
          }}
        />
        {history.isError ? (
          <View
            style={{
              minHeight: 220,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              backgroundColor: c.plate,
              borderRadius: radius.field,
              padding: 16,
            }}
          >
            <Txt muted style={{ ...type.small, textAlign: 'center' }}>
              Rate history is unavailable right now.
            </Txt>
            <Button kind="soft" size={32} icon="refresh" onPress={() => void history.refetch()}>
              Try again
            </Button>
          </View>
        ) : history.isLoading ? (
          <Loading />
        ) : !enough ? (
          <View
            style={{
              minHeight: 220,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: c.plate,
              borderRadius: radius.field,
              padding: 16,
            }}
          >
            <Txt muted style={{ ...type.small, textAlign: 'center' }}>
              Not enough readings yet. Hermes reads every route every 10 minutes, so the line fills in.
            </Txt>
          </View>
        ) : (
          <LineChart
            points={points}
            format={format}
            axisFormat={axisFormat}
            tagFormat={format}
            height={200}
            curve={shownMetric === 'score' ? 'step' : 'smooth'}
            extremes
            events={events}
            activeEvent={activeEvent}
            onEventChange={setActiveEvent}
            onActive={setActive}
            label={`${route.name} ${metricName.toLowerCase()} over the last ${range} days`}
            when={(at) => dateTime(at, range)}
          />
        )}

        {picked ? (
          <View
            style={{
              flexDirection: 'row',
              gap: 12,
              alignItems: 'center',
              backgroundColor: c.plate,
              borderRadius: radius.row,
              padding: 12,
            }}
          >
            <EventMark tone={picked.tone} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt style={type.small}>{picked.title}</Txt>
              <Txt muted style={type.micro}>
                {picked.detail ? `${picked.detail} · ` : ''}
                {dateTime(picked.at, range)}
              </Txt>
            </View>
          </View>
        ) : null}

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <Segmented
            label="Range"
            size={32}
            fit
            options={[...RANGES]}
            value={String(range) as `${Range}`}
            onChange={(value) => {
              setRange(Number(value) as Range)
              setActive(null)
              setActiveEvent(null)
              setAllEvents(false)
            }}
          />
          {events.length > 0 ? (
            <Txt muted style={type.micro}>
              {events.length} {events.length === 1 ? 'event' : 'events'} pinned under the line
            </Txt>
          ) : null}
        </View>

        {!history.isLoading && !history.isError ? (
          <View style={{ gap: 4 }}>
            <LabelCaps>What happened</LabelCaps>
            {listed.length > 0 ? (
              visible.map((event) => {
                const index = events.indexOf(event)
                const on = activeEvent === index
                return (
                  <Pressable
                    key={`${event.at}-${event.title}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => setActiveEvent(on ? null : index)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingVertical: 8,
                      paddingHorizontal: 8,
                      borderRadius: radius.row,
                      backgroundColor: on || pressed ? c.plate : 'transparent',
                    })}
                  >
                    <EventMark tone={event.tone} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt style={type.small}>{event.title}</Txt>
                      <Txt muted style={type.micro}>
                        {event.detail ? `${event.detail} · ` : ''}
                        {shortDay(event.at)}
                      </Txt>
                    </View>
                  </Pressable>
                )
              })
            ) : (
              <Txt muted style={type.small}>
                Nothing to trace in these {range} days: no change to its terms, no sign from Hermes’s watch and no move
                across the Top rated line.
              </Txt>
            )}
            {listed.length > EVENTS_SHOWN ? (
              <View style={{ alignItems: 'flex-start', paddingTop: 4 }}>
                <Button kind="soft" size={32} onPress={() => setAllEvents((all) => !all)}>
                  {allEvents ? 'Show fewer' : `Show all ${listed.length}`}
                </Button>
              </View>
            ) : null}
          </View>
        ) : null}

        <Txt muted style={type.micro}>
          {shownMetric === 'apy'
            ? `Hermes’s own readings every 10 minutes, the middle reading of ${BIN_WORDS[range]}. Today’s APY${apyWindowText(route)} from ${sourceName(route)}.`
            : shownMetric === 'score'
              ? `The Safety Score with every reading Hermes takes, the lowest of ${BIN_WORDS[range]}.`
              : `What is deposited in ${route.name}${inToken ? ` in ${route.token}, so price moves don’t count` : ''}: Hermes’s own readings, the middle one of ${BIN_WORDS[range]}.`}
          {partial && since
            ? ` Hermes has read this route since ${since.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.`
            : ''}
          {` Events: the Safety Score with every reading${termsSince ? `, changes to its terms since ${termsSince}` : ''}${data?.watchSince ? `, the watch’s signs since ${shortDay(data.watchSince)}` : ''}.`}
        </Txt>
      </Plaque>
    </View>
  )
}
