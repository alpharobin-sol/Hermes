import { useQuery } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Linking, Pressable, RefreshControl, StyleSheet, Switch, View } from 'react-native'

import { alertsOn, toggleWatched, turnAlertsOn, watched } from '@/features/hermes/alerts'
import { Hermes, HERMES_SITE, type PegPool, type Route } from '@/features/hermes/api'
import { usePeg, useRoutes, useStatus } from '@/features/hermes/data'
import { agoText, amountText, gapText, pctText, solText, stateLine, usdText } from '@/features/hermes/format'
import { LineChart } from '@/features/hermes/line-chart'
import { MarketRecordCard, StableCard } from '@/features/hermes/market-cards'
import { PegChart } from '@/features/hermes/peg-chart'
import {
  explainRoute,
  exitStat,
  hostOf,
  isTopRated,
  listedRoutes,
  liveWarning,
  ordinal,
  routeLabel,
  routePaused,
  typeLabel,
  usdShort,
  whatCanGoWrong,
  type DepositToken,
} from '@/features/hermes/routes'
import { colors, fonts, radius, type } from '@/features/hermes/theme'
import { MarketCheckCard } from '@/features/hermes/market-check'
import {
  Button,
  Card,
  CoinGeckoCredit,
  Eyebrow,
  Loading,
  Logo,
  Notice,
  Num,
  Row,
  Screen,
  Segmented,
  StatePill,
  Tag,
  Txt,
} from '@/features/hermes/ui'

const RANGES = [
  { value: '7', label: '7D' },
  { value: '30', label: '30D' },
  { value: '90', label: '90D' },
] as const

// One route, the way the website's picked route and route page show it: today's APY and its rank, the Safety Score part
// by part with sources, the market behind it, CoinGecko's market price for a staking token, and the deposit.
export default function RouteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const routes = useRoutes()
  const status = useStatus()
  const route = routes.data?.routes.find((r) => r.id === id)

  if (routes.isLoading) {
    return (
      <Screen>
        <Loading />
      </Screen>
    )
  }
  if (!route) {
    return (
      <Screen>
        <Card>
          <Txt>This route isn’t listed right now. Its rate source may be down, and it shows again once it answers.</Txt>
          <Button kind="soft" onPress={() => router.back()}>
            Back
          </Button>
        </Card>
      </Screen>
    )
  }

  const peers = listedRoutes(routes.data?.routes ?? [], route.token as DepositToken)
  const rank = [...peers].sort((a, b) => b.apy - a.apy).findIndex((r) => r.id === route.id) + 1
  const depositsOpen = (status.data?.deposits.open ?? true) && !routePaused(route) && route.deposit !== null

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={routes.isRefetching}
          onRefresh={() => void routes.refetch()}
          tintColor={colors.muted}
        />
      }
    >
      <Stack.Screen options={{ title: routeLabel(route) }} />

      <View style={styles.head}>
        <Logo routeId={route.id} size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt style={{ ...type.lead, fontFamily: fonts.semibold, flexShrink: 1 }} numberOfLines={1}>
              {route.name}
            </Txt>
            {isTopRated(route) ? <Tag tone="top">Top rated</Tag> : null}
          </View>
          <Txt muted style={type.small} numberOfLines={1}>
            {typeLabel(route)} · {route.receipt ? `you hold ${route.receipt}` : `held in ${route.name}`}
          </Txt>
        </View>
      </View>

      <Card>
        <Eyebrow>APY today</Eyebrow>
        <Num style={{ fontFamily: fonts.serif, fontSize: 44, lineHeight: 50 }}>{pctText(route.apy)}</Num>
        <Txt muted style={type.small}>
          {rank > 0 ? `${ordinal(rank)} of ${peers.length} ${route.token} routes. ` : ''}
          From {route.source === 'On-chain' ? 'the chain' : route.source}
          {route.apyWindow ? ` over ${route.apyWindow}` : ''}, read {agoText(route.updatedAt)}. Never a promise.
        </Txt>
        <View style={styles.stats}>
          <Stat label="Safety Score" value={route.safety ? String(route.safety.score) : '—'} />
          <Stat label="Deposits" value={usdShort(route.tvl)} />
          {exitStat(route) ? <Stat label={exitStat(route)!.label} value={exitStat(route)!.value} /> : null}
        </View>
        {liveWarning(route) ? <Notice>{liveWarning(route)}</Notice> : null}
        {routePaused(route) ? (
          <Notice tone="destructive">{`Deposits into ${route.name} are paused${route.statusReason ? `: ${route.statusReason}` : '.'} Withdrawals stay open.`}</Notice>
        ) : null}
        <Button
          disabled={!depositsOpen}
          onPress={() => router.push({ pathname: '/deposit/[id]', params: { id: route.id } })}
        >
          {depositsOpen ? `Deposit ${route.token}` : 'Deposits paused'}
        </Button>
        {route.depositCap !== null ? (
          <Txt muted style={{ ...type.micro, textAlign: 'center' }}>
            {`Beta: real funds, up to ${route.depositCap.toLocaleString('en-US')} ${route.token} per deposit`}
          </Txt>
        ) : null}
      </Card>

      {route.category === 'liquid-staking' ? <MarketPrice route={route} /> : null}

      {route.category === 'liquid-staking' ? <MarketRecordCard route={route} /> : <StableCard route={route} />}
      <MarketCheckCard route={route} />

      <ApyChart route={route} />

      <Score route={route} />

      <MarketToday route={route} />

      <Card>
        <Eyebrow>How it works</Eyebrow>
        <Explain route={route} />
      </Card>

      <Card>
        <Eyebrow>What can go wrong</Eyebrow>
        <Txt muted style={type.small}>
          {whatCanGoWrong(route)}
        </Txt>
      </Card>

      <AlertToggle route={route} />

      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(route.website)}>
        <Txt muted style={{ ...type.small, textAlign: 'center', textDecorationLine: 'underline' }}>
          {`${route.name} at ${hostOf(route.website)}`}
        </Txt>
      </Pressable>
    </Screen>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Num style={{ ...type.title, fontFamily: fonts.semibold }}>{value}</Num>
      <Txt muted style={type.micro} numberOfLines={1}>
        {label}
      </Txt>
    </View>
  )
}

function Explain({ route }: { route: Route }) {
  const words = explainRoute(route)
  return (
    <View style={{ gap: 8 }}>
      <Txt style={type.small}>{words.what}</Txt>
      <Txt muted style={type.small}>
        {`Yield from: ${words.yieldFrom}`}
      </Txt>
      <Txt muted style={type.small}>
        {`Getting out: ${words.out}`}
      </Txt>
    </View>
  )
}

// A staking token's market price from CoinGecko against the SOL behind it in its pool, read on chain by Hermes
function MarketPrice({ route }: { route: Route }) {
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

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Eyebrow>Market price against its value</Eyebrow>
        {token ? <StatePill state={token.state} /> : null}
      </View>
      {!token ? <Loading /> : null}
      {token ? (
        <>
          <Num style={{ ...type.heading, fontFamily: fonts.semibold }}>{gapText(token.gap)}</Num>
          <Txt muted style={type.small}>
            {stateLine(token.state)}
          </Txt>
          <View style={{ gap: 8 }}>
            <Row label="Market price" value={solText(token.market)} />
            <Row label="Pool value" value={solText(token.value)} />
            {token.marketUsd !== null ? <Row label="In dollars" value={usdText(token.marketUsd)} /> : null}
          </View>
          <Segmented label="Range" options={[...RANGES]} value={days} onChange={setDays} />
          <PegChart points={token.history.points} bin={token.history.bin} />
          {token.history.note ? (
            <Txt muted style={type.micro}>
              {token.history.note}
            </Txt>
          ) : null}
          {token.pools && token.pools.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Txt style={{ ...type.small, fontFamily: fonts.semibold }}>Where it trades</Txt>
              {token.pools.slice(0, 4).map((pool) => (
                <PoolRow key={pool.address} pool={pool} />
              ))}
            </View>
          ) : null}
          <CoinGeckoCredit attribution={detail.data?.attribution} extra={`price ${agoText(token.marketAt)}`} />
        </>
      ) : null}
    </Card>
  )
}

function PoolRow({ pool }: { pool: PegPool }) {
  return (
    <View style={styles.pool}>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt style={{ ...type.small, fontFamily: fonts.semibold }} numberOfLines={1}>
          {pool.name}
        </Txt>
        <Txt muted style={type.micro} numberOfLines={1}>
          {pool.dex} · {usdShort(pool.liquidityUsd)} deep ·{' '}
          {pool.traded ? `${usdShort(pool.volume24hUsd)} today` : 'no trades today'}
        </Txt>
      </View>
      <Num style={{ ...type.small, fontFamily: fonts.medium }}>{gapText(pool.gap)}</Num>
    </View>
  )
}

// APY or deposits over 7, 30 or 90 days, from Hermes's own readings
function ApyChart({ route }: { route: Route }) {
  const [days, setDays] = useState<'7' | '30' | '90'>('30')
  const [measure, setMeasure] = useState<'apy' | 'tvl'>('apy')
  const history = useQuery({
    queryKey: ['history', route.id, days],
    queryFn: () => Hermes.history(route.id, Number(days) as 7 | 30 | 90),
  })
  const points = (history.data?.points ?? []).map((p) => ({
    at: p.at,
    value: measure === 'apy' ? p.apy * 100 : p.tvlUsd,
  }))

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Eyebrow>{measure === 'apy' ? 'APY over time' : 'Deposits over time'}</Eyebrow>
      </View>
      <Segmented
        label="Measure"
        options={[
          { value: 'apy', label: 'APY' },
          { value: 'tvl', label: 'Deposits' },
        ]}
        value={measure}
        onChange={setMeasure}
      />
      <Segmented label="Range" options={[...RANGES]} value={days} onChange={setDays} />
      {history.isLoading ? <Loading /> : null}
      {history.isError ? (
        <Txt muted style={type.small}>
          Rate history is unavailable right now.
        </Txt>
      ) : null}
      {history.data ? (
        <LineChart
          points={points}
          format={(v) => (measure === 'apy' ? `${v.toFixed(2)}%` : usdShort(v))}
          label={measure === 'apy' ? 'APY over time' : 'Deposits over time'}
        />
      ) : null}
      <Txt muted style={type.micro}>
        {history.data?.since
          ? `Hermes's own readings, each point the median of ${history.data.bin}. Read since ${new Date(history.data.since).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.`
          : "Hermes's own readings, every 10 minutes."}
      </Txt>
    </Card>
  )
}

// Why the route scores what it does: four parts of 25 points, then deductions, each with what was measured and where
function Score({ route }: { route: Route }) {
  const safety = route.safety
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Eyebrow>{safety ? `Why ${route.name} scores ${safety.score}` : 'Safety Score'}</Eyebrow>
      </View>
      {!safety ? (
        <Txt muted style={type.small}>
          Not scored yet. Hermes scores a route once it has read every part: size, track record, 30-day outflows and
          exit.
        </Txt>
      ) : (
        <View style={{ gap: 12 }}>
          {safety.parts.map((part) => (
            <View key={part.key} style={{ gap: 4 }}>
              <View style={styles.partHead}>
                <Txt style={{ ...type.small, fontFamily: fonts.semibold }}>{part.label}</Txt>
                <Num style={{ ...type.small, fontFamily: fonts.semibold }}>
                  {part.points} / {part.max}
                </Num>
              </View>
              <View style={styles.meter}>
                <View style={[styles.meterFill, { width: `${(part.points / part.max) * 100}%` }]} />
              </View>
              <Txt muted style={type.micro}>
                {`${part.detail} Source: ${part.source}.`}
              </Txt>
            </View>
          ))}
          {(safety.deductions ?? [])
            .filter((d) => d.points < 0)
            .map((d) => (
              <View key={d.key} style={{ gap: 4 }}>
                <View style={styles.partHead}>
                  <Txt style={{ ...type.small, fontFamily: fonts.semibold }}>{d.label}</Txt>
                  <Num style={{ ...type.small, fontFamily: fonts.semibold, color: colors.destructive }}>
                    {`−${Math.abs(d.points)}`}
                  </Num>
                </View>
                <Txt muted style={type.micro}>
                  {`${d.detail} Source: ${d.source}.`}
                </Txt>
              </View>
            ))}
          <Txt muted style={type.micro}>
            Top rated from 80. The score reads live data. It doesn’t cover a contract bug or a sudden depeg.
          </Txt>
        </View>
      )}
    </Card>
  )
}

// The market behind the route: room under a deposit limit, borrowers' terms, the cut, and Hermes's backing check
function MarketToday({ route }: { route: Route }) {
  const market = route.market
  if (!market) return null
  const t = market.terms
  const rows: [string, string][] = []
  if (t.depositRoom !== null && t.depositLimit !== null) {
    rows.push([
      'Room under the deposit limit',
      `${amountText(t.depositRoom, 0)} of ${amountText(t.depositLimit, 0)} ${route.token}`,
    ])
  }
  if (t.borrowers) {
    rows.push([
      'Borrowers up to',
      `${pctText(t.borrowers.ltv, 0)} LTV, liquidated at ${pctText(t.borrowers.liquidation, 0)}`,
    ])
  }
  if (t.withdrawalCap) {
    rows.push([
      'Withdrawal cap',
      `${amountText(t.withdrawalCap.left, 0)} of ${amountText(t.withdrawalCap.capacity, 0)} left today`,
    ])
  }
  if (t.fee) rows.push(['The protocol takes', `${pctText(t.fee.share, 0)} of ${t.fee.of}`])
  const backing = market.backing
  return (
    <Card>
      <Eyebrow>The market today</Eyebrow>
      {rows.length ? (
        <View style={{ gap: 8 }}>
          {rows.map(([label, value]) => (
            <Row key={label} label={label} value={value} />
          ))}
        </View>
      ) : null}
      {backing ? (
        <View style={{ gap: 4 }}>
          <Row
            label="Backing check"
            value={
              backing.status === 'ok'
                ? 'Holds'
                : backing.status === 'waiting'
                  ? 'Waiting on an update'
                  : backing.status === 'short'
                    ? 'Short'
                    : 'Value fell'
            }
            valueStyle={
              backing.status === 'short' || backing.status === 'loss' ? { color: colors.destructive } : undefined
            }
          />
          <Txt muted style={type.micro}>
            {`${backing.detail} Checked ${agoText(backing.checkedAt)} from ${backing.source}.`}
          </Txt>
        </View>
      ) : null}
      {market.sources.length ? (
        <Txt muted style={type.micro}>
          {`Read from ${market.sources.join(', ')}.`}
        </Txt>
      ) : null}
    </Card>
  )
}

function AlertToggle({ route }: { route: Route }) {
  const [watching, setWatching] = useState(() => watched().includes(route.id))
  const [note, setNote] = useState<string | null>(null)

  async function onWatch(next: boolean) {
    toggleWatched(route.id)
    setWatching(next)
    setNote(null)
    if (next && !alertsOn()) {
      const result = await turnAlertsOn()
      if (result === 'denied')
        setNote('Notifications are off for Hermes. Turn them on in Android settings to get alerts.')
      if (result === 'restricted') setNote('Android limits background checks for Hermes, so alerts may come late.')
    }
  }

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt style={{ fontFamily: fonts.semibold }}>{`Alert me about ${route.name}`}</Txt>
          <Txt muted style={type.small}>
            {route.category === 'liquid-staking'
              ? 'When it leaves Top rated, its APY drops, or it sells 0.5% or more under its value.'
              : 'When it leaves Top rated, its APY drops, or little of the reserve can leave.'}
          </Txt>
        </View>
        <Switch
          value={watching}
          onValueChange={(next) => void onWatch(next)}
          trackColor={{ false: colors.gilt, true: colors.teal }}
          thumbColor={colors.foreground}
          accessibilityLabel={`Alert me about ${route.name}`}
        />
      </View>
      {note ? <Notice>{note}</Notice> : null}
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`${HERMES_SITE}/docs/alerts`)}>
        <Txt muted style={{ ...type.micro, textDecorationLine: 'underline' }}>
          How alerts work
        </Txt>
      </Pressable>
    </Card>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, backgroundColor: colors.plate, borderRadius: radius.field, padding: 12, gap: 2 },
  partHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  meter: { height: 4, borderRadius: 2, backgroundColor: colors.plate, overflow: 'hidden' },
  meterFill: { height: 4, borderRadius: 2, backgroundColor: colors.gilt },
  pool: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.plate,
    borderRadius: radius.row,
    padding: 12,
  },
})
