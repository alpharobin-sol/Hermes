import { View } from 'react-native'

import type { Route, StableList } from './api'
import { useStable } from './data'
import { agoText, gapText, pctText } from './format'
import { usdShort } from './routes'
import { LineChart } from './line-chart'
import { useRecord } from './route-data'
import { Credits } from './route-facts'
import { fonts, type, useTheme } from './theme'
import { Plaque, CoinGeckoCredit, Eyebrow, Loading, Num, Row, StatePill, Txt } from './ui'

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

// A staking token's year on the market: how far it ever closed under its own earlier high (a floor on how far it traded
// under its value, since its value in SOL only rises), the days 1% or more under, what holding it earned in SOL beside
// today's APY, and who holds it. From the daily trades of its deepest SOL pool, read by CoinGecko.
export function MarketRecordCard({ route }: { route: Route }) {
  const query = useRecord(route.id)
  const data = query.data
  const record = data?.record ?? null
  const symbol = route.receipt ?? route.name

  return (
    <Plaque>
      <Eyebrow>A year on the market</Eyebrow>
      {query.isLoading ? <Loading /> : null}
      {query.isError ? (
        <Txt muted style={type.small}>
          The market record didn’t load. Try again shortly.
        </Txt>
      ) : null}
      {data && !record ? (
        <Txt muted style={type.small}>
          {data.recordNote}
        </Txt>
      ) : null}
      {record ? (
        <>
          <Num style={{ ...type.heading, fontFamily: fonts.semibold }}>{gapText(record.worstDip)}</Num>
          <Txt muted style={type.small}>
            {`Since ${day(record.from)}, ${symbol}’s lowest close sat ${gapText(Math.abs(record.worstDip)).replace(/^[+−]/, '')} under its own earlier high${record.worstAt ? `, on ${day(record.worstAt)}` : ''}. ${
              record.daysUnder1pct === 0
                ? 'It never closed 1% or more under.'
                : `It closed 1% or more under on ${record.daysUnder1pct} ${record.daysUnder1pct === 1 ? 'day' : 'days'}.`
            }`}
          </Txt>
          <LineChart
            points={record.points.map((p) => ({ at: p.at, value: p.dip * 100 }))}
            format={(v) => gapText(v / 100)}
            label="Close against its earlier high, by day"
            guides={[
              { value: 0, tone: 'plain', text: '0%' },
              { value: -1, tone: 'warn', text: '−1%' },
            ]}
            floor={{ lo: -1.2, hi: 0.2 }}
          />
          <View style={{ gap: 8 }}>
            {record.earned ? (
              <Row
                label={`Earned in SOL, ${record.earned.days} days`}
                value={`${gapText(record.earned.change)} · ${pctText(record.earned.yearly)} a year`}
              />
            ) : null}
            <Row label="APY today" value={pctText(route.apy)} />
            <Row label="Read from" value={`${record.pool.name} on ${record.pool.dex}`} />
            <Row
              label="Pool depth"
              value={`${usdShort(record.pool.liquidityUsd)} deep${record.pool.volume24hUsd === null ? '' : ` · ${usdShort(record.pool.volume24hUsd)} today`}`}
            />
          </View>
          {record.pool.thin ? (
            <Txt muted style={type.micro}>
              Few trades go through this pool, so a day’s close can sit off the token’s value for a while.
            </Txt>
          ) : null}
        </>
      ) : null}
      {data?.holders ? (
        <View style={{ gap: 4 }}>
          <Row label="Wallets holding it" value={data.holders.count.toLocaleString('en-US')} />
          {data.holders.top10 !== null ? (
            <Row label="The largest 10 keep" value={pctText(data.holders.top10, 0)} />
          ) : null}
          <Txt muted style={type.micro}>
            The largest holders include pools, vaults and exchanges that hold for many people.
          </Txt>
        </View>
      ) : null}
      {data ? <Credits coingecko={data.attribution} geckoterminal={data.onchainAttribution} /> : null}
    </Plaque>
  )
}

export function stableFor(list: StableList | undefined, token: string) {
  return list?.stables.find((s) => s.symbol === token) ?? null
}

// A warning before a USDC deposit when USDC itself trades under $1: the deposit and its interest are paid in USDC
export function stableWarning(list: StableList | undefined, token: string): string | null {
  const stable = stableFor(list, token)
  if (!stable || (stable.state !== 'watch' && stable.state !== 'below') || stable.gap === null) return null
  return `${token} trades at $${stable.price?.toFixed(4)}, ${gapText(Math.abs(stable.gap)).replace(/^[+−]/, '')} under $1. Your deposit and its interest are paid in ${token}.`
}

// USDC against $1, now and its worst hour in 90 days, beside every USDC route
export function StableCard({ route }: { route: Route }) {
  const { c } = useTheme()
  const query = useStable()
  const stable = stableFor(query.data, route.token)
  if (!stable && !query.isLoading) return null

  return (
    <Plaque>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Eyebrow>{`${route.token} against $1`}</Eyebrow>
        {stable ? <StatePill state={stable.state} /> : null}
      </View>
      {!stable ? <Loading /> : null}
      {stable ? (
        <>
          <Num style={{ ...type.heading, fontFamily: fonts.semibold }}>
            {stable.price === null ? '—' : `$${stable.price.toFixed(4)}`}
          </Num>
          <Txt muted style={type.small}>
            {`This route pays in ${route.token}, so ${route.token} under $1 is a loss no APY makes up. Hermes watches it from 0.5% under.`}
          </Txt>
          <View style={{ gap: 8 }}>
            <Row label="Against $1 now" value={gapText(stable.gap)} />
            {stable.worst90d ? (
              <Row
                label="Worst hour in 90 days"
                value={`${gapText(stable.worst90d.gap)} · ${day(stable.worst90d.at)}`}
              />
            ) : null}
          </View>
          {stable.worst90d ? (
            <Txt muted style={type.micro}>
              {`The worst hour is from CoinGecko’s hourly prices over 90 days. Prices from Jupiter every minute. Hermes warns before a deposit when ${route.token} trades 0.5% or more under $1.`}
            </Txt>
          ) : null}
          {stableWarning(query.data, route.token) ? (
            <Txt style={{ ...type.small, color: c.warning }}>{stableWarning(query.data, route.token)}</Txt>
          ) : null}
          <CoinGeckoCredit attribution={query.data?.attribution} extra={`Price read ${agoText(stable.updatedAt)}`} />
        </>
      ) : null}
    </Plaque>
  )
}
