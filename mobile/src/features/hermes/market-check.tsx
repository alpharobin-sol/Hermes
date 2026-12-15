import { useQuery } from '@tanstack/react-query'
import { View } from 'react-native'

import { Hermes, type MarketAuthority, type MarketCheck, type MarketPrice, type Route, type TokenControl } from './api'
import { Credits, FactTiles, type MarketFact } from './route-facts'
import { fonts, radius, tabular, type, useTheme } from './theme'
import { CoinGeckoCredit, LabelCaps, Loading, Plaque, Row, SectionHead, Txt } from './ui'

// The Market check on the phone, the same as the site's (frontend/components/app/market-check.tsx and the route page's
// Market check section): who can mint or freeze a route's tokens (Hermes's read of each mint account beside
// GeckoTerminal's flags), how much sits in a staking token's trading pools, where it trades and how deep (CoinGecko),
// and the price check before a swap.

const usdText = (value: number) =>
  value >= 1e9
    ? `$${(value / 1e9).toFixed(2)}B`
    : value >= 1e6
      ? `$${(value / 1e6).toFixed(2)}M`
      : value >= 1e4
        ? `$${Math.round(value / 1e3)}K`
        : `$${Math.round(value).toLocaleString('en-US')}`

const solText = (value: number) => `${Math.round(value).toLocaleString('en-US')} SOL`

// Who can mint a token, in words, from Hermes's read of its mint account, GeckoTerminal's flag where the chain
// couldn't be read
function mintFact(token: TokenControl, protocol: string): MarketFact | null {
  const label = `Who can mint ${token.symbol}`
  const a = token.mintAuthority
  if (a.chain === 'program') {
    return a.stakePool
      ? {
          label,
          value: 'Its stake pool',
          note: `Only ${protocol}’s stake pool can mint it, when SOL comes in: its mint authority is the pool’s own program address, which no key can sign for`,
        }
      : {
          label,
          value: 'A program',
          note: `Only ${protocol}’s program can mint it: its mint authority is a program address, which no key can sign for`,
        }
  }
  if (a.chain === 'key') {
    return token.issuer
      ? {
          label,
          value: token.issuer,
          note: `A key held by its issuer. ${token.issuer} mints ${token.symbol} as dollars come in`,
        }
      : { label, value: 'A key', note: `Whoever holds this key can mint more ${token.symbol}`, tone: 'warning' }
  }
  if (a.chain === 'none') return { label, value: 'No one', note: 'It has no mint authority, so its supply is fixed' }
  return fromCoinGecko(label, a, 'mint more')
}

function freezeFact(token: TokenControl): MarketFact | null {
  const label = `Who can freeze ${token.symbol}`
  const a = token.freezeAuthority
  if (a.chain === 'none')
    return {
      label,
      value: 'No one',
      note: `It has no freeze authority: no one can lock the ${token.symbol} in your wallet`,
    }
  if (a.chain === 'key') {
    return token.issuer
      ? {
          label,
          value: token.issuer,
          note: `A key held by ${token.issuer} can freeze any ${token.symbol} account. Stablecoin issuers keep this power`,
        }
      : { label, value: 'A key', note: `Whoever holds this key can freeze holders’ ${token.symbol}`, tone: 'warning' }
  }
  if (a.chain === 'program')
    return { label, value: 'A program', note: 'A program address holds it, which no key can sign for' }
  return fromCoinGecko(label, a, 'freeze accounts')
}

function fromCoinGecko(label: string, a: MarketAuthority, what: string): MarketFact | null {
  if (a.coingecko === 'no')
    return { label, value: 'No one', note: 'GeckoTerminal finds no authority. Hermes couldn’t read the chain just now' }
  if (a.coingecko === 'yes')
    return {
      label,
      value: 'Someone',
      note: `GeckoTerminal finds an authority that can ${what}. Hermes couldn’t read the chain just now`,
    }
  return null
}

// Who controls the tokens a route takes in and gives back, and how much sits in a staking token's trading pools
export function controlFacts(check: MarketCheck, protocol: string): MarketFact[] {
  const facts: MarketFact[] = []
  for (const token of check.tokens) {
    const mint = mintFact(token, protocol)
    const freeze = freezeFact(token)
    if (mint) facts.push(mint)
    if (freeze) facts.push(freeze)
    if (token.honeypot) {
      facts.push({
        label: `Can ${token.symbol} be sold`,
        value: 'Flagged',
        note: 'GeckoTerminal flags it as a token that can’t be sold back',
        tone: 'critical',
      })
    }
  }
  const liquidity = check.liquidity
  if (liquidity) {
    const drain = liquidity.drain
    const hours = drain ? Math.max(1, Math.round((Date.now() - Date.parse(drain.highAt)) / 3_600_000)) : 0
    facts.push({
      label: 'In its trading pools',
      value: solText(liquidity.nowSol),
      note: drain
        ? `Down ${Math.round(drain.drop * 100)}% from ${solText(drain.highSol)} ${hours} ${hours === 1 ? 'hour' : 'hours'} ago: selling costs more until it comes back`
        : `In ${liquidity.pools} ${liquidity.pools === 1 ? 'pool' : 'pools'} against SOL and dollars. Hermes alerts when this falls 35% in a day`,
      tone: drain ? 'critical' : undefined,
    })
  }
  return facts
}

type Venues = NonNullable<MarketCheck['venues']>

export function venuesSummary(venues: Venues, symbol: string): string {
  const { total } = venues
  const markets = total.exchanges + total.onchain
  const where =
    total.exchanges && total.onchain
      ? `${total.exchanges} on exchanges and ${total.onchain} onchain`
      : total.exchanges
        ? total.exchanges === 1
          ? 'on one exchange'
          : 'all on exchanges'
        : 'all onchain'
  return `About ${usdText(total.sellTo2pctUsd)} of selling moves ${symbol}’s price 2% across ${markets} ${markets === 1 ? 'market' : 'markets'}, ${where}. ${usdText(total.volume24hUsd)} traded in the last 24 hours.`
}

// "USDC", "USDC and jlUSDC": the tokens a route's check covers, for its title
export function checkedSymbols(check: MarketCheck): string {
  const symbols = [...new Set(check.tokens.map((token) => token.symbol))]
  return symbols.length > 1
    ? `${symbols.slice(0, -1).join(', ')} and ${symbols[symbols.length - 1]}`
    : (symbols[0] ?? 'the tokens')
}

// Where a staking token trades: each market's 24-hour volume and the selling that moves its price 2% (CoinGecko)
function VenuesTable({ venues, symbol }: { venues: Venues; symbol: string }) {
  const { c } = useTheme()
  return (
    <View style={{ gap: 8 }}>
      <View
        accessibilityLabel={`Where ${symbol} trades, with each market's volume over 24 hours and the selling that moves its price 2%`}
        style={{ backgroundColor: c.plate, borderRadius: radius.field, paddingHorizontal: 16, paddingVertical: 12 }}
      >
        <View style={{ flexDirection: 'row', gap: 12, paddingBottom: 4 }}>
          <LabelCaps style={{ flex: 1 }}>Market</LabelCaps>
          <LabelCaps style={{ width: 56, textAlign: 'right' }}>24h</LabelCaps>
          <LabelCaps style={{ width: 60, textAlign: 'right' }}>To −2%</LabelCaps>
        </View>
        {venues.list.map((venue) => (
          <View
            key={venue.name}
            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 6 }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt style={{ ...type.small, fontFamily: fonts.medium }}>{venue.name}</Txt>
              <Txt muted style={type.micro}>
                {`${venue.onchain ? 'Onchain' : 'Exchange'} · ${venue.pairs.slice(0, 2).join(', ')}${venue.pairs.length > 2 ? ` +${venue.pairs.length - 2}` : ''}`}
              </Txt>
            </View>
            <Txt style={[{ ...type.small, width: 56, textAlign: 'right' }, tabular]}>{usdText(venue.volume24hUsd)}</Txt>
            <Txt style={[{ ...type.small, width: 60, textAlign: 'right' }, tabular]}>
              {venue.sellTo2pctUsd !== null ? usdText(venue.sellTo2pctUsd) : '—'}
            </Txt>
          </View>
        ))}
      </View>
      <Txt muted style={type.micro}>
        {`To −2% is the selling that moves each market’s price 2% down, from CoinGecko. An exchange needs a deposit there first. Hermes exits through Jupiter, onchain${venues.more > 0 ? `. ${venues.more} smaller ${venues.more === 1 ? 'market' : 'markets'} not shown` : ''}.`}
      </Txt>
    </View>
  )
}

// The route page's Market check section: who controls the route's tokens and, for a staking token, where it trades.
// Left out when the API can't read it.
export function MarketCheckCard({ route }: { route: Route }) {
  const query = useQuery({
    queryKey: ['market-check', route.id],
    queryFn: () => Hermes.marketCheck(route.id),
    staleTime: 5 * 60_000,
  })
  const check = query.data
  const facts = check ? controlFacts(check, route.name) : []
  const symbol = route.receipt ?? route.token
  const staking = route.category === 'liquid-staking'
  if (query.isError || (check && facts.length === 0 && !check.venues)) return null

  return (
    <View style={{ gap: 16 }}>
      <SectionHead
        eyebrow="Market check"
        title={
          staking
            ? `Who controls ${symbol}, and where it trades`
            : `Who controls ${check ? checkedSymbols(check) : route.token}`
        }
        line={
          staking
            ? `Whether anyone can mint more ${symbol} or freeze yours, and how much selling each market takes before its price falls 2%.`
            : `Whether anyone can mint more ${check ? checkedSymbols(check) : route.token} or freeze yours.`
        }
      />
      <Plaque>
        <Txt muted style={type.small}>
          Hermes reads each token’s mint account on chain beside GeckoTerminal’s flags. Before you sign any swap, Hermes
          also checks what you get against CoinGecko’s prices.
        </Txt>
        {query.isLoading ? <Loading /> : null}
        {facts.length > 0 ? <FactTiles facts={facts} /> : null}
        {check?.venues ? (
          <>
            <Txt muted style={type.small}>
              {venuesSummary(check.venues, symbol)}
            </Txt>
            <VenuesTable venues={check.venues} symbol={symbol} />
          </>
        ) : null}
        {check && !check.venues && check.venuesNote && staking ? (
          <Txt muted style={type.small}>
            {check.venuesNote}
          </Txt>
        ) : null}
        {check ? (
          <Credits
            coingecko={check.attribution}
            geckoterminal={check.onchainAttribution}
            tail="Mint and freeze authorities read on chain by Hermes"
          />
        ) : null}
      </Plaque>
    </View>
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
  if (gap > -0.005 && gap < 0.005) return `Within ${Math.max(0.01, pct).toFixed(2)}% of the market price`
  return `${pct.toFixed(2)}% ${gap < 0 ? 'under' : 'over'} the market price`
}

/**
 * "Price check   Within 0.08% of the market price": what lands against what leaves, at CoinGecko's prices, with
 * "Data powered by" and CoinGecko's logo under it. Left out when either
 * token has no live price.
 */
export function PriceCheckRow({ from, to }: { from: PriceSide | null; to: PriceSide | null }) {
  const { c } = useTheme()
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
        valueStyle={gap <= -0.01 ? { color: c.destructive } : gap <= -0.005 ? { color: c.warning } : undefined}
      />
      <View style={{ alignItems: 'flex-end' }}>
        <CoinGeckoCredit />
      </View>
    </>
  )
}
