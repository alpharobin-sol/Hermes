import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Linking, Pressable, RefreshControl, StyleSheet, Switch, View } from 'react-native'

import { alertsOn, toggleWatched, turnAlertsOn, watched } from '@/features/hermes/alerts'
import { Hermes, HERMES_SITE, type PegPool } from '@/features/hermes/api'
import { agoText, gapText, pctText, solText, stateLine, usdText } from '@/features/hermes/format'
import { PegChart } from '@/features/hermes/peg-chart'
import { colors, fonts, radius, type } from '@/features/hermes/theme'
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
  StatePill,
  Txt,
} from '@/features/hermes/ui'

const RANGES = [7, 30, 90] as const

export default function PegDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const [days, setDays] = useState<(typeof RANGES)[number]>(7)
  const [watching, setWatching] = useState(() => watched().includes(id))
  const [alertNote, setAlertNote] = useState<string | null>(null)
  const { account } = useMobileWallet()

  const detail = useQuery({
    queryKey: ['peg', id, days],
    queryFn: () => Hermes.pegDetail(id, days),
    refetchInterval: 60_000,
  })
  const holdings = useQuery({
    queryKey: ['portfolio', account?.address],
    queryFn: () => Hermes.portfolio(account!.address),
    enabled: Boolean(account),
  })
  const held = holdings.data?.positions.find((p) => p.routeId === id && p.holding.amount > 0)
  const peg = detail.data?.peg

  async function onWatch(next: boolean) {
    toggleWatched(id)
    setWatching(next)
    setAlertNote(null)
    if (next && !alertsOn()) {
      const result = await turnAlertsOn()
      if (result === 'denied')
        setAlertNote('Notifications are off for Hermes. Turn them on in Android settings to get alerts.')
      if (result === 'restricted') setAlertNote('Android limits background checks for Hermes, so alerts may come late.')
    }
  }

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={detail.isRefetching}
          onRefresh={() => void detail.refetch()}
          tintColor={colors.muted}
        />
      }
    >
      {detail.isLoading ? <Loading /> : null}
      {detail.isError && !peg ? (
        <Card>
          <Txt>{detail.error instanceof Error ? detail.error.message : "Hermes didn't answer."}</Txt>
          <Button kind="soft" onPress={() => void detail.refetch()}>
            Try again
          </Button>
        </Card>
      ) : null}

      {peg ? (
        <>
          <View style={styles.head}>
            <Logo routeId={peg.id} size={48} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt style={{ ...type.lead, fontFamily: fonts.semibold }}>{peg.symbol}</Txt>
              <Txt muted style={type.small}>
                {peg.name} · liquid staking
              </Txt>
            </View>
            <StatePill state={peg.state} />
          </View>

          <Card>
            <Eyebrow>Against its value</Eyebrow>
            <Num style={{ fontFamily: fonts.serif, fontSize: 44, lineHeight: 50 }}>{gapText(peg.gap)}</Num>
            <Txt muted style={type.small}>
              {stateLine(peg.state)}
            </Txt>
            <View style={{ gap: 8, paddingTop: 4 }}>
              <Row label="Market price" value={solText(peg.market)} />
              <Row label="Pool value" value={solText(peg.value)} />
              <Row label="Sell 10 on Jupiter" value={peg.exitCost === null ? '—' : `${pctText(peg.exitCost)} cost`} />
              <Row label="APY" value={pctText(peg.apy)} />
              <Row
                label="Safety Score"
                value={peg.safety === null ? 'Not scored' : `${peg.safety}${peg.topRated ? ' · Top rated' : ''}`}
              />
            </View>
            <CoinGeckoCredit attribution={detail.data?.attribution} extra={`price ${agoText(peg.marketAt)}`} />
          </Card>

          {held ? (
            <Card>
              <Eyebrow>You hold</Eyebrow>
              <Num style={{ ...type.title, fontFamily: fonts.semibold }}>
                {held.holding.amount.toLocaleString('en-US', { maximumFractionDigits: 4 })} {held.holding.symbol}
              </Num>
              <Txt muted style={type.small}>
                Worth {solText(held.value)} in its pool{held.valueUsd !== null ? `, ${usdText(held.valueUsd)}` : ''}.
              </Txt>
              <Button onPress={() => router.push({ pathname: '/exit/[id]', params: { id: peg.id } })}>
                Exit to SOL
              </Button>
            </Card>
          ) : null}

          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Eyebrow>Gap over time</Eyebrow>
              <View style={styles.segmented}>
                {RANGES.map((range) => (
                  <Pressable
                    key={range}
                    accessibilityRole="button"
                    accessibilityState={{ selected: range === days }}
                    onPress={() => setDays(range)}
                    style={[styles.segment, range === days && { backgroundColor: colors.hairline }]}
                  >
                    <Txt
                      style={{
                        ...type.micro,
                        fontFamily: fonts.semibold,
                        color: range === days ? colors.foreground : colors.muted,
                      }}
                    >
                      {range}D
                    </Txt>
                  </Pressable>
                ))}
              </View>
            </View>
            <PegChart points={peg.history.points} bin={peg.history.bin} />
            {peg.history.note ? (
              <Txt muted style={type.micro}>
                {peg.history.note}
              </Txt>
            ) : null}
            <CoinGeckoCredit attribution={detail.data?.attribution} extra="pool values from Hermes's record" />
          </Card>

          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt style={{ fontFamily: fonts.semibold }}>Alert me about {peg.symbol}</Txt>
                <Txt muted style={type.small}>
                  A notification when it sells 0.5% or more under its value, once a day at most.
                </Txt>
              </View>
              <Switch
                value={watching}
                onValueChange={(next) => void onWatch(next)}
                trackColor={{ false: colors.gilt, true: colors.teal }}
                thumbColor={colors.foreground}
                accessibilityLabel={`Alert me about ${peg.symbol}`}
              />
            </View>
            {alertNote ? <Notice>{alertNote}</Notice> : null}
          </Card>

          <Card>
            <Eyebrow>Where it trades</Eyebrow>
            {peg.pools && peg.pools.length > 0 ? (
              peg.pools.map((pool) => <PoolRow key={pool.address} pool={pool} />)
            ) : (
              <Txt muted style={type.small}>
                {peg.poolsNote ?? 'No pools right now.'}
              </Txt>
            )}
            {peg.pools && peg.pools.length > 0 ? (
              <CoinGeckoCredit attribution={detail.data?.attribution} extra="GeckoTerminal pools" />
            ) : null}
          </Card>

          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`${HERMES_SITE}/routes`)}>
            <Txt muted style={{ ...type.small, textAlign: 'center', textDecorationLine: 'underline' }}>
              Every route on hermesagg.xyz
            </Txt>
          </Pressable>
        </>
      ) : null}
    </Screen>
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
          {pool.dex} · {usdText(pool.liquidityUsd)} deep ·{' '}
          {pool.traded ? `${usdText(pool.volume24hUsd)} today` : 'no trades today'}
        </Txt>
      </View>
      <Num style={{ ...type.small, fontFamily: fonts.medium }}>{gapText(pool.gap)}</Num>
    </View>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  segmented: { flexDirection: 'row', backgroundColor: colors.background, borderRadius: 16, padding: 2 },
  segment: {
    height: 28,
    minWidth: 40,
    paddingHorizontal: 10,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pool: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.plate,
    borderRadius: radius.row,
    padding: 12,
  },
})
