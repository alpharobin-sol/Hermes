import { useQuery } from '@tanstack/react-query'
import { Linking, Pressable, View } from 'react-native'

import { Hermes, type MarketAuthority, type MarketCheck, type MarketPrice, type Route, type TokenControl } from './api'
import { usdShort } from './routes'
import { colors, type } from './theme'
import { Card, CoinGeckoCredit, Eyebrow, Loading, Row, Txt } from './ui'

// The Market check on the phone, the same as the site's (frontend/components/app/market-check.tsx): who can mint or
// freeze a route's tokens (Hermes's read of each mint account beside GeckoTerminal's flags), where a staking token
// trades and how deep (CoinGecko), and the price check before a swap.

interface Fact {
  label: string
  value: string
  note: string
  tone?: 'warning' | 'critical'
}

function mintFact(token: TokenControl, protocol: string): Fact | null {
  const label = `Who can mint ${token.symbol}`
  const a = token.mintAuthority
  if (a.chain === 'program') {
    return a.stakePool
      ? {
          label,
          value: 'Its stake pool',
          note: `Only ${protocol}'s stake pool can mint it, when SOL comes in. No key can sign for it.`,
        }
      : { label, value: 'A program', note: `Only ${protocol}'s program can mint it. No key can sign for it.` }
  }
  if (a.chain === 'key') {
    return token.issuer
      ? {
          label,
          value: token.issuer,
          note: `A key held by its issuer. ${token.issuer} mints ${token.symbol} as dollars come in.`,
        }
      : { label, value: 'A key', note: `Whoever holds this key can mint more ${token.symbol}.`, tone: 'warning' }
  }
  if (a.chain === 'none') return { label, value: 'No one', note: 'No mint authority: its supply is fixed.' }
  return fromCoinGecko(label, a)
}

function freezeFact(token: TokenControl): Fact | null {
  const label = `Who can freeze ${token.symbol}`
  const a = token.freezeAuthority
  if (a.chain === 'none') return { label, value: 'No one', note: `No one can lock the ${token.symbol} in your wallet.` }
  if (a.chain === 'key') {
    return token.issuer
      ? { label, value: token.issuer, note: `A key held by ${token.issuer} can freeze any ${token.symbol} account.` }
      : { label, value: 'A key', note: `Whoever holds this key can freeze holders' ${token.symbol}.`, tone: 'warning' }
  }
  if (a.chain === 'program') return { label, value: 'A program', note: 'No key can sign for it.' }
  return fromCoinGecko(label, a)
}

function fromCoinGecko(label: string, a: MarketAuthority): Fact | null {
  if (a.coingecko === 'no')
    return { label, value: 'No one', note: 'From GeckoTerminal. The chain didn’t answer just now.' }
  if (a.coingecko === 'yes')
    return { label, value: 'Someone', note: 'GeckoTerminal finds an authority. The chain didn’t answer just now.' }
  return null
}

export function controlFacts(check: MarketCheck, protocol: string): Fact[] {
  const facts: Fact[] = []
  for (const token of check.tokens) {
    const mint = mintFact(token, protocol)
    const freeze = freezeFact(token)
    if (mint) facts.push(mint)
    if (freeze) facts.push(freeze)
    if (token.honeypot) {
      facts.push({
        label: `Can ${token.symbol} be sold`,
        value: 'Flagged',
        note: 'GeckoTerminal flags it as a token that can’t be sold back.',
        tone: 'critical',
      })
    }
  }
  const liquidity = check.liquidity
  if (liquidity) {
    const drain = liquidity.drain
    facts.push({
      label: 'In its trading pools',
      value: `${Math.round(liquidity.nowSol).toLocaleString('en-US')} SOL`,
      note: drain
        ? `Down ${Math.round(drain.drop * 100)}% from ${Math.round(drain.highSol).toLocaleString('en-US')} SOL in a day. Selling costs more until it comes back.`
        : 'Against SOL and dollars. Hermes alerts when this falls 35% in a day.',
      tone: drain ? 'critical' : undefined,
    })
  }
  return facts
}

function OnchainCredit({ url }: { url: string }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(url)} hitSlop={8}>
      <Txt muted style={{ ...type.micro }}>
        On-chain data provided by{' '}
        <Txt style={{ ...type.micro, color: colors.foreground, textDecorationLine: 'underline' }}>GeckoTerminal</Txt>
      </Txt>
    </Pressable>
  )
}

export function MarketCheckCard({ route }: { route: Route }) {
  const query = useQuery({
    queryKey: ['market-check', route.id],
    queryFn: () => Hermes.marketCheck(route.id),
    staleTime: 5 * 60_000,
  })
  const check = query.data
  const facts = check ? controlFacts(check, route.name) : []
  const symbol = route.receipt ?? route.token
  if (query.isError || (check && facts.length === 0 && !check.venues)) return null
  const venues = check?.venues ?? null
  const markets = venues ? venues.total.exchanges + venues.total.onchain : 0

  return (
    <Card>
      <Eyebrow>Market check</Eyebrow>
      {query.isLoading ? <Loading /> : null}
      {facts.map((fact) => (
        <View key={fact.label} style={{ gap: 2 }}>
          <Row
            label={fact.label}
            value={fact.value}
            valueStyle={
              fact.tone ? { color: fact.tone === 'critical' ? colors.destructive : colors.warning } : undefined
            }
          />
          <Txt muted style={type.micro}>
            {fact.note}
          </Txt>
        </View>
      ))}
      {venues ? (
        <View style={{ gap: 8 }}>
          <Txt muted style={type.small}>
            {`About ${usdShort(venues.total.sellTo2pctUsd)} of selling moves ${symbol}'s price 2% across ${markets} ${markets === 1 ? 'market' : 'markets'}. ${usdShort(venues.total.volume24hUsd)} traded today.`}
          </Txt>
          {venues.list.slice(0, 4).map((venue) => (
            <Row
              key={venue.name}
              label={`${venue.name} · ${venue.onchain ? 'onchain' : 'exchange'}`}
              value={
                venue.sellTo2pctUsd !== null ? `${usdShort(venue.sellTo2pctUsd)} to −2%` : usdShort(venue.volume24hUsd)
              }
            />
          ))}
          <Txt muted style={type.micro}>
            An exchange needs a deposit there first. Hermes exits through Jupiter, onchain.
          </Txt>
        </View>
      ) : null}
      {check ? (
        <View style={{ gap: 2 }}>
          <CoinGeckoCredit attribution={check.attribution} />
          <OnchainCredit url={check.onchainAttribution.url} />
        </View>
      ) : null}
    </Card>
  )
}

// ---- The price check before a swap ----

export interface PriceSide {
  mint: string
  amount: number
}

export function priceGap(from: PriceSide, to: PriceSide, prices: Record<string, MarketPrice>): number | null {
  if (from.mint === to.mint || !(from.amount > 0) || !(to.amount > 0)) return null
  const a = prices[from.mint]
  const b = prices[to.mint]
  if (!a || !b || a.stale || b.stale) return null
  return (to.amount * b.usd) / (from.amount * a.usd) - 1
}

export function priceCheckText(gap: number): string {
  const pct = Math.abs(gap * 100)
  if (gap > -0.005 && gap < 0.005) return `Within ${Math.max(0.01, pct).toFixed(2)}% of CoinGecko`
  return `${pct.toFixed(2)}% ${gap < 0 ? 'under' : 'over'} CoinGecko`
}

/**
 * "Price check   Within 0.08% of CoinGecko": what lands against what leaves, at CoinGecko's prices. Left out when either
 * token has no live price.
 */
export function PriceCheckRow({ from, to }: { from: PriceSide | null; to: PriceSide | null }) {
  const mints = from && to && from.mint !== to.mint ? [from.mint, to.mint].sort() : []
  const query = useQuery({
    queryKey: ['market-prices', mints.join(',')],
    queryFn: () => Hermes.marketPrices(mints),
    enabled: mints.length === 2,
    staleTime: 30_000,
  })
  if (!from || !to || !query.data) return null
  const gap = priceGap(from, to, query.data)
  if (gap === null) return null
  // CoinGecko's attribution sits right under the number it gave, as its guide asks
  return (
    <>
      <Row
        label="Price check"
        value={priceCheckText(gap)}
        valueStyle={
          gap <= -0.01 ? { color: colors.destructive } : gap <= -0.005 ? { color: colors.warning } : undefined
        }
      />
      <View style={{ alignItems: 'flex-end' }}>
        <CoinGeckoCredit />
      </View>
    </>
  )
}
