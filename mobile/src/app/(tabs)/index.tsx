import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native'

import { Hermes, type PegToken } from '@/features/hermes/api'
import { watched } from '@/features/hermes/alerts'
import { agoText, gapText } from '@/features/hermes/format'
import { colors, fonts, radius, type } from '@/features/hermes/theme'
import {
  Button,
  Card,
  CoinGeckoCredit,
  Eyebrow,
  Heading,
  Loading,
  Logo,
  Notice,
  Num,
  Screen,
  StatePill,
  Txt,
} from '@/features/hermes/ui'

export default function PegWatchScreen() {
  const peg = useQuery({ queryKey: ['peg'], queryFn: Hermes.pegList, refetchInterval: 60_000 })
  const list = peg.data
  const watching = new Set(watched())

  const counts = { 'at-value': 0, watch: 0, below: 0 }
  for (const token of list?.tokens ?? []) {
    if (token.state === 'at-value' || token.state === 'above') counts['at-value']++
    if (token.state === 'watch') counts.watch++
    if (token.state === 'below') counts.below++
  }

  return (
    <Screen
      refreshControl={
        <RefreshControl refreshing={peg.isRefetching} onRefresh={() => void peg.refetch()} tintColor={colors.muted} />
      }
    >
      <View style={{ gap: 4 }}>
        <Eyebrow>Hermes</Eyebrow>
        <Heading>Peg watch</Heading>
        <Txt muted style={type.small}>
          What each staking token sells for, against the SOL it holds in its pool.
        </Txt>
      </View>

      {peg.isLoading ? <Loading /> : null}

      {peg.isError && !list ? (
        <Card>
          <Txt>{peg.error instanceof Error ? peg.error.message : "Hermes didn't answer."}</Txt>
          <Button kind="soft" onPress={() => void peg.refetch()}>
            Try again
          </Button>
        </Card>
      ) : null}

      {list ? (
        <>
          <View style={styles.stats}>
            <Stat label="At value" value={counts['at-value']} />
            <Stat label="Watch" value={counts.watch} color={counts.watch ? colors.warning : undefined} />
            <Stat label="Below" value={counts.below} color={counts.below ? colors.destructive : undefined} />
          </View>

          {list.marketNote ? <Notice>{list.marketNote}</Notice> : null}

          <Card style={{ padding: 8, gap: 0 }}>
            {list.tokens.map((token) => (
              <TokenRow key={token.id} token={token} watching={watching.has(token.id)} />
            ))}
          </Card>

          <View style={{ gap: 4, paddingHorizontal: 4 }}>
            <CoinGeckoCredit attribution={list.attribution} extra={`checked ${agoText(list.checkedAt)}`} />
            <Txt muted style={type.micro}>
              Pool values are read on chain by Hermes. Watch from 0.5% under, below from 1%.
            </Txt>
          </View>
        </>
      ) : null}
    </Screen>
  )
}

function Stat({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <View style={styles.stat}>
      <Num style={{ ...type.title, fontFamily: fonts.semibold, color: color ?? colors.foreground }}>{value}</Num>
      <Txt muted style={type.micro}>
        {label}
      </Txt>
    </View>
  )
}

function TokenRow({ token, watching }: { token: PegToken; watching: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${token.symbol}, ${gapText(token.gap)} against its value`}
      onPress={() => router.push({ pathname: '/peg/[id]', params: { id: token.id } })}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.plate }]}
    >
      <Logo routeId={token.id} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt style={{ fontFamily: fonts.semibold }} numberOfLines={1}>
          {token.symbol}
          {watching ? (
            <Txt muted style={type.small}>
              {'  ·  watching'}
            </Txt>
          ) : null}
        </Txt>
        <Txt muted style={type.small} numberOfLines={1}>
          {token.name}
        </Txt>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Num style={{ fontFamily: fonts.semibold }}>{gapText(token.gap)}</Num>
        <StatePill state={token.state} />
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 8 },
  stat: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: radius.field,
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 2,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.row, minHeight: 72 },
})
