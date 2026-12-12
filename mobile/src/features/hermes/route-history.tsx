import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { View } from 'react-native'

import { Hermes, type Route, type RouteHistory } from './api'
import { LineChart, type ChartPoint } from './line-chart'
import { apyWindowText, sourceName } from './route-facts'
import { usdShort } from './routes'
import { radius, type, useTheme } from './theme'
import { Button, Loading, Plaque, SectionHead, Segmented, Txt } from './ui'

// A route's APY or deposits over 7, 30 or 90 days from Hermes's own readings, as the website's picked route draws it
// (frontend/components/app/route-detail.tsx): a line only, a gap where Hermes has no reading, deposits in the route's
// own token when the API has them (so price moves don't count), and a line on what each point is.

type Range = 7 | 30 | 90
type Metric = 'apy' | 'deposits'

const RANGES = [
  { value: '7', label: '7D' },
  { value: '30', label: '30D' },
  { value: '90', label: '90D' },
] as const
const BIN_MS: Record<Range, number> = { 7: 3_600_000, 30: 21_600_000, 90: 86_400_000 }
const BIN_WORDS: Record<Range, string> = { 7: 'each hour', 30: 'each 6 hours', 90: 'each day' }

// The points in order, with a gap where no reading came for more than a bin and a half
function series(history: RouteHistory, metric: Metric, inToken: boolean): ChartPoint[] {
  const bin = BIN_MS[history.days]
  const out: ChartPoint[] = []
  let last: number | null = null
  for (const point of history.points) {
    const at = Date.parse(point.at)
    if (last !== null && at - last > bin * 1.5) out.push({ at: new Date(last + bin).toISOString(), value: null })
    out.push({ at: point.at, value: metric === 'apy' ? point.apy : inToken ? point.deposits : point.tvlUsd })
    last = at
  }
  return out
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

export function HistorySection({ route }: { route: Route }) {
  const { c } = useTheme()
  const [range, setRange] = useState<Range>(30)
  const [metric, setMetric] = useState<Metric>('apy')
  const history = useQuery({
    queryKey: ['history', route.id, range],
    queryFn: () => Hermes.history(route.id, range),
    staleTime: 5 * 60_000,
  })
  const data = history.data
  const inToken = !!data?.points.some((point) => point.deposits != null)
  const points = data ? series(data, metric, inToken) : []
  const values = points.filter((point) => point.value !== null).length
  const enough = values >= 2
  const format = (value: number) =>
    metric === 'apy' ? `${(value * 100).toFixed(2)}%` : inToken ? tokenAmount(value, route.token) : usdShort(value)
  const axisFormat = (value: number) =>
    metric === 'apy' ? `${(value * 100).toFixed(2)}%` : inToken ? tokenAmount(value, '') : usdShort(value)
  const since = data?.since ? new Date(data.since) : null
  const partial = since !== null && history.dataUpdatedAt - since.getTime() < range * 86_400_000
  const metricName = metric === 'apy' ? 'APY' : 'Deposits'

  return (
    <View style={{ gap: 16 }}>
      <SectionHead eyebrow="History" title="APY and deposits over time" />
      <Plaque>
        <View style={{ gap: 8 }}>
          <Segmented
            label="Chart"
            options={[
              { value: 'apy', label: 'APY' },
              { value: 'deposits', label: 'Deposits' },
            ]}
            value={metric}
            onChange={setMetric}
          />
          <Segmented
            label="Range"
            size={32}
            options={[...RANGES]}
            value={String(range) as `${Range}`}
            onChange={(value) => setRange(Number(value) as Range)}
          />
        </View>
        {history.isError ? (
          <View
            style={{
              minHeight: 180,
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
              minHeight: 180,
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
            label={`${route.name} ${metricName.toLowerCase()} over the last ${range} days`}
            when={(at) => dateTime(at, range)}
          />
        )}
        <Txt muted style={type.micro}>
          {metric === 'apy'
            ? `Hermes’s own readings every 10 minutes, the middle reading of ${BIN_WORDS[range]}. Today’s APY${apyWindowText(route)} from ${sourceName(route)}.`
            : `What is deposited in ${route.name}${inToken ? ` in ${route.token}, so price moves don’t count` : ''}: Hermes’s own readings, the middle one of ${BIN_WORDS[range]}.`}
          {partial && since
            ? ` Hermes has read this route since ${since.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.`
            : ''}
        </Txt>
      </Plaque>
    </View>
  )
}
