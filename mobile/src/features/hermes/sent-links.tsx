import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { View } from 'react-native'

import { Hermes } from './api'
import {
  ClaimError,
  claimErrorText,
  claimUrl,
  Claims,
  forgetLink,
  onSentLinks,
  sendFromLink,
  sentLinks,
  updateLink,
  walletFromSecret,
  type SentLink,
} from './claim-links'
import { exact } from './positions'
import { decodeTransaction } from './solana'
import { fonts, radius, tabular, type, useTheme } from './theme'
import { Button, Logo, SectionHead, Txt } from './ui'

// The claim links this phone made (claim-links.ts), with what each still holds, read from the chain. A link nobody has
// claimed can be copied again or taken back into the connected wallet: the same claim, to the sender. As the website's
// Sent links (frontend/components/app/sent-links.tsx).

type State = 'waiting' | 'claimed' | 'unsent' | 'unknown'

export function SentLinks({ onChanged }: { onChanged?: () => void }) {
  const { c } = useTheme()
  const { account, signTransaction } = useMobileWallet()
  const [links, setLinks] = useState<SentLink[]>(() => sentLinks())
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => onSentLinks(() => setLinks(sentLinks())), [])

  // What each link still holds, read again whenever the list changes
  const open = links.filter((l) => !l.settledAt)
  const read = useQuery({
    queryKey: ['sent-links', open.map((l) => l.link + (l.signature ?? '')).join(',')],
    enabled: open.length > 0,
    // While any link reads Checking, read again every 5 seconds
    refetchInterval: (q) => (Object.values(q.state.data ?? {}).includes('unknown') || !q.state.data ? 5000 : false),
    queryFn: async () => {
      const next: Record<string, State> = {}
      await Promise.all(
        open.map(async (l) => {
          try {
            const contents = await Claims.contents(l.link)
            // A link sent in the last 2 minutes may not show on the RPC yet: Checking, read again, never Claimed
            const fresh = Date.now() - l.createdAt < 120_000
            next[l.link] =
              contents.status === 'ready' ? 'waiting' : fresh ? 'unknown' : l.signature ? 'claimed' : 'unsent'
            if (contents.status === 'empty' && l.signature && !fresh) updateLink(l.link, { settledAt: Date.now() })
          } catch {
            next[l.link] = 'unknown'
          }
        }),
      )
      return next
    },
  })
  const stateOf = (l: SentLink): State => (l.settledAt ? 'claimed' : (read.data?.[l.link] ?? 'unknown'))

  if (links.length === 0) return null

  async function copy(l: SentLink) {
    await Clipboard.setStringAsync(l.url ?? claimUrl(l.secret))
    setCopied(l.link)
    setTimeout(() => setCopied(null), 2000)
  }

  async function takeBack(l: SentLink) {
    if (!account) return
    setBusy(l.link)
    setError(null)
    try {
      const wallet = await walletFromSecret(l.secret)
      if (!wallet) throw new ClaimError('This link’s key couldn’t be read on this phone.')
      const built = await Claims.build({ link: l.link, recipient: account.address, reclaim: true })
      const sent = await sendFromLink(decodeTransaction(built.transaction), wallet, signTransaction, built)
      Hermes.reportUsage(built.usageId, sent.signature)
      if (sent.failed) throw new ClaimError('Taking it back failed on chain. It is still in the link.')
      updateLink(l.link, { settledAt: Date.now() })
      onChanged?.()
    } catch (err) {
      setError(claimErrorText(err, 'Nothing moved, and the gift is still in the link.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <View style={{ gap: 12, marginTop: 8 }}>
      <SectionHead eyebrow="Sent links" />
      {links.map((l) => {
        const state = stateOf(l)
        return (
          <View key={l.link} style={{ backgroundColor: c.card, borderRadius: radius.row + 4, padding: 12, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Logo routeId={l.routeId} size={36} />
              <View style={{ flex: 1, gap: 2 }}>
                <Txt style={[{ fontFamily: fonts.semibold }, tabular]} numberOfLines={1}>
                  {`${exact(l.amount)} ${l.symbol}`}
                </Txt>
                <Txt muted style={type.micro} numberOfLines={1}>
                  {`${state === 'waiting' ? 'Waiting to be claimed' : state === 'claimed' ? 'Claimed' : state === 'unsent' ? 'Not sent' : 'Checking'} · ${new Date(
                    l.createdAt,
                  ).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                  })}${l.question ? ' · With a question' : ''}`}
                </Txt>
              </View>
              {state === 'claimed' || state === 'unsent' ? (
                <Button kind="soft" size={32} onPress={() => forgetLink(l.link)}>
                  Remove
                </Button>
              ) : null}
            </View>
            {state === 'waiting' ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  kind="soft"
                  size={36}
                  icon={copied === l.link ? 'checkmark' : 'copy-outline'}
                  style={{ flex: 1 }}
                  onPress={() => void copy(l)}
                >
                  {copied === l.link ? 'Copied' : 'Copy link'}
                </Button>
                <Button
                  kind="soft"
                  size={36}
                  style={{ flex: 1 }}
                  busy={busy === l.link}
                  disabled={!account || busy !== null}
                  onPress={() => void takeBack(l)}
                >
                  Take back
                </Button>
              </View>
            ) : null}
          </View>
        )
      })}
      {error ? <Txt style={{ ...type.small, color: c.destructive }}>{error}</Txt> : null}
      <Txt muted style={{ ...type.micro, paddingHorizontal: 4 }}>
        Kept on this phone only. Uninstalling the app deletes these links, and a link no one has can then never be
        claimed: copy each one somewhere safe or take it back first.
      </Txt>
    </View>
  )
}
