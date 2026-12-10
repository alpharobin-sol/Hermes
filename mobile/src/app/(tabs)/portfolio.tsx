import { useQuery } from '@tanstack/react-query'
import type { Address } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native'

import { setWatched, watched } from '@/features/hermes/alerts'
import { Hermes, type Attribution, type PegToken, type Portfolio, type Position } from '@/features/hermes/api'
import { useBalance, usePeg } from '@/features/hermes/data'
import { amountText, gapText, pctText, shortAddress, usdText } from '@/features/hermes/format'
import { errorText, isDeclined } from '@/features/hermes/solana'
import { colors, fonts, radius, type } from '@/features/hermes/theme'
import { forgetWidgetWallet, rememberWidgetWallet } from '@/features/hermes/widget'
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
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'

// What the connected wallet holds in each route Hermes lists, what it's worth and what it has earned, with Withdraw.
// The same read as the website's Portfolio: the address goes to Hermes for this read only and isn't stored there. The
// phone keeps it while connected, for the home screen widget; Disconnect forgets it.
export default function PortfolioScreen() {
  const { account, connect, disconnect } = useMobileWallet()
  const [connectError, setConnectError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)

  const address = account?.address
  useEffect(() => {
    if (address) rememberWidgetWallet(address)
  }, [address])

  const portfolio = useQuery({
    queryKey: ['portfolio', account?.address],
    queryFn: () => Hermes.portfolio(account!.address),
    enabled: Boolean(account),
  })
  const peg = usePeg()
  const pegById = new Map((peg.data?.tokens ?? []).map((t) => [t.id, t]))

  // An emptied account still reads as a position: only what the wallet holds shows
  const held = (portfolio.data?.positions ?? []).filter((p) => p.holding.amount > 0)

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

  if (!account) {
    return (
      <Screen>
        <View style={{ gap: 4 }}>
          <Eyebrow>Hermes</Eyebrow>
          <Heading>Your portfolio</Heading>
        </View>
        <Card>
          <Txt style={{ fontFamily: fonts.semibold }}>Connect your wallet</Txt>
          <Txt muted style={type.small}>
            See what you hold in each route, what it’s worth and what it has earned. Connect with Mobile Wallet Adapter:
            Seed Vault on Seeker, or Phantom, Solflare and Backpack. Hermes never holds your funds or your keys.
          </Txt>
          <Button busy={connecting} onPress={() => void onConnect()}>
            Connect wallet
          </Button>
          {connectError ? <Notice>{connectError}</Notice> : null}
        </Card>
      </Screen>
    )
  }

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={portfolio.isRefetching}
          onRefresh={() => {
            void peg.refetch()
            void portfolio.refetch()
          }}
          tintColor={colors.muted}
        />
      }
    >
      <View style={{ gap: 4 }}>
        <Eyebrow>Hermes</Eyebrow>
        <Heading>Your portfolio</Heading>
      </View>

      <WalletCard
        address={account.address}
        onDisconnect={() => {
          forgetWidgetWallet()
          void disconnect()
        }}
      />

      {portfolio.isLoading ? <Loading /> : null}

      {portfolio.isError ? (
        <Card>
          <Txt>{portfolio.error instanceof Error ? portfolio.error.message : "Your positions didn't load."}</Txt>
          <Button kind="soft" onPress={() => void portfolio.refetch()}>
            Try again
          </Button>
        </Card>
      ) : null}

      {portfolio.data ? (
        <>
          {portfolio.data.unavailable.length > 0 ? (
            <Notice>{`Not loaded right now: ${portfolio.data.unavailable.join(', ')}. Those positions are left out, not counted as empty.`}</Notice>
          ) : null}

          <View style={styles.stats}>
            <Stat
              label="Value"
              value={usdText(portfolio.data.totalUsd)}
              note={
                portfolio.data.totalChange24h && (portfolio.data.totalUsd ?? 0) > 0
                  ? `${gapText(portfolio.data.totalChange24h.share)} in 24h`
                  : undefined
              }
            />
            <Stat label="Routes" value={String(held.length)} />
          </View>
          <PriceCredit sources={portfolio.data.priceSources} attribution={peg.data?.attribution} />

          {held.length === 0 ? (
            <Card>
              <Txt style={{ fontFamily: fonts.semibold }}>Nothing earning yet</Txt>
              <Txt muted style={type.small}>
                Pick a route to start. Top rated routes score 80 or more on the Safety Score.
              </Txt>
              <Button kind="soft" onPress={() => router.navigate('/')}>
                See the routes
              </Button>
            </Card>
          ) : (
            <>
              <Eyebrow>Earning</Eyebrow>
              {held.map((position) => (
                <PositionCard key={position.routeId} position={position} peg={pegById.get(position.routeId)} />
              ))}
              <FollowPositions ids={held.map((p) => p.routeId)} />
              {held.some((p) => pegById.has(p.routeId)) ? (
                <CoinGeckoCredit attribution={peg.data?.attribution} extra="market gap of staking tokens" />
              ) : null}
            </>
          )}
        </>
      ) : null}
    </Screen>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.stat}>
      <Num style={{ ...type.title, fontFamily: fonts.semibold }}>{value}</Num>
      <Txt muted style={type.micro}>
        {note ? `${label} · ${note}` : label}
      </Txt>
    </View>
  )
}

// Where the dollar values come from: CoinGecko, with Jupiter's price for any token CoinGecko didn't answer for. The 24h
// move counts prices only, on what the wallet holds now.
function PriceCredit({ sources, attribution }: { sources: Portfolio['priceSources']; attribution?: Attribution }) {
  const entries = Object.entries(sources ?? {})
  if (!entries.length) return null
  const jupiter = entries.filter(([, source]) => source === 'Jupiter').map(([symbol]) => symbol)
  if (jupiter.length === entries.length) {
    return (
      <Txt muted style={type.micro}>
        Prices from Jupiter
      </Txt>
    )
  }
  return (
    <CoinGeckoCredit
      attribution={attribution}
      extra={jupiter.length ? `Jupiter's price for ${jupiter.join(' and ')}` : 'value in USD'}
    />
  )
}

function WalletCard({ address, onDisconnect }: { address: Address; onDisconnect: () => void }) {
  const domain = useGetPrimarySkrDomain(address)
  const genesis = useHasSeekerGenesisToken(address)
  const sol = useBalance(address, 'SOL')
  const usdc = useBalance(address, 'USDC')
  const [copied, setCopied] = useState(false)
  const name = domain.data ?? null

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={styles.avatar}>
          <Txt style={{ fontFamily: fonts.semibold }}>{(name ?? address).slice(0, 1).toUpperCase()}</Txt>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt style={{ ...type.lead, fontFamily: fonts.semibold }} numberOfLines={1}>
            {name ?? shortAddress(address)}
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy address"
            onPress={() => {
              void Clipboard.setStringAsync(address)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            <Txt muted style={type.small} numberOfLines={1}>
              {copied ? 'Address copied' : `${shortAddress(address)} · copy`}
            </Txt>
          </Pressable>
        </View>
      </View>
      {genesis.data ? (
        <View style={styles.badge}>
          <Txt style={{ ...type.micro, fontFamily: fonts.semibold }}>Seeker Genesis holder</Txt>
        </View>
      ) : null}
      <View style={styles.stats}>
        <Stat label="SOL in wallet" value={sol.data === undefined ? '…' : amountText(sol.data, 4)} />
        <Stat label="USDC in wallet" value={usdc.data === undefined ? '…' : amountText(usdc.data, 2)} />
      </View>
      <Button kind="frame" onPress={onDisconnect}>
        Disconnect
      </Button>
    </Card>
  )
}

function PositionCard({ position, peg }: { position: Position; peg: PegToken | undefined }) {
  const amount = position.holding.amount.toLocaleString('en-US', { maximumFractionDigits: 4 })
  return (
    <Card style={{ gap: 12 }}>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/route/[id]', params: { id: position.routeId } })}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <Logo routeId={position.routeId} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt style={{ fontFamily: fonts.semibold }} numberOfLines={1}>
            {position.name}
          </Txt>
          <Txt muted style={type.small} numberOfLines={1}>
            {amount} {position.holding.symbol}
            {position.safety !== null ? ` · Safety ${position.safety}` : ''}
          </Txt>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Num style={{ fontFamily: fonts.semibold }}>{usdText(position.valueUsd)}</Num>
          <Txt muted style={type.micro}>
            {position.value !== null ? `≈ ${amountText(position.value, 4)} ${position.token}` : ''}
          </Txt>
        </View>
      </Pressable>
      <View style={styles.facts}>
        <Fact label="APY" value={pctText(position.apy)} />
        <Fact
          label="Earned"
          value={
            position.earned === null
              ? '—'
              : `${position.earned >= 0 ? '+' : '−'}${amountText(Math.abs(position.earned), 4)} ${position.token}`
          }
        />
        {peg ? <Fact label="Market gap" value={gapText(peg.gap)} /> : null}
      </View>
      {peg && (peg.state === 'watch' || peg.state === 'below') ? <StatePill state={peg.state} /> : null}
      <Button kind="soft" onPress={() => router.push({ pathname: '/withdraw/[id]', params: { id: position.routeId } })}>
        Withdraw
      </Button>
    </Card>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Txt muted style={type.micro}>
        {label}
      </Txt>
      <Num style={{ ...type.small, fontFamily: fonts.semibold }}>{value}</Num>
    </View>
  )
}

// Alerts for every route the wallet holds, kept on this phone
function FollowPositions({ ids }: { ids: string[] }) {
  const [list, setList] = useState(watched)
  const missing = ids.filter((id) => !list.includes(id))
  if (missing.length === 0) {
    return (
      <Txt muted style={{ ...type.micro, paddingHorizontal: 4 }}>
        Alerts follow every route you hold. Change them in Settings.
      </Txt>
    )
  }
  return (
    <Button
      kind="frame"
      onPress={() => {
        const next = [...new Set([...list, ...ids])]
        setWatched(next)
        setList(next)
        router.navigate('/settings')
      }}
    >
      Alert me about my positions
    </Button>
  )
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, backgroundColor: colors.plate, borderRadius: radius.field, padding: 12, gap: 2 },
  facts: { flexDirection: 'row', gap: 12, backgroundColor: colors.plate, borderRadius: radius.field, padding: 12 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.secondary,
    borderWidth: 1,
    borderColor: colors.gilt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    alignSelf: 'flex-start',
    height: 24,
    paddingHorizontal: 10,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.gilt,
    backgroundColor: colors.accent,
    justifyContent: 'center',
  },
})
