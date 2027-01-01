import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Address } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Linking, Pressable, RefreshControl, Text, View } from 'react-native'

import { AlertChannels, useAlertState } from '@/features/hermes/alert-channels'
import { followPositions, stopFollowingPositions, syncHeld } from '@/features/hermes/alerts'
import { track, useAnalyticsPage } from '@/features/hermes/analytics'
import { Hermes, HERMES_SITE, type Attribution, type PegToken, type Route } from '@/features/hermes/api'
import { Claims } from '@/features/hermes/claim-links'
import { useBalance, usePeg, useRoutes } from '@/features/hermes/data'
import { amountText, gapText, pctText, shortAddress, usdText } from '@/features/hermes/format'
import {
  formatUsd,
  moveTokens,
  signedToken,
  signedUsd,
  suggestion,
  tokenAmount,
  usePortfolio,
  useWalletName,
  type HeldPortfolio,
  type HeldPosition,
} from '@/features/hermes/positions'
import { PortfolioHistory } from '@/features/hermes/portfolio-history'
import { SentLinks } from '@/features/hermes/sent-links'
import { errorText, isDeclined } from '@/features/hermes/solana'
import { fonts, radius, tabular, type, useTheme } from '@/features/hermes/theme'
import { forgetWidgetWallet, rememberWidgetWallet } from '@/features/hermes/widget'
import {
  Button,
  CoinGeckoCredit,
  Field,
  Fresco,
  LabelCaps,
  Loading,
  Logo,
  Notice,
  Num,
  Plaque,
  Row,
  SafetyText,
  Screen,
  SectionHead,
  Serif,
  StatePill,
  StatGrid,
  Tala,
  Tag,
  Txt,
} from '@/features/hermes/ui'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { useHermesConnect } from '@/features/hermes/history-pass'

// What the connected wallet holds in each route Hermes lists, what it's worth and what it has earned, with Withdraw
// and Reroute: the website's Portfolio on the phone. The address goes to Hermes for this read only and isn't stored
// there. The phone keeps it while connected, for the home screen widget; Disconnect forgets it.
export default function PortfolioScreen() {
  const { account, disconnect } = useMobileWallet()
  const connect = useHermesConnect()
  const queryClient = useQueryClient()
  const [connectError, setConnectError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)

  const address = account?.address
  useEffect(() => {
    if (address) rememberWidgetWallet(address)
  }, [address])

  const portfolio = usePortfolio(address)
  // In-app events (features/hermes/analytics.ts), as the website sends them: the page each time its tab comes into
  // view, and what the wallet holds once its positions first load, once per wallet
  useAnalyticsPage('portfolio')
  const viewedFor = useRef<string | null>(null)
  const positionCount = portfolio.data?.positions.length
  useEffect(() => {
    if (positionCount === undefined || !address || viewedFor.current === address) return
    viewedFor.current = address
    track('portfolio_viewed', { positions: positionCount })
  }, [positionCount, address])
  const peg = usePeg()
  const pegById = new Map((peg.data?.tokens ?? []).map((t) => [t.id, t]))
  // Live routes, for Reroute and its proposals
  const routes = useRoutes()
  const liveRoutes = routes.data?.routes ?? []

  // An emptied account still reads as a position: only what the wallet holds shows
  const held = (portfolio.data?.positions ?? []).filter((p) => p.holding.amount > 0)
  // Alerts that follow the wallet keep in step with each read: a full read can drop a route, a partial one only adds
  const heldKey = held.map((p) => p.routeId).join(',')
  const complete = portfolio.data ? portfolio.data.unavailable.length === 0 : false
  useEffect(() => {
    if (portfolio.data) syncHeld(heldKey ? heldKey.split(',') : [], complete)
  }, [portfolio.data, heldKey, complete])
  // Which positions can be gifted through a claim link: tokens that sit in the wallet (staking tokens, Jupiter Lend)
  const claimTerms = useQuery({
    queryKey: ['claim-terms'],
    queryFn: Claims.terms,
    staleTime: 10 * 60_000,
  })
  const giftable = new Set((claimTerms.data?.routes ?? []).map((r) => r.routeId))
  // A refresh asks Hermes to read the wallet again
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['portfolio', address] })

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

  const { c } = useTheme()

  if (!address) {
    return (
      <Screen>
        <Plaque arch={96} top={<Fresco height={124} />} innerStyle={{ alignItems: 'center', gap: 16 }}>
          <Serif size="displaySm" style={{ textAlign: 'center' }}>
            Your portfolio
          </Serif>
          <Txt muted style={{ textAlign: 'center' }}>
            See what you hold in each route, what it’s worth and what it has earned. Connect with Seed Vault on Seeker,
            or Phantom, Solflare and Backpack. Hermes never holds your funds or your keys.
          </Txt>
          <Button busy={connecting} style={{ alignSelf: 'stretch' }} onPress={() => void onConnect()}>
            Connect wallet
          </Button>
          {connectError ? <Notice>{connectError}</Notice> : null}
          <Button
            kind="soft"
            icon="gift-outline"
            style={{ alignSelf: 'stretch' }}
            onPress={() => router.push('/claim')}
          >
            Claim a gift
          </Button>
        </Plaque>
      </Screen>
    )
  }

  const data = portfolio.data
  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={portfolio.isRefetching}
          onRefresh={() => {
            void peg.refetch()
            refresh()
          }}
          tintColor={c.muted}
          colors={[c.teal]}
          progressBackgroundColor={c.card}
        />
      }
    >
      <SectionHead eyebrow="Portfolio" title="Your portfolio" />

      <WalletCard
        address={address as Address}
        prices={data?.prices ?? null}
        holds={(data?.positions.length ?? 0) > 0}
        giftable={giftable}
        onDisconnect={() => {
          forgetWidgetWallet()
          void disconnect()
        }}
      />

      {portfolio.isLoading ? <Loading label="Reading your positions" /> : null}

      {portfolio.isError ? (
        <Plaque>
          <Txt>{portfolio.error instanceof Error ? portfolio.error.message : "Your positions didn't load."}</Txt>
          <Button kind="soft" onPress={() => void portfolio.refetch()}>
            Try again
          </Button>
        </Plaque>
      ) : null}

      {data ? (
        <>
          {data.unavailable.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Notice>{`${data.unavailable.join(' and ')} didn’t answer, so some positions may be missing. They’re left out, not counted as empty.`}</Notice>
              <Button kind="soft" size={36} style={{ alignSelf: 'flex-start' }} onPress={refresh}>
                Try again
              </Button>
            </View>
          ) : null}

          <Totals
            address={address}
            portfolio={data}
            held={held.length}
            attribution={peg.data?.attribution}
            onRetry={refresh}
          />

          <SinceDeposit portfolio={data} />

          {held.length === 0 && data.unavailable.length === 0 ? (
            <Plaque arch={96} innerStyle={{ alignItems: 'center', paddingTop: 28 }}>
              <Tala size={96} />
              <Serif size="title" style={{ textAlign: 'center' }}>
                Nothing earning yet
              </Serif>
              <Txt muted style={{ ...type.small, textAlign: 'center' }}>
                Pick a route to start. Top rated routes score 80 or more on the Safety Score.
              </Txt>
              <Button kind="soft" onPress={() => router.navigate('/')}>
                See the routes
              </Button>
            </Plaque>
          ) : null}

          {held.length > 0 ? (
            <View style={{ gap: 16, marginTop: 8 }}>
              <SectionHead eyebrow="Earning" />
              {held.map((position) => (
                <PositionCard
                  key={position.routeId}
                  position={position}
                  peg={pegById.get(position.routeId)}
                  routes={liveRoutes}
                  giftable={giftable.has(position.routeId)}
                />
              ))}
              <FollowPositions ids={held.map((p) => p.routeId)} />
              <Txt muted style={{ ...type.micro, paddingHorizontal: 4 }}>
                {`Live from your wallet, Kamino, Jupiter Lend and Project 0. Earned is what a position is worth now minus what you paid in, network fees aside.${
                  held.some((p) => p.earned === null && !p.earnedNote)
                    ? ' Earned for staking tokens, Jupiter Lend and Project 0 is coming soon.'
                    : ''
                }${data.totalChange24h ? ' The 24h move counts prices only, on what you hold now.' : ''}`}
              </Txt>
              {held.some((p) => pegById.has(p.routeId)) ? (
                <CoinGeckoCredit attribution={peg.data?.attribution} extra="For the market gap of staking tokens" />
              ) : null}
            </View>
          ) : null}

          <PortfolioHistory address={address} />

          <SentLinks onChanged={refresh} />

          <Button kind="soft" icon="gift-outline" style={{ marginTop: 8 }} onPress={() => router.push('/claim')}>
            Claim a gift
          </Button>
        </>
      ) : null}
    </Screen>
  )
}

// What the positions are worth, what they have earned, their 24-hour move and how many routes hold them
function Totals({
  address,
  portfolio,
  held,
  attribution,
  onRetry,
}: {
  address: string
  portfolio: HeldPortfolio
  held: number
  attribution?: Attribution
  onRetry: () => void
}) {
  const { c } = useTheme()
  const change = portfolio.totalChange24h
  const total = portfolio.totalUsd
  const earned = portfolio.earnedUsd
  const sol = portfolio.prices?.SOL
  const { data: saved } = useQuery({
    queryKey: ['hermes', 'saved', address],
    queryFn: () => Hermes.saved(address),
    staleTime: 60_000,
  })
  return (
    <Plaque
      innerStyle={{ paddingBottom: 12, gap: 6 }}
      bottom={
        <StatGrid
          cells={[
            {
              label: 'Earned',
              value: (
                <Num
                  numberOfLines={1}
                  style={{
                    ...type.title,
                    color: earned === null ? c.muted : earned >= 0 ? c.success : c.warning,
                  }}
                >
                  {earned === null ? '—' : `${earned >= 0 ? '+' : ''}${roughUsd(earned)}`}
                </Num>
              ),
              note: earned === null ? 'Not known for these positions yet' : 'Value now less what went in',
            },
            {
              label: 'In 24 hours',
              value:
                change && (total ?? 0) > 0 ? (
                  <Num
                    style={{
                      ...type.title,
                      color: change.share < 0 ? c.destructive : change.share > 0 ? c.success : c.foreground,
                    }}
                  >
                    {gapText(change.share)}
                  </Num>
                ) : (
                  '—'
                ),
              note: 'prices alone',
            },
            { label: 'Routes', value: String(held), note: 'earning now' },
            {
              label: 'In SOL',
              value: total !== null && sol ? `≈ ${roughSol(total / sol)}` : '—',
              note: "at SOL's price now",
            },
            {
              label: 'Saved by routing',
              value: saved ? usdText(saved.usd) : '—',
              note:
                saved && saved.routed > 0
                  ? `best route on ${saved.routed} of ${saved.deposits} transactions`
                  : 'against the next best path',
            },
            { label: 'Hermes fee', value: '$0', note: 'on every route' },
          ]}
        />
      }
    >
      <LabelCaps>Value</LabelCaps>
      <Num style={{ ...type.displaySm }} numberOfLines={1}>
        {total !== null ? formatUsd(total) : usdText(null)}
      </Num>
      {total === null ? (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={onRetry}>
          <Txt muted style={type.small}>
            Prices didn’t load. <Txt style={{ ...type.small, color: c.ink }}>Try again</Txt>
          </Txt>
        </Pressable>
      ) : null}
      <PriceCredit sources={portfolio.priceSources} attribution={attribution} />
    </Plaque>
  )
}

// Earned in a cell: whole dollars from $10,000, so a large figure keeps its cell on a phone
function roughUsd(value: number): string {
  if (Math.abs(value) < 10_000) return formatUsd(value)
  const whole = Math.round(Math.abs(value)).toLocaleString('en-US')
  return `${value < 0 ? '−' : ''}$${whole}`
}

// What the positions are worth in SOL, as a rough figure that keeps its cell on a phone: "≈ 87,630", "≈ 12.35"
function roughSol(value: number): string {
  const digits = value >= 1000 ? 0 : value >= 1 ? 2 : 4
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

// What the SOL positions made since their deposits, in two parts: the yield, and what SOL's own price did to what went
// in (each deposit at SOL's price the hour it landed, from CoinGecko). Was it the route or SOL? Shown only when at
// least one SOL position can be split.
function SinceDeposit({ portfolio }: { portfolio: HeldPortfolio }) {
  const { c } = useTheme()
  const split = portfolio.positions.filter((p) => p.sinceDeposit)
  if (!split.length || portfolio.solPriceUsd == null) return null
  const yieldUsd = split.reduce((sum, p) => sum + (p.sinceDeposit?.yieldUsd ?? 0), 0)
  const priceUsd = portfolio.solPriceUsd
  const missing = portfolio.solPriceMissing ?? []
  const tone = (value: number) => (value >= 0 ? c.success : c.warning)
  return (
    <Field style={{ gap: 10 }}>
      <LabelCaps>Since you deposited</LabelCaps>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt muted style={type.micro}>
            From the yield
          </Txt>
          <Num numberOfLines={1} style={{ ...type.lead, color: tone(yieldUsd) }}>
            {signedUsd(yieldUsd)}
          </Num>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt muted style={type.micro}>
            From SOL’s price
          </Txt>
          <Num numberOfLines={1} style={{ ...type.lead, color: tone(priceUsd) }}>
            {signedUsd(priceUsd)}
          </Num>
        </View>
      </View>
      <Txt muted style={type.micro}>
        {`On your SOL positions${split.length === 1 ? ` (${split[0].name})` : ''}: the yield at SOL’s price now, and each deposit at SOL’s price the hour it landed. Together they are the value now less what went in, in dollars.${
          missing.length > 0 ? ` Leaves out ${missing.join(' and ')}, where Hermes can’t tell.` : ''
        } `}
        <Text
          accessibilityRole="link"
          onPress={() => void Linking.openURL(`${HERMES_SITE}/docs/portfolio#yield-or-price`)}
          style={{ ...type.micro, color: c.foreground, textDecorationLine: 'underline' }}
        >
          How it’s counted
        </Text>
      </Txt>
    </Field>
  )
}

// Where the dollar values come from: CoinGecko, with Jupiter's price for any token CoinGecko didn't answer for. The 24h
// move counts prices only, on what the wallet holds now.
function PriceCredit(_props: { sources: HeldPortfolio['priceSources']; attribution?: Attribution }) {
  return null // the market data credit is one line in Settings
}

// Solana takes every fee in SOL from the wallet that signs. Selling a staking token back to SOL needs about 0.0008
// SOL at the start (the fee and a wrapped SOL account it closes again), so a wallet below this can't withdraw. The
// website's Portfolio says the same (frontend/components/app/portfolio-page.tsx).
const SOL_TO_WITHDRAW = 0.001

function WalletCard({
  address,
  prices,
  holds,
  giftable,
  onDisconnect,
}: {
  address: Address
  prices: HeldPortfolio['prices'] | null
  holds: boolean
  giftable: Set<string>
  onDisconnect: () => void
}) {
  const { c } = useTheme()
  const domain = useGetPrimarySkrDomain(address)
  const genesis = useHasSeekerGenesisToken(address)
  // The wallet's .skr name first (Seeker), then its SNS or AllDomains name, as the website shows it
  const other = useWalletName(address)
  const sol = useBalance(address, 'SOL')
  const usdc = useBalance(address, 'USDC')
  const [copied, setCopied] = useState(false)
  const name = domain.data ?? other.data ?? null

  // No total unless every token held has a price: a short total would read as less money
  const priced = (amount: number | undefined, price: number | undefined) =>
    amount === undefined ? undefined : amount === 0 ? 0 : price === undefined ? undefined : amount * price
  const solUsd = priced(sol.data, prices?.SOL)
  const usdcUsd = priced(usdc.data, prices?.USDC)
  const walletUsd = solUsd !== undefined && usdcUsd !== undefined ? solUsd + usdcUsd : null

  return (
    <Plaque
      innerStyle={{ paddingBottom: 16 }}
      bottom={
        <>
          <StatGrid
            cells={[
              // A balance that didn't load reads as a dash, never as zero
              {
                label: 'SOL in wallet',
                value: sol.data !== undefined ? amountText(sol.data, 4) : sol.isError ? '—' : '…',
              },
              {
                label: 'USDC in wallet',
                value: usdc.data !== undefined ? amountText(usdc.data, 2) : usdc.isError ? '—' : '…',
              },
            ]}
          />
          {/* Gift the wallet's own SOL or USDC as a claim link, like a position (owner's ask, 19 Dec 2026) */}
          {(['SOL', 'USDC'] as const).some(
            (t) => giftable.has(`token-${t}`) && ((t === 'SOL' ? sol.data : usdc.data) ?? 0) > 0,
          ) ? (
            <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 12 }}>
              {(['SOL', 'USDC'] as const)
                .filter((t) => giftable.has(`token-${t}`) && ((t === 'SOL' ? sol.data : usdc.data) ?? 0) > 0)
                .map((t) => (
                  <Button
                    key={t}
                    kind="soft"
                    size={36}
                    icon="gift-outline"
                    style={{ flex: 1 }}
                    onPress={() => router.push({ pathname: '/gift/[id]', params: { id: `token-${t}` } })}
                  >
                    {`Gift ${t}`}
                  </Button>
                ))}
            </View>
          ) : null}
          {/* Fund this wallet from an exchange or another wallet: its address as a QR code and to copy */}
          <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
            <Button kind="soft" size={44} icon="qr-code-outline" onPress={() => router.push('/receive')}>
              Deposit
            </Button>
          </View>
          {holds && sol.data !== undefined && sol.data < SOL_TO_WITHDRAW ? (
            <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
              <Notice>{`${sol.data > 0 ? 'This wallet has almost no SOL.' : 'This wallet has no SOL.'} Solana takes a small fee in SOL for every transaction, so withdrawing needs about ${SOL_TO_WITHDRAW} SOL here. Send a little SOL to this wallet first.`}</Notice>
            </View>
          ) : null}
          <View style={{ padding: 16, paddingTop: 4 }}>
            <Button kind="frame" size={40} onPress={onDisconnect}>
              Disconnect
            </Button>
          </View>
        </>
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View
          style={{
            width: 52,
            height: 52,
            borderRadius: 26,
            borderWidth: 1,
            borderColor: c.gilt,
            backgroundColor: c.secondary,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Serif size="title">{(name ?? address).slice(0, 1).toUpperCase()}</Serif>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Txt style={{ ...type.lead, fontFamily: fonts.semibold }} numberOfLines={1}>
            {name ?? shortAddress(address)}
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy address"
            hitSlop={8}
            onPress={() => {
              void Clipboard.setStringAsync(address)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            <Txt muted style={[type.small, tabular]} numberOfLines={1}>
              {copied ? 'Address copied' : `${shortAddress(address)} · copy`}
            </Txt>
          </Pressable>
        </View>
        {genesis.data ? <Tag tone="top">Seeker Genesis</Tag> : null}
      </View>
      {walletUsd !== null ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
          <LabelCaps>In your wallet</LabelCaps>
          <Num style={type.small}>{formatUsd(walletUsd)}</Num>
        </View>
      ) : null}
    </Plaque>
  )
}

function PositionCard({
  position,
  peg,
  routes,
  giftable,
}: {
  position: HeldPosition
  peg: PegToken | undefined
  routes: Route[]
  giftable: boolean
}) {
  const { c } = useTheme()
  // Fewer decimals on a large holding, so the token's name keeps its line on a phone
  const amount = position.holding.amount.toLocaleString('en-US', {
    maximumFractionDigits: position.holding.amount >= 1000 ? 2 : 4,
  })
  const better = suggestion(routes, position)
  // No route to move into, in its own token or another: Withdraw alone. While the routes load, Reroute waits, turned
  // off, so the row doesn't shift.
  const reroutable = routes.length === 0 || moveTokens(routes, position).length > 0
  const value =
    position.valueUsd !== null
      ? formatUsd(position.valueUsd)
      : position.value !== null
        ? `${tokenAmount(position.value, position.token)} ${position.token}`
        : '—'
  const since = position.sinceDeposit
  const reroute = (to?: string) =>
    router.push({ pathname: '/move/[id]', params: to ? { id: position.routeId, to } : { id: position.routeId } })

  return (
    <Plaque innerStyle={{ gap: 14 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${position.name}, show its details on Home`}
        onPress={() => router.navigate({ pathname: '/', params: { route: position.routeId } })}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <Logo routeId={position.routeId} size={44} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt style={{ fontFamily: fonts.semibold }} numberOfLines={1}>
            {position.name}
          </Txt>
          <Txt muted style={[type.small, tabular]} numberOfLines={1}>
            {`${amount} ${position.holding.symbol}`}
          </Txt>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 2, flexShrink: 1 }}>
          <Num style={{ ...type.lead }} numberOfLines={1}>
            {value}
          </Num>
          <Txt muted style={[type.micro, tabular]} numberOfLines={1}>
            {position.valueUsd !== null && position.value !== null
              ? `≈ ${amountText(position.value, 4)} ${position.token}`
              : ''}
          </Txt>
        </View>
      </Pressable>
      <Field style={{ gap: 10, padding: 14 }}>
        <Row label="APY" value={pctText(position.apy)} />
        <Row
          label="Earned"
          value={
            position.earned === null ? (
              '—'
            ) : (
              <>
                <Txt
                  style={[
                    type.small,
                    tabular,
                    { fontFamily: fonts.semibold, color: position.earned >= 0 ? c.success : c.warning },
                  ]}
                >
                  {signedToken(position.earned, position.token)}
                </Txt>
                {position.earnedUsd !== null ? (
                  <Txt muted style={[type.small, tabular]}>{` · ${formatUsd(position.earnedUsd)}`}</Txt>
                ) : null}
              </>
            )
          }
        />
        {peg ? <Row label="Market gap" value={gapText(peg.gap)} /> : null}
      </Field>
      {/* Anything else the holder should know (a route no longer listed), and why earned is missing */}
      {position.note ? (
        <Txt muted style={type.small}>
          {position.note}
        </Txt>
      ) : null}
      {position.earned === null && position.earnedNote ? (
        <Txt muted style={type.small}>
          {position.earnedNote}
        </Txt>
      ) : null}
      {since && (Math.abs(since.yieldUsd) >= 0.005 || Math.abs(since.solPriceUsd) >= 0.005) ? (
        <Txt muted style={[type.small, tabular]}>
          {`Since you deposited: ${signedUsd(since.yieldUsd)} from the yield, ${signedUsd(since.solPriceUsd)} from SOL’s price`}
        </Txt>
      ) : null}
      <View
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 26 }}
      >
        {position.safety !== null ? <SafetyText score={position.safety} /> : <View />}
        {peg && (peg.state === 'watch' || peg.state === 'below') ? <StatePill state={peg.state} /> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          kind="soft"
          size={36}
          style={{ flex: 1 }}
          onPress={() => router.push({ pathname: '/withdraw/[id]', params: { id: position.routeId } })}
        >
          Withdraw
        </Button>
        {/* With a proposal below, its Reroute button is the one */}
        {!better && reroutable ? (
          <Button kind="soft" size={36} style={{ flex: 1 }} disabled={routes.length === 0} onPress={() => reroute()}>
            Reroute
          </Button>
        ) : null}
        {giftable ? (
          <Button
            kind="soft"
            size={36}
            icon="gift-outline"
            style={{ flex: 1 }}
            onPress={() => router.push({ pathname: '/gift/[id]', params: { id: position.routeId } })}
          >
            Gift
          </Button>
        ) : null}
      </View>
      {better && position.apy !== null ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            padding: 12,
            borderRadius: radius.row,
            backgroundColor: c.secondary,
          }}
        >
          <Txt style={{ ...type.small, flex: 1 }}>
            <Txt style={{ ...type.small, fontFamily: fonts.semibold }}>{better.name}</Txt>
            {' pays '}
            <Txt style={[type.small, tabular, { fontFamily: fonts.semibold, color: c.ink }]}>{pctText(better.apy)}</Txt>
            {`, ${((better.apy - position.apy) * 100).toFixed(2)} points more. Top rated, Safety ${better.safety?.score ?? '—'}.`}
          </Txt>
          <Button kind="soft" size={32} style={{ backgroundColor: c.card }} onPress={() => reroute(better.id)}>
            Reroute
          </Button>
        </View>
      ) : null}
    </Plaque>
  )
}

// Alerts for every route the wallet holds, the way the website's Portfolio bell does: a rate drop, a better route, a
// depeg or deposits leaving. The first time, the sheet asks how Hermes should reach you.
function FollowPositions({ ids }: { ids: string[] }) {
  const { c } = useTheme()
  const state = useAlertState()
  const [asking, setAsking] = useState(false)
  const on = state.following && state.reached
  const count = on ? state.held.length : ids.length
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        onPress={() => {
          if (on) stopFollowingPositions()
          else if (state.reached) followPositions(ids)
          else setAsking(true)
        }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          minHeight: 48,
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: radius.field,
          backgroundColor: on || pressed ? c.hairline : c.secondary,
        })}
      >
        <Ionicons name={on ? 'notifications' : 'notifications-outline'} size={16} color={on ? c.foreground : c.muted} />
        <View style={{ flex: 1, gap: 2 }}>
          {on ? (
            <Txt>
              {`Alerts on for your ${count === 1 ? 'position' : `${count} positions`} `}
              <Txt muted>· Tap to stop</Txt>
            </Txt>
          ) : (
            <>
              <Txt style={{ fontFamily: fonts.medium }}>Alert me about my positions</Txt>
              <Txt muted style={type.small}>
                A rate drop, a better route, a depeg or deposits leaving.
              </Txt>
            </>
          )}
        </View>
      </Pressable>
      <AlertChannels open={asking} positions={ids} onClose={() => setAsking(false)} />
    </>
  )
}
