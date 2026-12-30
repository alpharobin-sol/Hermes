import { useInfiniteQuery } from '@tanstack/react-query'
import { Linking, Pressable, View } from 'react-native'

import { HERMES_API, type WalletHistoryItem } from './api'
import { storedPass } from './history-pass'
import { amountText, usdText } from './format'
import { type, useTheme } from './theme'
import { Button, Logo, Plaque, SectionHead, Txt } from './ui'

// Every successful transaction of the connected wallet, as on the website's Portfolio: read from the chain, newest
// first, each opening on Solscan; Hermes's own ones carry their route and Hermes's tag. Spam airdrops are left out.
//
// Open to the connected wallet, like a block explorer: it shows only what the chain shows, and the API lets one visitor
// read only a few wallets an hour (backend/src/api/portfolio.ts).

async function page(address: string, before?: string) {
  // A pass from a sign-in or a transaction made here keeps this wallet out of the per-visitor limit
  const pass = storedPass(address)
  const res = await fetch(`${HERMES_API}/api/portfolio/${address}/history${before ? `?before=${before}` : ''}`, {
    headers: { accept: 'application/json', ...(pass ? { 'x-history-pass': pass } : {}) },
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.success) throw new Error(json?.error ?? 'Your history didn’t load. Pull down to try again.')
  return json.history as { items: WalletHistoryItem[]; next: string | null } | null
}

function when(at: string): string {
  const date = new Date(at)
  const today = new Date()
  const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  if (date.toDateString() === today.toDateString()) return `Today, ${time}`
  return `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`
}

// Enough digits to read a small amount (0.00042 USDC); a token Jupiter doesn't verify shows as its shortened mint
function moveText(entry: WalletHistoryItem['moved'][number]): string {
  const symbol = entry.symbol ?? `${entry.mint.slice(0, 4)}…${entry.mint.slice(-4)}`
  const digits = entry.symbol === 'SOL' ? 4 : 2
  const text =
    entry.amount > 0 && entry.amount < 10 ** -digits
      ? entry.amount.toLocaleString(undefined, { maximumSignificantDigits: 3 })
      : amountText(entry.amount, digits)
  return `${text} ${symbol}`
}

function movedText(item: WalletHistoryItem): string {
  const side = (direction: 'in' | 'out', sign: string) =>
    item.moved
      .filter((entry) => entry.direction === direction)
      .map((entry) => `${sign}${moveText(entry)}`)
      .join(', ')
  return [side('out', '−'), side('in', '+')].filter(Boolean).join(' → ') || 'Open on Solscan to see it'
}

function title(item: WalletHistoryItem): string {
  if (item.from && item.route) return `${item.action} · ${item.from.name} → ${item.route.name}`
  return item.route ? `${item.action} · ${item.route.name}` : item.action
}

export function PortfolioHistory({ address }: { address: string }) {
  const { c } = useTheme()
  const history = useInfiniteQuery({
    queryKey: ['hermes', 'history', address],
    queryFn: ({ pageParam }) => page(address, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page?.next ?? undefined,
  })
  const items = history.data?.pages.flatMap((entry) => entry?.items ?? []) ?? []

  return (
    <View style={{ gap: 12, marginTop: 8 }}>
      <SectionHead eyebrow="History" />
      <Plaque innerStyle={{ gap: 4 }}>
        {history.isLoading ? (
          <Txt muted style={type.small}>
            Loading…
          </Txt>
        ) : history.isError ? (
          <Txt muted style={type.small}>
            {history.error instanceof Error
              ? history.error.message
              : 'Your history didn’t load. Pull down to try again.'}
          </Txt>
        ) : items.length === 0 ? (
          <Txt muted style={type.small}>
            Nothing yet. Every transaction this wallet makes shows here.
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
                {item.viaHermes ? (
                  <Txt muted style={type.micro}>
                    {item.usd !== null ? `${usdText(item.usd)} · Hermes` : 'Hermes'}
                  </Txt>
                ) : null}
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
