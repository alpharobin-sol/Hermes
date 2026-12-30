import { useQuery } from '@tanstack/react-query'
import { useRef, useState, type ComponentRef } from 'react'
import { View } from 'react-native'

import { Hermes, type PegPool, type Route } from './api'
import { usePeg } from './data'
import { agoText, gapText, solText, stateLine, usdText } from './format'
import { LivePriceTile, useLivePeg } from './live-price'
import { MarketRecordCard, StableCard } from './market-cards'
import { PegChart } from './peg-chart'
import { useRecord, type FullRecord, type LivePeg } from './route-data'
import { Credits, FactTiles, longDay, signedPercent, type MarketFact } from './route-facts'
import { usdShort } from './routes'
import { WhoHolds } from './who-holds'
import { YearInRoute } from './year-in-route'
import { fonts, radius, type, useTheme } from './theme'
import {
  CoinGeckoCredit,
  Eyebrow,
  Field,
  LabelCaps,
  Loading,
  Num,
  Plaque,
  Row,
  SectionHead,
  Segmented,
  StatePill,
  Txt,
} from './ui'

// The route on the market, from CoinGecko's data beside Hermes's own reads, as the website's route page shows it
// (frontend/app/(site)/routes/[slug] OnTheMarket, coingecko-market.tsx, year-in-route.tsx, who-holds.tsx): for a staking
// token its market price against its value (live while on screen), its worst close in a year, what holding it earned,
// its holders, a year in the route and who holds it; for a USDC route, USDC against $1. The app's own cards (the price
// against its value over time with its pools, and the year on the market) sit under the site's facts.

const PEG_WATCH = -0.005
const PEG_BELOW = -0.01

function tone(gap: number | null): MarketFact['tone'] {
  if (gap === null) return undefined
  if (gap <= PEG_BELOW) return 'critical'
  if (gap <= PEG_WATCH) return 'warning'
  return undefined
}

// The site's facts after the market price: the worst close in a year, what holding it earned, and its holders
function recordFacts(data: FullRecord | undefined): MarketFact[] {
  const facts: MarketFact[] = []
  const year = data?.record
  if (year) {
    facts.push({
      label: 'Worst close in a year',
      value: signedPercent(year.worstDip),
      note: `Under its own earlier high${year.worstAt ? `, on ${longDay(year.worstAt)}` : ''}. ${
        year.daysUnder1pct === 0
          ? 'Never 1% or more under'
          : `${year.daysUnder1pct} ${year.daysUnder1pct === 1 ? 'day' : 'days'} 1% or more under`
      } since ${longDay(year.from)}`,
      tone: tone(year.worstDip),
    })
    if (year.earned) {
      facts.push({
        label: 'Earned on the market',
        value: `${(year.earned.yearly * 100).toFixed(2)}% a year`,
        note: `${signedPercent(year.earned.change)} in SOL over ${year.earned.days} days, from ${year.pool.name} on ${year.pool.dex}${
          year.pool.thin ? ', a pool with few trades' : ''
        }`,
      })
    }
  }
  const holders = data?.holders
  if (holders) {
    const trend = holders.trend
    const change = trend ? `${signedPercent(trend.change)} in ${trend.days} days. ` : ''
    facts.push({
      label: 'Holders',
      value: holders.count.toLocaleString('en-US'),
      note:
        holders.top10 !== null
          ? `${change}The largest 10 keep ${Math.round(holders.top10 * 100)}%, pools and exchanges among them`
          : `${change}Wallets holding it`,
    })
  }
  return facts
}

export function OnTheMarket({ route }: { route: Route }) {
  return route.category === 'liquid-staking' ? <StakingMarket route={route} /> : <StableMarket route={route} />
}

function StableMarket({ route }: { route: Route }) {
  return (
    <View style={{ gap: 16 }}>
      <SectionHead
        eyebrow="On the market"
        title={`${route.token} against $1`}
        line={`This route pays you back in ${route.token}, so Hermes watches what ${route.token} trades at.`}
      />
      <StableCard route={route} />
    </View>
  )
}

function StakingMarket({ route }: { route: Route }) {
  const section = useRef<ComponentRef<typeof View>>(null)
  const peg = usePeg()
  const record = useRecord(route.id)
  const symbol = route.receipt ?? route.token
  const base = peg.data?.tokens.find((token) => token.id === route.id) ?? null
  const live = useLivePeg(route.id, section, Boolean(base))
  const facts = recordFacts(record.data)
  const loading = peg.isLoading || record.isLoading
  if (!loading && !base && facts.length === 0) return null
  const year = record.data?.record ?? null
  const holders = record.data?.holders ?? null

  return (
    <View ref={section} collapsable={false} style={{ gap: 16 }}>
      <SectionHead
        eyebrow="On the market"
        title={`${symbol} against its value`}
        line={`What ${symbol} sells for against the SOL behind it in its pool, and how far under its value it has traded in a year.`}
      />
      <Txt muted style={type.small}>
        Its value only rises, so a close under an earlier high is a fall under its value: the worst close is a floor on
        how far it fell. Hermes reads the pool value on chain and the market price from CoinGecko, live while it is on
        your screen, and warns from 0.5% under.
      </Txt>
      <Plaque>
        {loading && !base && facts.length === 0 ? <Loading /> : null}
        <FactTiles
          facts={[...(base ? [<LivePriceTile key="live" base={base} live={live} symbol={symbol} />] : []), ...facts]}
        />
        <Credits
          coingecko={peg.data?.attribution ?? record.data?.attribution ?? null}
          geckoterminal={record.data && (year || holders) ? record.data.onchainAttribution : undefined}
        />
      </Plaque>
      <MarketPrice route={route} live={live} />
      {year ? (
        <Plaque>
          <YearInRoute record={year} symbol={symbol} />
          <Credits coingecko={record.data?.attribution ?? null} geckoterminal={record.data?.onchainAttribution} />
        </Plaque>
      ) : null}
      <MarketRecordCard route={route} />
      {holders?.top?.length ? (
        <Plaque>
          <WhoHolds holders={holders} symbol={symbol} />
          <Credits coingecko={record.data?.attribution ?? null} geckoterminal={record.data?.onchainAttribution} />
        </Plaque>
      ) : null}
    </View>
  )
}

const RANGES = [
  { value: '7', label: '7D' },
  { value: '30', label: '30D' },
  { value: '90', label: '90D' },
] as const

// A staking token's market price from CoinGecko against the SOL behind it in its pool, over time, with the pools it
// trades in. Its numbers follow the live price while the section is on screen.
function MarketPrice({ route, live }: { route: Route; live: LivePeg | null }) {
  const peg = usePeg()
  const [days, setDays] = useState<'7' | '30' | '90'>('30')
  const listed = peg.data?.tokens.some((t) => t.id === route.id)
  const detail = useQuery({
    queryKey: ['peg', route.id, days],
    queryFn: () => Hermes.pegDetail(route.id, Number(days) as 7 | 30 | 90),
    enabled: Boolean(listed),
    refetchInterval: 60_000,
  })
  const token = detail.data?.peg
  if (!listed || (!token && !detail.isLoading)) return null
  const now = token && live ? { ...token, ...live } : token

  return (
    <Plaque>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Eyebrow>Market against value</Eyebrow>
        {now ? <StatePill state={now.state} /> : null}
      </View>
      {!now ? <Loading /> : null}
      {now ? (
        <>
          <Num style={{ ...type.displaySm }}>{gapText(now.gap)}</Num>
          <Txt muted style={type.small}>
            {stateLine(now.state)}
          </Txt>
          <Field>
            <Row label="Market price" value={solText(now.market)} />
            <Row label="Pool value" value={solText(now.value)} />
            {now.marketUsd !== null ? <Row label="In dollars" value={usdText(now.marketUsd)} /> : null}
          </Field>
          <Segmented label="Range" options={[...RANGES]} value={days} onChange={setDays} />
          <PegChart points={now.history.points} bin={now.history.bin} />
          {now.history.note ? (
            <Txt muted style={type.micro}>
              {now.history.note}
            </Txt>
          ) : null}
          {now.pools && now.pools.length > 0 ? (
            <View style={{ gap: 8 }}>
              <LabelCaps>Where it trades</LabelCaps>
              {now.pools.slice(0, 4).map((pool) => (
                <PoolRow key={pool.address} pool={pool} />
              ))}
            </View>
          ) : null}
          <CoinGeckoCredit attribution={detail.data?.attribution} extra={`Price read ${agoText(now.marketAt)}`} />
        </>
      ) : null}
    </Plaque>
  )
}

function PoolRow({ pool }: { pool: PegPool }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: c.plate,
        borderRadius: radius.row,
        padding: 12,
      }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt style={{ ...type.small, fontFamily: fonts.semibold }} numberOfLines={1}>
          {pool.name}
        </Txt>
        <Txt muted style={type.micro} numberOfLines={1}>
          {pool.dex} · {usdShort(pool.liquidityUsd)} deep
          {pool.traded === null
            ? ''
            : pool.traded
              ? ` · ${usdShort(pool.volume24hUsd ?? 0)} today`
              : ' · no trades today'}
        </Txt>
      </View>
      <Num style={{ ...type.small }}>{gapText(pool.gap)}</Num>
    </View>
  )
}
