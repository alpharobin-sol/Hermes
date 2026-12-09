import Constants from 'expo-constants'
import { useState } from 'react'
import { Linking, Pressable, Switch, View } from 'react-native'

import {
  alertsOn,
  checkRoutes,
  sendTestAlert,
  setWatched,
  turnAlertsOff,
  turnAlertsOn,
  watched,
} from '@/features/hermes/alerts'
import { HERMES_SITE } from '@/features/hermes/api'
import { usePeg, useRoutes } from '@/features/hermes/data'
import { colors, fonts, type } from '@/features/hermes/theme'
import { Button, Card, Eyebrow, Heading, Notice, Screen, Txt } from '@/features/hermes/ui'

const LINKS: [string, string][] = [
  ['Docs: how Hermes works', `${HERMES_SITE}/docs`],
  ['How the Safety Score works', `${HERMES_SITE}/docs/safety-score`],
  ['Is Hermes working right now', `${HERMES_SITE}/status`],
  ['Hermes on the web', HERMES_SITE],
  ['Terms of service', `${HERMES_SITE}/docs/terms`],
  ['Privacy policy', `${HERMES_SITE}/docs/privacy`],
]

export default function SettingsScreen() {
  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Eyebrow>Hermes</Eyebrow>
        <Heading>Settings</Heading>
      </View>

      <AlertSettings />

      <Card>
        <Eyebrow>Learn</Eyebrow>
        <View style={{ gap: 12 }}>
          {LINKS.map(([label, url]) => (
            <Pressable key={url} accessibilityRole="link" onPress={() => void Linking.openURL(url)}>
              <Txt style={{ ...type.small, textDecorationLine: 'underline' }}>{label}</Txt>
            </Pressable>
          ))}
        </View>
      </Card>

      <Card>
        <Eyebrow>About</Eyebrow>
        <Txt muted style={type.small}>
          Hermes is a guide to Solana yield. It shows live rates side by side, rates every route with a Safety Score
          from live data, and builds the deposit for the route you pick. Your wallet signs it: Hermes never holds your
          funds or your keys, and charges no fee today. Nothing here is a promise of a return.
        </Txt>
        <Txt muted style={type.micro}>
          {`Version ${Constants.expoConfig?.version ?? '1.0.0'} · Mainnet beta, real funds`}
        </Txt>
      </Card>
    </Screen>
  )
}

function AlertSettings() {
  const [on, setOn] = useState(alertsOn)
  const [list, setList] = useState(watched)
  const [note, setNote] = useState<string | null>(null)
  const routes = useRoutes()
  const peg = usePeg()
  const followed = (routes.data?.routes ?? []).filter((r) => list.includes(r.id))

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
    void checkRoutes()
  }

  function unfollow(id: string) {
    const next = list.filter((x) => x !== id)
    setWatched(next)
    setList(next)
  }

  async function onTest() {
    const route = followed[0] ?? routes.data?.routes[0]
    if (!route) return
    const result = await turnAlertsOn()
    if (result === 'denied') {
      setNote('Notifications are off for Hermes. Turn them on in Android settings, then try again.')
      return
    }
    setOn(true)
    await sendTestAlert(
      route,
      peg.data?.tokens.find((t) => t.id === route.id),
    )
  }

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt style={{ fontFamily: fonts.semibold }}>Alerts</Txt>
          <Txt muted style={type.small}>
            Your phone checks about every 15 minutes and tells you when a route you follow leaves Top rated, its APY
            drops, its reserve runs nearly dry, or its token sells under its value.
          </Txt>
        </View>
        <Switch
          value={on}
          onValueChange={(next) => void onToggle(next)}
          trackColor={{ false: colors.gilt, true: colors.teal }}
          thumbColor={colors.foreground}
          accessibilityLabel="Alerts"
        />
      </View>
      {followed.length ? (
        <View style={{ gap: 8 }}>
          {followed.map((route) => (
            <View key={route.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Txt style={{ ...type.small, flex: 1 }}>{route.name}</Txt>
              <Pressable accessibilityRole="button" onPress={() => unfollow(route.id)} hitSlop={8}>
                <Txt muted style={{ ...type.small, textDecorationLine: 'underline' }}>
                  Stop
                </Txt>
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <Txt muted style={type.small}>
          Not following any route yet. Turn on an alert from a route’s page, or from Portfolio for what you hold.
        </Txt>
      )}
      <Button kind="frame" onPress={() => void onTest()} disabled={!routes.data}>
        Send a test alert
      </Button>
      {note ? <Notice>{note}</Notice> : null}
      <Txt muted style={type.micro}>
        The routes you follow stay on this phone. Hermes never learns them.
      </Txt>
    </Card>
  )
}
