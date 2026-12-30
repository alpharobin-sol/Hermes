import { getBase58Decoder } from '@solana/kit'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useState } from 'react'
import { Linking, Pressable, View } from 'react-native'
import { createMMKV } from 'react-native-mmkv'

import { HERMES_API, type WalletHistoryItem } from './api'
import { amountText, usdText } from './format'
import { type, useTheme } from './theme'
import { Button, Logo, Plaque, SectionHead, Txt } from './ui'

// What the wallet did through Hermes, as on the website's Portfolio: deposits, splits, withdrawals, Reroutes, swaps,
// gifts and claims that reached the chain, newest first, each opening its transaction on Solscan. Hermes's record
// began on 14 Dec 2026, so nothing before it shows.
//
// Only the wallet's owner sees it: the wallet signs a short text once (no transaction, no fee), Hermes checks it and
// hands back a pass for 7 days, kept on this phone. Without it the API shows nothing.

const storage = createMMKV({ id: 'hermes' })
const passKey = (address: string) => `history.pass.${address}`

function storedPass(address: string): string | null {
  try {
    const raw = storage.getString(passKey(address))
    if (!raw) return null
    const { pass, expires } = JSON.parse(raw)
    return typeof pass === 'string' && Date.parse(expires) > Date.now() ? pass : null
  } catch {
    return null
  }
}

class SignRequired extends Error {}

async function page(address: string, pass: string, before?: string) {
  const res = await fetch(`${HERMES_API}/api/portfolio/${address}/history${before ? `?before=${before}` : ''}`, {
    headers: { accept: 'application/json', 'x-history-pass': pass },
  })
  if (res.status === 401) {
    storage.remove(passKey(address))
    throw new SignRequired()
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.success) throw new Error(json?.error ?? "Your history didn't load.")
  return json.history as { items: WalletHistoryItem[]; next: string | null } | null
}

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
  const { signMessage } = useMobileWallet()
  const [pass, setPass] = useState<string | null>(() => storedPass(address))
  const [signing, setSigning] = useState(false)
  const [signError, setSignError] = useState<string | null>(null)
  const history = useInfiniteQuery({
    queryKey: ['hermes', 'history', address, pass],
    enabled: !!pass,
    retry: (count, error) => !(error instanceof SignRequired) && count < 2,
    queryFn: async ({ pageParam }) => {
      try {
        return await page(address, pass!, pageParam)
      } catch (error) {
        if (error instanceof SignRequired) setPass(null)
        throw error
      }
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page?.next ?? undefined,
  })
  const items = history.data?.pages.flatMap((entry) => entry?.items ?? []) ?? []

  const sign = async () => {
    setSigning(true)
    setSignError(null)
    try {
      const message = `Hermes: show my history\nWallet: ${address}\nIssued: ${new Date().toISOString()}`
      const signed = await signMessage(new TextEncoder().encode(message))
      const res = await fetch(`${HERMES_API}/api/portfolio/${address}/history/pass`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ message, signature: getBase58Decoder().decode(signed) }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.pass) throw new Error(json?.error ?? "Hermes couldn't check the signature. Try again.")
      storage.set(passKey(address), JSON.stringify({ pass: json.pass, expires: json.expires }))
      setPass(json.pass)
    } catch (error) {
      const text = error instanceof Error ? error.message : ''
      setSignError(
        /reject|declin|denied|cancel/i.test(text)
          ? 'You declined in your wallet. Nothing was shared.'
          : text || 'Signing didn’t finish. Try again.',
      )
    } finally {
      setSigning(false)
    }
  }

  return (
    <View style={{ gap: 12, marginTop: 8 }}>
      <SectionHead eyebrow="History" />
      <Plaque innerStyle={{ gap: 4 }}>
        <Txt muted style={type.micro}>
          Since 14 Dec 2026
        </Txt>
        {!pass ? (
          <View style={{ gap: 10 }}>
            <Txt muted style={type.small}>
              Only you can see your history. Sign a short message with your wallet to show it. It’s not a transaction:
              nothing moves and there’s no fee.
            </Txt>
            <Button kind="soft" size={36} style={{ alignSelf: 'flex-start' }} onPress={() => void sign()}>
              {signing ? 'Waiting for your wallet…' : 'Sign to see your history'}
            </Button>
            {signError ? <Txt style={{ ...type.small, color: c.destructive }}>{signError}</Txt> : null}
          </View>
        ) : history.isLoading ? (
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
