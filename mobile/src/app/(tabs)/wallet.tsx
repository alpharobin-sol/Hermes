import { useQuery } from '@tanstack/react-query'
import type { Address } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { Linking, Pressable, StyleSheet, Switch, View } from 'react-native'

import {
  alertsOn,
  checkPeg,
  sendTestAlert,
  setWatched,
  turnAlertsOff,
  turnAlertsOn,
  watched,
} from '@/features/hermes/alerts'
import { Hermes, HERMES_SITE } from '@/features/hermes/api'
import { shortAddress } from '@/features/hermes/format'
import { errorText, isDeclined } from '@/features/hermes/solana'
import { colors, fonts, radius, type } from '@/features/hermes/theme'
import { Button, Card, Eyebrow, Heading, Notice, Screen, Txt } from '@/features/hermes/ui'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'

export default function WalletScreen() {
  const { account, connect, disconnect } = useMobileWallet()
  const [error, setError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)

  async function onConnect() {
    setError(null)
    setConnecting(true)
    try {
      await connect()
    } catch (e) {
      setError(isDeclined(e) ? 'You closed the wallet before connecting.' : errorText(e))
    } finally {
      setConnecting(false)
    }
  }

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Eyebrow>Hermes</Eyebrow>
        <Heading>Wallet</Heading>
      </View>

      {account ? (
        <Connected address={account.address} label={account.label} onDisconnect={() => void disconnect()} />
      ) : (
        <Card>
          <Txt style={{ fontFamily: fonts.semibold }}>No wallet connected</Txt>
          <Txt muted style={type.small}>
            Connect with Mobile Wallet Adapter: Seed Vault on Seeker, or Phantom, Solflare and Backpack.
          </Txt>
          <Button busy={connecting} onPress={() => void onConnect()}>
            Connect wallet
          </Button>
          {error ? <Notice>{error}</Notice> : null}
        </Card>
      )}

      <AlertSettings address={account?.address} />

      <Card>
        <Eyebrow>About</Eyebrow>
        <Txt muted style={type.small}>
          Hermes Peg Watch is part of Hermes, a guide to Solana yield. Hermes never holds your funds or your keys: it
          reads public data and builds transactions your wallet signs. Nothing here is a promise of a return.
        </Txt>
        <View style={{ gap: 8 }}>
          {[
            ['Open hermesagg.xyz', HERMES_SITE],
            ['Terms of service', `${HERMES_SITE}/docs/terms`],
            ['Privacy policy', `${HERMES_SITE}/docs/privacy`],
          ].map(([label, url]) => (
            <Pressable key={url} accessibilityRole="link" onPress={() => void Linking.openURL(url)}>
              <Txt style={{ ...type.small, textDecorationLine: 'underline' }}>{label}</Txt>
            </Pressable>
          ))}
        </View>
      </Card>
    </Screen>
  )
}

function Connected({ address, label, onDisconnect }: { address: Address; label?: string; onDisconnect: () => void }) {
  const domain = useGetPrimarySkrDomain(address)
  const genesis = useHasSeekerGenesisToken(address)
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
          <Txt muted style={type.small} numberOfLines={1}>
            {name ? shortAddress(address) : (label ?? 'Connected')}
          </Txt>
        </View>
      </View>
      {genesis.data ? (
        <View style={styles.badge}>
          <Txt style={{ ...type.micro, fontFamily: fonts.semibold, color: colors.foreground }}>
            Seeker Genesis holder
          </Txt>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button
            kind="soft"
            onPress={() => {
              void Clipboard.setStringAsync(address)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            {copied ? 'Copied' : 'Copy address'}
          </Button>
        </View>
        <View style={{ flex: 1 }}>
          <Button kind="frame" onPress={onDisconnect}>
            Disconnect
          </Button>
        </View>
      </View>
    </Card>
  )
}

function AlertSettings({ address }: { address?: Address }) {
  const [on, setOn] = useState(alertsOn)
  const [list, setList] = useState(watched)
  const [note, setNote] = useState<string | null>(null)
  const peg = useQuery({ queryKey: ['peg'], queryFn: Hermes.pegList })
  const portfolio = useQuery({
    queryKey: ['portfolio', address],
    queryFn: () => Hermes.portfolio(address!),
    enabled: Boolean(address),
  })
  const heldIds = (portfolio.data?.positions ?? [])
    .filter((p) => p.category === 'liquid-staking' && p.holding.amount > 0)
    .map((p) => p.routeId)
  const symbols = list
    .map((id) => peg.data?.tokens.find((t) => t.id === id)?.symbol)
    .filter((s): s is string => Boolean(s))

  async function onToggle(next: boolean) {
    setNote(null)
    if (!next) {
      await turnAlertsOff()
      setOn(false)
      return
    }
    const result = await turnAlertsOn()
    if (result === 'denied') {
      setNote('Notifications are off for Hermes. Turn them on in Android settings, then try again.')
      return
    }
    if (result === 'restricted') setNote('Android limits background checks for Hermes, so alerts may come late.')
    setOn(true)
    void checkPeg()
  }

  function watchHeld() {
    const next = [...new Set([...list, ...heldIds])]
    setWatched(next)
    setList(next)
  }

  async function onTest() {
    const token = peg.data?.tokens.find((t) => list.includes(t.id)) ?? peg.data?.tokens[0]
    if (!token) return
    const result = await turnAlertsOn()
    if (result === 'denied') {
      setNote('Notifications are off for Hermes. Turn them on in Android settings, then try again.')
      return
    }
    setOn(true)
    await sendTestAlert(token)
  }

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt style={{ fontFamily: fonts.semibold }}>Peg alerts</Txt>
          <Txt muted style={type.small}>
            Your phone checks about every 15 minutes and tells you when a token you watch sells 0.5% or more under its
            value.
          </Txt>
        </View>
        <Switch
          value={on}
          onValueChange={(next) => void onToggle(next)}
          trackColor={{ false: colors.gilt, true: colors.teal }}
          thumbColor={colors.foreground}
          accessibilityLabel="Peg alerts"
        />
      </View>
      <Txt muted style={type.small}>
        {symbols.length
          ? `Watching ${symbols.join(', ')}.`
          : 'Not watching any token yet. Turn on an alert from a token’s page.'}
      </Txt>
      {heldIds.some((id) => !list.includes(id)) ? (
        <Button kind="soft" onPress={watchHeld}>
          Watch the tokens I hold
        </Button>
      ) : null}
      <Button kind="frame" onPress={() => void onTest()} disabled={!peg.data}>
        Send a test alert
      </Button>
      {note ? <Notice>{note}</Notice> : null}
      <Txt muted style={type.micro}>
        Your watch list stays on this phone. Hermes never learns it.
      </Txt>
    </Card>
  )
}

const styles = StyleSheet.create({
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
