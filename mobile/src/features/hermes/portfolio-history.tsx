import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Image, Linking, Pressable, View } from 'react-native'

import { HERMES_API, type WalletHistoryItem } from './api'
import { storedPass } from './history-pass'
import { amountText, usdText } from './format'
import { type, useTheme } from './theme'
import { Button, Logo, Plaque, SectionHead, Segmented, TokenMark, Txt } from './ui'

// Every successful transaction of the connected wallet, as on the website's Portfolio: read from the chain, newest
// first, each opening on Solscan; Hermes's own ones carry their route and Hermes's tag. Spam airdrops are left out.
//
// Open to the connected wallet, like a block explorer: it shows only what the chain shows, and the API lets one visitor
// read only a few wallets an hour (backend/src/api/portfolio.ts).

type Shown = 'hermes' | 'all'

async function page(address: string, view: Shown, before?: string) {
  // A pass from a sign-in or a transaction made here keeps this wallet out of the per-visitor limit
  const pass = storedPass(address)
  const res = await fetch(
    `${HERMES_API}/api/portfolio/${address}/history?view=${view}${before ? `&before=${before}` : ''}`,
    {
      headers: { accept: 'application/json', ...(pass ? { 'x-history-pass': pass } : {}) },
    },
  )
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.success) throw new Error(json?.error ?? 'Your history didn’t load. Pull down to try again.')
  return json.history as { items: WalletHistoryItem[]; next: string | null } | null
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

type Entry = WalletHistoryItem['moved'][number]
const OWN = new Set(['SOL', 'USDC', 'JupUSD'])

// What moved, without the network fee and account rent (SOL under 0.01 beside another token)
function shown(item: WalletHistoryItem): Entry[] {
  return item.moved.filter(
    (entry) => !(entry.symbol === 'SOL' && entry.amount < 0.01 && item.moved.some((other) => other.symbol !== 'SOL')),
  )
}

function TokenIcon({ entry, routeId, size }: { entry: Entry; routeId?: string; size: number }) {
  const { c } = useTheme()
  const [broken, setBroken] = useState(false)
  if (entry.symbol && OWN.has(entry.symbol)) return <TokenMark token={entry.symbol} size={size} />
  if (entry.icon && !broken)
    return (
      <Image
        source={{ uri: entry.icon }}
        onError={() => setBroken(true)}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.secondary }}
      />
    )
  // A route's own receipt token with no icon wears its protocol's logo
  if (routeId) return <Logo routeId={routeId} size={size} />
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: c.secondary,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Txt muted style={{ ...type.micro, fontWeight: '600' }}>
        {(entry.symbol ?? entry.mint).slice(0, 2)}
      </Txt>
    </View>
  )
}

// After Jupiter's and Phantom's activity lists: a swap is the two tokens overlapping, what left behind what arrived;
// a Hermes route wears its protocol's logo as a badge on the token
function RowIcon({ item }: { item: WalletHistoryItem }) {
  const { c } = useTheme()
  const moved = shown(item)
  const out = moved.find((entry) => entry.direction === 'out')
  const into = moved.find((entry) => entry.direction === 'in')
  const main = into ?? out
  const routeId = item.route?.id
  if (out && into)
    return (
      <View style={{ width: 40, height: 40 }}>
        <View style={{ position: 'absolute', top: 0, left: 0 }}>
          <TokenIcon entry={out} routeId={routeId} size={24} />
        </View>
        <View
          style={{ position: 'absolute', right: 0, bottom: 0, borderRadius: 16, borderWidth: 2, borderColor: c.card }}
        >
          <TokenIcon entry={into} routeId={routeId} size={26} />
        </View>
      </View>
    )
  return (
    <View style={{ width: 40, height: 40 }}>
      {main ? (
        <TokenIcon entry={main} routeId={routeId} size={40} />
      ) : (
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.secondary }} />
      )}
      {routeId && main && (OWN.has(main.symbol ?? '') || main.icon) ? (
        <View
          style={{ position: 'absolute', right: -2, bottom: -2, borderRadius: 10, borderWidth: 2, borderColor: c.card }}
        >
          <Logo routeId={routeId} size={16} />
        </View>
      ) : null}
    </View>
  )
}

function dayLabel(at: string): string {
  const date = new Date(at)
  const today = new Date()
  const yesterday = new Date(today.getTime() - 86_400_000)
  if (date.toDateString() === today.toDateString()) return 'Today'
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  const sameYear = date.getFullYear() === today.getFullYear()
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

export function PortfolioHistory({ address }: { address: string }) {
  // What you did in Hermes first; All adds every other transaction of the wallet
  const [view, setView] = useState<Shown>('hermes')
  const history = useInfiniteQuery({
    queryKey: ['hermes', 'history', address, view],
    queryFn: ({ pageParam }) => page(address, view, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page?.next ?? undefined,
  })
  const items = history.data?.pages.flatMap((entry) => entry?.items ?? []) ?? []

  return (
    <View style={{ gap: 12, marginTop: 8 }}>
      <SectionHead eyebrow="History" />
      <Plaque innerStyle={{ gap: 4 }}>
        <Segmented
          options={[
            { value: 'hermes', label: 'In Hermes' },
            { value: 'all', label: 'All' },
          ]}
          value={view}
          onChange={setView}
          label="Which transactions"
          size={32}
        />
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
            {view === 'hermes'
              ? 'Nothing yet. Every deposit, withdrawal, Reroute and swap you make in Hermes shows here.'
              : 'Nothing yet. Every transaction this wallet makes shows here.'}
          </Txt>
        ) : (
          items.map((item, index) => {
            const moved = shown(item)
            const into = moved.filter((entry) => entry.direction === 'in')
            const out = moved.filter((entry) => entry.direction === 'out')
            const day = dayLabel(item.at)
            const newDay = index === 0 || dayLabel(items[index - 1].at) !== day
            const time = new Date(item.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
            const detail = item.from && item.route ? `${item.from.name} → ${item.route.name}` : item.route?.name
            const pair =
              out.length && into.length ? `${out[0].symbol ?? 'Token'} → ${into[0].symbol ?? 'Token'}` : undefined
            return (
              <View key={item.id}>
                {newDay ? (
                  <Txt
                    muted
                    style={{ ...type.micro, fontWeight: '600', letterSpacing: 0.66, marginTop: index ? 12 : 0 }}
                  >
                    {day.toUpperCase()}
                  </Txt>
                ) : null}
                <Pressable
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
                  <RowIcon item={item} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Txt numberOfLines={1} style={{ ...type.body, fontWeight: '500', flexShrink: 1 }}>
                        {item.action}
                      </Txt>
                      {item.viaHermes && view === 'all' ? (
                        <Txt muted style={type.micro}>
                          Hermes
                        </Txt>
                      ) : null}
                    </View>
                    <Txt muted numberOfLines={1} style={type.small}>
                      {[detail ?? pair, time].filter(Boolean).join(' · ')}
                    </Txt>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    {into.length ? (
                      <Txt style={{ ...type.body, fontWeight: '500' }}>
                        {into.map((entry) => `+${moveText(entry)}`).join(', ')}
                      </Txt>
                    ) : null}
                    {out.length ? (
                      <Txt muted={!!into.length} style={into.length ? type.small : { ...type.body, fontWeight: '500' }}>
                        {out.map((entry) => `−${moveText(entry)}`).join(', ')}
                      </Txt>
                    ) : null}
                    {!into.length && !out.length ? (
                      <Txt muted style={type.small}>
                        Solscan ↗
                      </Txt>
                    ) : item.usd !== null && !(into.length && out.length) ? (
                      <Txt muted style={type.small}>
                        {usdText(item.usd)}
                      </Txt>
                    ) : null}
                  </View>
                </Pressable>
              </View>
            )
          })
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
