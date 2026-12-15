import { Linking, Text, View } from 'react-native'

import { LineChart } from './line-chart'
import { SubHead, signedPercent } from './route-facts'
import type { WhoHolds as Holders } from './route-data'
import { fonts, tabular, type, useTheme } from './theme'
import { LabelCaps, Txt } from './ui'

// Who holds a staking token, as on the website (frontend/components/app/who-holds.tsx): the largest 10 with CoinGecko's
// names for them, how much of the supply they keep, and how much sits in accounts no key controls (a pool, a vault, a
// lending reserve), which only their programs can move. Hermes reads each holder's account on chain to tell a program
// from a wallet. The holder count's last 30 days sit above them. Shown when CoinGecko's top holders answer.

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`
const pct = (share: number) => `${(share * 100).toFixed(share < 0.001 ? 3 : 2)}%`

const KIND = { program: 'Program', wallet: 'Wallet' } as const

export function WhoHolds({ holders, symbol }: { holders: Holders; symbol: string }) {
  const { c } = useTheme()
  const top = holders.top
  if (!top?.length) return null
  const kept = top.reduce((sum, row) => sum + (row.share ?? 0), 0)
  const trend = holders.trend && holders.trend.points.length >= 5 ? holders.trend : null

  return (
    <View style={{ gap: 16 }}>
      <SubHead
        line={`${holders.count.toLocaleString('en-US')} wallets hold ${symbol}${trend ? `, ${signedPercent(trend.change)} in ${trend.days} days` : ''}. The largest ${top.length} keep ${pct(kept)}${
          holders.programShare != null && holders.programShare > 0
            ? `, ${pct(holders.programShare)} of it in accounts no key controls: pools, vaults and lending reserves, which only their programs can move`
            : ''
        }.`}
      >
        {`Who holds ${symbol}`}
      </SubHead>
      {trend ? (
        <LineChart
          points={trend.points.map((p) => ({ at: p.at, value: p.count }))}
          format={(v) => `${Math.round(v).toLocaleString('en-US')} holders`}
          axisFormat={(v) => (v >= 10_000 ? `${+(v / 1000).toFixed(1)}K` : Math.round(v).toLocaleString('en-US'))}
          label={`${symbol} holders each day over ${trend.days} days`}
          when={day}
        />
      ) : null}
      <View accessibilityLabel={`The largest ${top.length} holders of ${symbol}`}>
        <View style={{ flexDirection: 'row', gap: 12, paddingBottom: 8 }}>
          <LabelCaps style={{ flex: 1 }}>Holder</LabelCaps>
          <LabelCaps style={{ width: 64 }}>Kind</LabelCaps>
          <LabelCaps style={{ width: 60, textAlign: 'right' }}>Share</LabelCaps>
        </View>
        {top.map((row) => (
          <View
            key={`${row.rank}-${row.owner}`}
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 12,
              paddingVertical: 8,
              borderTopWidth: 1,
              borderColor: c.hairline,
            }}
          >
            <Txt style={[{ ...type.small, flex: 1 }, tabular]}>
              <Txt muted style={[type.small, tabular]}>{`${row.rank}  `}</Txt>
              <Text
                accessibilityRole="link"
                accessibilityLabel={`${row.name ?? row.owner} on Solscan`}
                onPress={() => void Linking.openURL(`https://solscan.io/account/${row.owner}`)}
                style={{
                  fontFamily: fonts.regular,
                  ...type.small,
                  color: c.foreground,
                  textDecorationLine: 'underline',
                  textDecorationColor: c.hairline,
                }}
              >
                {row.name ?? short(row.owner)}
              </Text>
            </Txt>
            <Txt muted style={{ ...type.small, width: 64 }}>
              {row.kind ? KIND[row.kind] : '—'}
            </Txt>
            <Txt style={[{ ...type.small, fontFamily: fonts.medium, width: 60, textAlign: 'right' }, tabular]}>
              {row.share != null ? pct(row.share) : '—'}
            </Txt>
          </View>
        ))}
      </View>
      <Txt muted style={type.micro}>
        Names from CoinGecko. A program account has no private key, so it is a pool, a vault or a protocol, not a
        person. A wallet has a key: a person, a fund or an exchange.
      </Txt>
    </View>
  )
}
