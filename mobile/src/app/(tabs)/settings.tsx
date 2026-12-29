import Ionicons from '@expo/vector-icons/Ionicons'
import * as Clipboard from 'expo-clipboard'
import Constants from 'expo-constants'
import * as Updates from 'expo-updates'
import { useEffect, useState, type ReactNode } from 'react'
import { AppState, Linking, Pressable, View } from 'react-native'

import { AlertChannels, useAlertChannelsOffered, useAlertState } from '@/features/hermes/alert-channels'
import { FALLBACK_ERROR } from '@/features/hermes/alert-server'
import {
  checkRoutes,
  notificationsAllowed,
  refreshAlertChannels,
  sendTestAlert,
  stopEmailAlerts,
  stopFollowingPositions,
  turnAlertsOff,
  turnAlertsOn,
  turnAllAlertsOff,
  unlinkTelegramAlerts,
  unwatch,
} from '@/features/hermes/alerts'
import { useAnalyticsPage, useAnalyticsSetting } from '@/features/hermes/analytics'
import { HERMES_SITE } from '@/features/hermes/api'
import { OnboardingSettings } from '@/features/hermes/onboarding'
import { usePeg, useRoutes } from '@/features/hermes/data'
import { fonts, radius, tabular, type, useTheme, type ThemeChoice } from '@/features/hermes/theme'
import { HERMES_TOKEN } from '@/features/hermes/token'
import {
  Button,
  Diamond,
  LabelCaps,
  LinkRow,
  Notice,
  Plaque,
  Screen,
  SectionHead,
  Segmented,
  Serif,
  Txt,
  MarketDataCredit,
} from '@/features/hermes/ui'

const LINKS: [string, string][] = [
  ['Docs: how Hermes works', `${HERMES_SITE}/docs`],
  ['How the Safety Score works', `${HERMES_SITE}/docs/safety-score`],
  ['How alerts work', `${HERMES_SITE}/docs/alerts`],
  ['Is Hermes working right now', `${HERMES_SITE}/status`],
  ['Hermes on the web', HERMES_SITE],
  ['Terms of service', `${HERMES_SITE}/docs/terms`],
  ['Privacy policy', `${HERMES_SITE}/docs/privacy`],
]

const ANALYTICS: { value: 'on' | 'off'; label: string }[] = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
]

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'night', label: 'Night' },
  { value: 'aurora', label: 'Aurora' },
]

// Settings, as on the website: how Hermes looks, how alerts reach you (this phone, email, Telegram), what they
// follow, and analytics. Then the links and what Hermes is.
export default function SettingsScreen() {
  const { choice, setChoice } = useTheme()
  const [analytics, setAnalytics] = useAnalyticsSetting()
  useAnalyticsPage('settings')
  return (
    <Screen>
      <SectionHead eyebrow="Hermes" title="Settings" />

      <Plaque>
        <View style={{ gap: 4 }}>
          <Txt style={{ fontFamily: fonts.semibold }}>Theme</Txt>
          <Txt muted style={type.small}>
            Night is the dark theme, Aurora the light one. System follows your phone.
          </Txt>
        </View>
        <Segmented options={THEMES} value={choice} onChange={setChoice} label="Theme" />
      </Plaque>

      <AlertSettings />

      <Plaque>
        <OnboardingSettings />
      </Plaque>

      <Plaque>
        <View style={{ gap: 4 }}>
          <Txt style={{ fontFamily: fonts.semibold }}>Analytics</Txt>
          <Txt muted style={type.small}>
            What you do in the app goes to Hermes with your wallet’s address, as on the website: the routes you open,
            the amounts you type, the quotes you ask for. Never a balance or a key. Off stops it at once.
          </Txt>
        </View>
        <Segmented
          options={ANALYTICS}
          value={analytics ? 'on' : 'off'}
          onChange={(next) => setAnalytics(next === 'on')}
          label="Analytics"
        />
      </Plaque>

      <Plaque innerStyle={{ paddingHorizontal: 8, paddingBottom: 8, gap: 4 }}>
        <LabelCaps style={{ paddingHorizontal: 12, paddingBottom: 4 }}>Learn</LabelCaps>
        {LINKS.map(([label, url]) => (
          <LinkRow key={url} label={label} external onPress={() => void Linking.openURL(url)} />
        ))}
      </Plaque>

      <TokenAddress />

      <Plaque arch={96} innerStyle={{ alignItems: 'center', paddingTop: 32 }}>
        <Diamond />
        <Serif size="title" style={{ textAlign: 'center' }}>
          Your guide to Solana yield
        </Serif>
        <Txt muted style={{ ...type.small, textAlign: 'center' }}>
          Hermes shows live rates side by side, rates every route with a Safety Score from live data, and builds the
          deposit for the route you pick. Your wallet signs it: Hermes never holds your funds or your keys, and charges
          no fee today. Nothing here is a promise of a return.
        </Txt>
        <Txt muted style={{ ...type.micro, textAlign: 'center' }}>
          {`Version ${Constants.expoConfig?.version ?? '1.0.0'}${updatedText()} · Mainnet beta, real funds`}
        </Txt>
        <MarketDataCredit />
      </Plaque>
    </Screen>
  )
}

// $HERMES's address, as the website's footers show it: the token and its chain, then the whole address, so anyone can
// check it character by character. A tap copies it.
function TokenAddress() {
  const { c } = useTheme()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Plaque>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Copy the $${HERMES_TOKEN.symbol} token address, ${HERMES_TOKEN.mint}`}
        onPress={() => {
          void Clipboard.setStringAsync(HERMES_TOKEN.mint)
          setCopied(true)
        }}
        style={{ gap: 4 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Txt style={{ fontFamily: fonts.semibold }}>{`$${HERMES_TOKEN.symbol} on ${HERMES_TOKEN.chain}`}</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={14} color={c.muted} />
            <Txt muted style={type.small}>
              {copied ? 'Copied' : 'Copy'}
            </Txt>
          </View>
        </View>
        <Txt muted style={[type.small, tabular]}>
          {HERMES_TOKEN.mint}
        </Txt>
      </Pressable>
    </Plaque>
  )
}

// The over-the-air update the app runs, when one has replaced the code the APK shipped with: its date, so support can
// tell which code a phone has
function updatedText(): string {
  if (!Updates.isEnabled || Updates.isEmbeddedLaunch || !Updates.createdAt) return ''
  const day = Updates.createdAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return `, updated ${day}`
}

const DENIED = 'Notifications are off for Hermes. Turn them on in Android settings, then try again.'
const RESTRICTED = 'Android limits background checks for Hermes, so alerts may come late.'

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// Alerts: what they follow, and the three ways they reach you. Each way shows while Hermes has it set up.
function AlertSettings() {
  const { c } = useTheme()
  const state = useAlertState()
  const offered = useAlertChannelsOffered()
  const routes = useRoutes()
  const peg = usePeg()
  const [picker, setPicker] = useState<'email' | 'telegram' | null>(null)
  const [note, setNote] = useState<{ text: string; settings?: boolean } | null>(null)
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [busy, setBusy] = useState<'device' | 'email' | 'telegram' | 'all' | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Whether the email link has been opened and Tala has the chat, and whether Android still lets Hermes notify:
  // on opening Settings and on coming back to the app
  useEffect(() => {
    const check = () => {
      void notificationsAllowed().then(setAllowed)
      refreshAlertChannels().catch(() => {})
    }
    check()
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void notificationsAllowed().then(setAllowed)
    })
    return () => subscription.remove()
  }, [])

  const all = routes.data?.routes ?? []
  const followed = all.filter((r) => state.watched.includes(r.id) || state.pending.routes.includes(r.id))
  const positions = state.following ? state.held.length : state.pending.held.length
  const showPositions = state.following || state.pending.held.length > 0
  const emailOffered = !!offered.data?.email
  const telegramOffered = !!offered.data?.telegram

  const covered = [
    state.watched.length > 0 && count(state.watched.length, 'route', 'routes'),
    state.following && state.held.length > 0 && `your ${count(state.held.length, 'position', 'positions')}`,
  ].filter(Boolean)
  const status = !state.reached
    ? 'Off. Tap the bell on any route, or turn on alerts for your positions in Portfolio.'
    : covered.length > 0
      ? `On for ${covered.join(' and ')}. Hermes tells you when a rate falls, a route leaves Top rated, a reserve runs nearly dry, or a staking token sells under its value.`
      : 'On, with nothing to follow yet. Tap the bell on any route, or turn on alerts for your positions in Portfolio.'

  const deviceText = state.device
    ? allowed === false
      ? 'On, but Android has notifications off for Hermes.'
      : 'Notifications on. Checks about every 15 minutes.'
    : 'Off.'

  async function run(what: NonNullable<typeof busy>, task: () => Promise<unknown>) {
    setBusy(what)
    setError(null)
    try {
      await task()
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : FALLBACK_ERROR)
    } finally {
      setBusy(null)
    }
  }

  async function deviceOn() {
    setNote(null)
    await run('device', async () => {
      const result = await turnAlertsOn()
      setAllowed(result === 'denied' ? false : true)
      if (result === 'denied') return setNote({ text: DENIED, settings: true })
      if (result === 'restricted') setNote({ text: RESTRICTED })
      void checkRoutes()
    })
  }

  async function onTest() {
    const route = followed[0] ?? routes.data?.routes[0]
    if (!route) return
    setNote(null)
    const result = await turnAlertsOn()
    if (result === 'denied') {
      setAllowed(false)
      setNote({ text: DENIED, settings: true })
      return
    }
    await sendTestAlert(
      route,
      peg.data?.tokens.find((t) => t.id === route.id),
    )
  }

  const anyWay = state.device || !!state.email || !!state.telegram

  return (
    <Plaque>
      <View style={{ gap: 4 }}>
        <Txt style={{ fontFamily: fonts.semibold }}>Alerts</Txt>
        <Txt muted style={type.small}>
          {status}
        </Txt>
      </View>

      <View style={{ gap: 6 }}>
        <ChannelRow icon="notifications-outline" title="This device" text={deviceText}>
          <Button
            kind="soft"
            size={36}
            busy={busy === 'device'}
            onPress={() => {
              if (state.device) void run('device', turnAlertsOff)
              else void deviceOn()
            }}
          >
            {state.device ? 'Turn off' : 'Turn on'}
          </Button>
        </ChannelRow>
        {emailOffered || state.email ? (
          <ChannelRow
            icon="mail-outline"
            title="Email"
            text={
              state.email
                ? state.email.confirmed
                  ? state.email.address
                  : `Open the link sent to ${state.email.address}.`
                : 'Alerts by email. Each one has a link to stop them.'
            }
          >
            {state.email ? (
              <Button kind="soft" size={36} busy={busy === 'email'} onPress={() => void run('email', stopEmailAlerts)}>
                {state.email.confirmed ? 'Stop' : 'Cancel'}
              </Button>
            ) : (
              <Button kind="soft" size={36} onPress={() => setPicker('email')}>
                Add
              </Button>
            )}
          </ChannelRow>
        ) : null}
        {telegramOffered || state.telegram ? (
          <ChannelRow
            icon="paper-plane-outline"
            title="Telegram"
            text={
              state.telegram?.linked
                ? 'Linked. Tala messages you there.'
                : state.telegram
                  ? 'Open the link in Telegram and tap Start.'
                  : 'Tala, the Hermes bot, messages you there.'
            }
          >
            {state.telegram?.linked ? (
              <Button
                kind="soft"
                size={36}
                busy={busy === 'telegram'}
                onPress={() => void run('telegram', unlinkTelegramAlerts)}
              >
                Unlink
              </Button>
            ) : (
              <Button kind="soft" size={36} onPress={() => setPicker('telegram')}>
                Link
              </Button>
            )}
          </ChannelRow>
        ) : null}
      </View>

      {note ? (
        <View style={{ gap: 8 }}>
          <Notice>{note.text}</Notice>
          {note.settings ? (
            <Button kind="soft" size={36} onPress={() => void Linking.openSettings().catch(() => {})}>
              Open Android settings
            </Button>
          ) : null}
        </View>
      ) : null}

      {followed.length || showPositions ? (
        <View style={{ gap: 8 }}>
          <LabelCaps>Following</LabelCaps>
          {showPositions ? (
            <FollowRow
              name="Your positions"
              line={
                state.following
                  ? `${count(positions, 'route', 'routes')} your wallet holds, kept in step by Portfolio`
                  : 'Starts once your link is opened'
              }
              label="Stop alerts for your positions"
              onStop={stopFollowingPositions}
            />
          ) : null}
          {followed.map((route) => (
            <FollowRow
              key={route.id}
              name={route.name}
              line={
                !state.watched.includes(route.id) && state.pending.routes.includes(route.id)
                  ? `${route.token} · Starts once your link is opened`
                  : route.token
              }
              label={`Stop alerts for ${route.name} ${route.token}`}
              onStop={() => unwatch(route.id)}
            />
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
      {anyWay ? (
        <Button
          kind="soft"
          size={44}
          busy={busy === 'all'}
          onPress={() =>
            void run('all', async () => {
              setNote(null)
              const failed = await turnAllAlertsOff()
              if (failed) throw new Error(failed)
            })
          }
        >
          {busy === 'all' ? 'Turning off…' : 'Turn off all alerts'}
        </Button>
      ) : null}
      {error || state.syncError ? (
        <Txt style={{ ...type.small, color: c.destructive }}>{error ?? state.syncError}</Txt>
      ) : null}
      <Txt muted style={type.micro}>
        The routes you follow stay on this phone. With email or Telegram on, Hermes keeps them with your address or chat
        to send those alerts. Never your wallet.
      </Txt>

      <AlertChannels open={picker !== null} start={picker ?? 'email'} onClose={() => setPicker(null)} />
    </Plaque>
  )
}

// One way alerts reach you: its icon, name and state, and its button
function ChannelRow({
  icon,
  title,
  text,
  children,
}: {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  text: string
  children: ReactNode
}) {
  const { c } = useTheme()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: c.plate,
        borderRadius: radius.field,
        paddingVertical: 12,
        paddingLeft: 14,
        paddingRight: 10,
      }}
    >
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <Ionicons name={icon} size={16} color={c.muted} style={{ marginTop: 4 }} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Txt style={{ fontFamily: fonts.medium }}>{title}</Txt>
          <Txt muted style={type.small}>
            {text}
          </Txt>
        </View>
      </View>
      {children}
    </View>
  )
}

// A route (or the wallet's positions) alerts follow, with Stop
function FollowRow({ name, line, label, onStop }: { name: string; line?: string; label: string; onStop: () => void }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: c.plate,
        borderRadius: 12,
        paddingVertical: 10,
        paddingLeft: 14,
        paddingRight: 8,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt numberOfLines={1}>{name}</Txt>
        {line ? (
          <Txt muted style={type.small}>
            {line}
          </Txt>
        ) : null}
      </View>
      <Button kind="soft" size={32} onPress={onStop} accessibilityLabel={label}>
        Stop
      </Button>
    </View>
  )
}
