import { useInfiniteQuery } from '@tanstack/react-query'
import { Linking, Pressable, View } from 'react-native'

import { Hermes, type WalletHistoryItem } from './api'
import { amountText, usdText } from './format'
import { type, useTheme } from './theme'
import { Button, Logo, Plaque, SectionHead, Txt } from './ui'

// What the wallet did through Hermes, as on the website's Portfolio: deposits, splits, withdrawals, Reroutes, swaps,
// gifts and claims that reached the chain, newest first, each opening its transaction on Solscan. Hermes's record
// began on 14 Dec 2026, so nothing before it shows.

function when(at: string): string {
  const date = new Date(at)
  const today = new Date()
  const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  if (date.toDateString() === today.toDateString()) return `Today, ${time}`
  return `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`
}

function movedText(item: WalletHistoryItem): string {
  const side = (direction: 'in' | 'out', sign: string) =>
    item.moved
      .filter((entry) => entry.direction === direction && entry.symbol)
      .map((entry) => `${sign}${amountText(entry.amount, entry.symbol === 'SOL' ? 4 : 2)} ${entry.symbol}`)
      .join(', ')
  const text = [side('out', '−'), side('in', '+')].filter(Boolean).join(' → ')
  return text || `${amountText(item.amount, item.token === 'SOL' ? 4 : 2)} ${item.token}`
}

function title(item: WalletHistoryItem): string {
  if (item.from && item.route) return `${item.action} · ${item.from.name} → ${item.route.name}`
  return item.route ? `${item.action} · ${item.route.name}` : item.action
}

export function PortfolioHistory({ address }: { address: string }) {
  const { c } = useTheme()
  const history = useInfiniteQuery({
    queryKey: ['hermes', 'history', address],
    queryFn: ({ pageParam }) => Hermes.walletHistory(address, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page?.next ?? undefined,
  })
  const items = history.data?.pages.flatMap((page) => page?.items ?? []) ?? []

  return (
    <View style={{ gap: 12, marginTop: 8 }}>
      <SectionHead eyebrow="History" />
      <Plaque innerStyle={{ gap: 4 }}>
        <Txt muted style={type.micro}>
          Since 14 Dec 2026
        </Txt>
        {history.isLoading ? (
          <Txt muted style={type.small}>
            Loading…
          </Txt>
        ) : history.isError ? (
          <Txt muted style={type.small}>
            Your history didn’t load. Pull down to try again.
          </Txt>
        ) : items.length === 0 ? (
          <Txt muted style={type.small}>
            Nothing yet. Every deposit, withdrawal, Reroute and swap you make through Hermes shows here.
          </Txt>
        ) : (
          items.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="link"
              accessibilityHint="Opens the transaction on Solscan"
              onPress={() => void Linking.openURL(`https://solscan.io/tx/${item.signature}`)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 10,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              {item.route ? (
                <Logo routeId={item.route.id} size={36} />
              ) : (
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.secondary }} />
              )}
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Txt numberOfLines={1} style={{ ...type.body, fontWeight: '500' }}>
                  {title(item)}
                </Txt>
                <Txt muted numberOfLines={1} style={type.small}>
                  {movedText(item)}
                </Txt>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                <Txt style={{ ...type.small, color: item.state === 'failed' ? c.destructive : c.muted }}>
                  {item.state === 'failed' ? 'Failed' : item.usd !== null ? usdText(item.usd) : 'Landed'}
                </Txt>
                <Txt muted style={type.micro}>
                  {when(item.at)}
                </Txt>
              </View>
            </Pressable>
          ))
        )}
        {history.hasNextPage ? (
          <Button kind="soft" size={36} style={{ alignSelf: 'center' }} onPress={() => void history.fetchNextPage()}>
            {history.isFetchingNextPage ? 'Loading…' : 'Show more'}
          </Button>
        ) : null}
      </Plaque>
    </View>
  )
}
