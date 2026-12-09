import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router } from 'expo-router'
import { useState } from 'react'
import { RefreshControl, StyleSheet, View } from 'react-native'

import { Hermes, type PegToken, type Position } from '@/features/hermes/api'
import { gapText, solText, usdText } from '@/features/hermes/format'
import { errorText, isDeclined } from '@/features/hermes/solana'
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

export default function PositionsScreen() {
  const { account, connect } = useMobileWallet()
  const [connectError, setConnectError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)

  const portfolio = useQuery({
    queryKey: ['portfolio', account?.address],
    queryFn: () => Hermes.portfolio(account!.address),
    enabled: Boolean(account),
  })
  const peg = useQuery({ queryKey: ['peg'], queryFn: Hermes.pegList, refetchInterval: 60_000 })
  const pegById = new Map((peg.data?.tokens ?? []).map((t) => [t.id, t]))

  // An emptied token account still reads as a position: only what the wallet holds shows
  const held = (portfolio.data?.positions ?? []).filter((p) => p.holding.amount > 0)
  const staking = held.filter((p) => p.category === 'liquid-staking')
  const others = held.filter((p) => p.category !== 'liquid-staking')

  async function onConnect() {
    setConnectError(null)
    setConnecting(true)
    try {
      await connect()
    } catch (error) {
      setConnectError(isDeclined(error) ? 'You closed the wallet before connecting.' : errorText(error))
    } finally {
      setConnecting(false)
    }
  }

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={portfolio.isRefetching}
          onRefresh={() => {
            void peg.refetch()
            if (account) void portfolio.refetch()
          }}
          tintColor={colors.muted}
        />
      }
    >
      <View style={{ gap: 4 }}>
        <Eyebrow>Hermes</Eyebrow>
        <Heading>Your tokens</Heading>
        <Txt muted style={type.small}>
          The staking tokens in your wallet, each against its value, and a way out to SOL you sign yourself.
        </Txt>
      </View>

      {!account ? (
        <Card>
          <Txt style={{ fontFamily: fonts.semibold }}>Connect your wallet</Txt>
          <Txt muted style={type.small}>
            Hermes reads what the address holds. It never holds your funds or your keys, and every exit is signed in
            your wallet.
          </Txt>
          <Button busy={connecting} onPress={() => void onConnect()}>
            Connect wallet
          </Button>
          {connectError ? <Notice>{connectError}</Notice> : null}
        </Card>
      ) : null}

      {account && portfolio.isLoading ? <Loading /> : null}

      {account && portfolio.isError ? (
        <Card>
          <Txt>{portfolio.error instanceof Error ? portfolio.error.message : "Your positions didn't load."}</Txt>
          <Button kind="soft" onPress={() => void portfolio.refetch()}>
            Try again
          </Button>
        </Card>
      ) : null}

      {account && portfolio.data ? (
        <>
          {portfolio.data.unavailable.length > 0 ? (
            <Notice>{`Not loaded right now: ${portfolio.data.unavailable.join(', ')}.`}</Notice>
          ) : null}

          {staking.length === 0 ? (
            <Card>
              <Txt style={{ fontFamily: fonts.semibold }}>No staking tokens yet</Txt>
              <Txt muted style={type.small}>
                Hermes follows JitoSOL, mSOL, INF and seven more. Peg watch shows them all.
              </Txt>
              <Button kind="soft" onPress={() => router.navigate('/')}>
                Open Peg watch
              </Button>
            </Card>
          ) : (
            <Card style={{ padding: 8, gap: 8 }}>
              {staking.map((position) => (
                <HoldingRow key={position.routeId} position={position} peg={pegById.get(position.routeId)} />
              ))}
            </Card>
          )}

          {others.length > 0 ? (
            <Card>
              <Eyebrow>Other positions</Eyebrow>
              {others.map((position) => (
                <View key={position.routeId} style={styles.other}>
                  <Logo routeId={position.routeId} size={32} />
                  <Txt style={{ ...type.small, flex: 1 }} numberOfLines={1}>
                    {position.name}
                  </Txt>
                  <Num style={{ ...type.small, fontFamily: fonts.medium }}>{usdText(position.valueUsd)}</Num>
                </View>
              ))}
              <Txt muted style={type.micro}>
                Withdraw these at hermesagg.xyz, where Portfolio handles every route.
              </Txt>
            </Card>
          ) : null}

          {staking.length > 0 ? <CoinGeckoCredit attribution={peg.data?.attribution} extra="market prices" /> : null}
        </>
      ) : null}
    </Screen>
  )
}

function HoldingRow({ position, peg }: { position: Position; peg: PegToken | undefined }) {
  return (
    <View style={styles.holding}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Logo routeId={position.routeId} />
        <View style={{ flex: 1, gap: 2 }}>
          <Num style={{ fontFamily: fonts.semibold }}>
            {position.holding.amount.toLocaleString('en-US', { maximumFractionDigits: 4 })} {position.holding.symbol}
          </Num>
          <Txt muted style={type.small} numberOfLines={1}>
            Worth {solText(position.value)}
            {position.valueUsd !== null ? ` · ${usdText(position.valueUsd)}` : ''}
          </Txt>
        </View>
        {peg ? (
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Num style={{ fontFamily: fonts.semibold }}>{gapText(peg.gap)}</Num>
            <StatePill state={peg.state} />
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button kind="soft" onPress={() => router.push({ pathname: '/peg/[id]', params: { id: position.routeId } })}>
            Details
          </Button>
        </View>
        <View style={{ flex: 1 }}>
          <Button
            kind="frame"
            onPress={() => router.push({ pathname: '/exit/[id]', params: { id: position.routeId } })}
          >
            Exit to SOL
          </Button>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  holding: { backgroundColor: colors.plate, borderRadius: radius.field, padding: 12, gap: 12 },
  other: { flexDirection: 'row', alignItems: 'center', gap: 12 },
})
