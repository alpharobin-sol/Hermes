import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'

import { alertChannels, FALLBACK_ERROR } from './alert-server'
import {
  alertState,
  checkEmail,
  checkTelegram,
  notificationsAllowed,
  onAlertsChange,
  setWatched,
  startEmailAlerts,
  startTelegramAlerts,
  turnDeviceAlertsOn,
  type AlertPick,
  type AlertState,
} from './alerts'
import { track } from './analytics'
import type { Route } from './api'
import { fonts, radius, tabular, type, useTheme } from './theme'
import { Button, Notice, Sheet, Txt, useSpoken } from './ui'

// How alerts reach you, as on the website (frontend/components/app/alerts.tsx): the first time someone turns on an
// alert, a sheet asks "How should Hermes reach you?": on this phone (its own notifications, Android asks first), by
// email (Hermes emails a link to confirm), or on Telegram (Tala, the Hermes bot). Email and Telegram show only while
// Hermes has them set up. Settings opens the same sheet straight on email or Telegram to add one.

// Alerts' state, re-read whenever the lists or the ways change, from any screen
export function useAlertState(): AlertState {
  return useSyncExternalStore(onAlertsChange, alertState, alertState)
}

// A route's bell, as on the website: it follows the route when alerts already reach you, or says the sheet should ask
// how first (the first alert, or this phone alone with Android's notifications since turned off)
export async function followRoute(routeId: string): Promise<'on' | 'ask'> {
  const now = alertState()
  if (now.watched.includes(routeId)) return 'on'
  if (!now.reached) return 'ask'
  const phoneOnly = now.device && !now.email?.confirmed && !now.telegram?.linked
  if (phoneOnly && (await notificationsAllowed()) === false) return 'ask'
  setWatched([...now.watched, routeId])
  return 'on'
}

// Whether Hermes can send email and Telegram alerts right now
export function useAlertChannelsOffered() {
  return useQuery({ queryKey: ['alert-channels'], queryFn: alertChannels, staleTime: 5 * 60_000 })
}

type Step =
  | 'ask' // what alerts cover, and the ways
  | 'working'
  | 'device-on'
  | 'denied' // Android won't let Hermes notify
  | 'failed'
  | 'email' // type an address
  | 'email-sent' // waiting for the link in the email to be opened
  | 'email-on'
  | 'telegram' // open Tala in Telegram with this phone's link
  | 'telegram-on'

const TITLES: Record<Step, string> = {
  ask: 'Turn on alerts',
  working: 'Turning on alerts',
  'device-on': 'Alerts are on',
  denied: 'Notifications are off',
  failed: "Alerts didn't turn on",
  email: 'Alerts by email',
  'email-sent': 'Check your inbox',
  'email-on': 'Email alerts are on',
  telegram: 'Alerts on Telegram',
  'telegram-on': 'Telegram is linked',
}

const EMAIL_POLL_MS = 3000
const TELEGRAM_POLL_MS = 2500
const LOOKS_LIKE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface AlertChannelsProps {
  open: boolean
  // following: the route (or the positions) is on the list now. False when nothing turned on yet, or while an email
  // link or Telegram waits to be opened (it joins the list once it is, even with the sheet closed).
  onClose: (following: boolean) => void
  route?: Route | null // the bell that was tapped
  positions?: string[] | null // Portfolio's bell: the route ids the wallet holds
  start?: 'ask' | 'email' | 'telegram' // Settings' Add and Link open straight on email or Telegram
}

const errorText = (error: unknown) => (error instanceof Error && error.message ? error.message : FALLBACK_ERROR)

// In-app events (features/hermes/analytics.ts): a way turned on for a route or for the wallet's positions, as on the
// website. Email counts when its link is asked for, Telegram once Tala has the chat.
function trackAlerts(channel: 'push' | 'email' | 'telegram', routeId: string | null, heldKey: string | null) {
  if (routeId) track('alerts_enabled', { channel, scope: 'route', route: routeId })
  else if (heldKey !== null) track('alerts_enabled', { channel, scope: 'positions' })
}

function pickOf(routeId: string | null, heldKey: string | null): AlertPick {
  if (routeId) return { routes: [routeId] }
  if (heldKey !== null) return { held: heldKey ? heldKey.split(',') : [] }
  return {}
}

export function AlertChannels({ open, onClose, route = null, positions = null, start = 'ask' }: AlertChannelsProps) {
  const state = useAlertState()
  const offered = useAlertChannelsOffered()
  const emailOffered = !!offered.data?.email
  const telegramOffered = !!offered.data?.telegram
  const [step, setStep] = useState<Step>(start)
  const [message, setMessage] = useState<string | null>(null)
  const [restricted, setRestricted] = useState(false)
  const [link, setLink] = useState<string | null>(null) // the Telegram link, once Hermes has made it
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setStep(start)
      setMessage(null)
      setRestricted(false)
      setLink(null)
    }
  }

  const routeId = route?.id ?? null
  const heldKey = positions ? positions.join(',') : null
  const pick = pickOf(routeId, heldKey)
  const subtitle = route ? `${route.name} · ${route.token}` : positions ? 'Your positions' : 'The routes you follow'
  const about = route ? route.name : positions ? 'a route you hold' : 'a route you follow or hold'

  function close() {
    const now = alertState()
    onClose(routeId ? now.watched.includes(routeId) : heldKey !== null ? now.following : now.reached)
  }

  // This phone: Android asks first
  async function allow() {
    setMessage(null)
    setStep('working')
    try {
      const result = await turnDeviceAlertsOn(pick)
      if (result === 'denied') return setStep('denied')
      trackAlerts('push', routeId, heldKey)
      setRestricted(result === 'restricted')
      setStep('device-on')
    } catch {
      setMessage("This phone couldn't turn on notifications. Try again.")
      setStep('failed')
    }
  }

  // Sends the link. An address confirmed before carries on at once.
  async function sendEmail(address: string) {
    setMessage(null)
    try {
      const { confirmed } = await startEmailAlerts(address, pick)
      trackAlerts('email', routeId, heldKey)
      setStep(confirmed ? 'email-on' : 'email-sent')
    } catch (error) {
      setMessage(errorText(error))
    }
  }

  function toEmail() {
    setMessage(null)
    setStep('email')
  }

  function toTelegram() {
    setMessage(null)
    setLink(null)
    setStep('telegram')
  }

  // Telegram: Hermes makes this phone's link as the step opens, or again after a failure
  const making = open && step === 'telegram' && !link && !message
  useEffect(() => {
    if (!making) return
    let gone = false
    startTelegramAlerts(pickOf(routeId, heldKey))
      .then((made) => {
        if (gone) return
        if (made.linked) {
          trackAlerts('telegram', routeId, heldKey)
          setStep('telegram-on')
        } else setLink(made.url)
      })
      .catch((error) => {
        if (!gone) setMessage(errorText(error))
      })
    return () => {
      gone = true
    }
  }, [making, routeId, heldKey])

  // Waiting for the link in the email: it can be opened on any device. Checks every few seconds and on coming back.
  const waitingEmail = open && step === 'email-sent'
  useEffect(() => {
    if (!waitingEmail) return
    let done = false
    const check = async () => {
      if (done || AppState.currentState === 'background') return
      const status = await checkEmail().catch(() => null)
      if (done) return
      if (status === 'confirmed') {
        done = true
        setStep('email-on')
      } else if (status === 'gone') {
        done = true
        setMessage('Hermes no longer has that address. Send the link again.')
        setStep('email')
      }
    }
    const timer = setInterval(() => void check(), EMAIL_POLL_MS)
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void check()
    })
    return () => {
      done = true
      clearInterval(timer)
      subscription.remove()
    }
  }, [waitingEmail])

  // Waiting for Start in Telegram
  const waitingTelegram = open && step === 'telegram' && !!link
  useEffect(() => {
    if (!waitingTelegram) return
    let done = false
    const check = async () => {
      if (done || AppState.currentState === 'background') return
      const status = await checkTelegram().catch(() => null)
      if (done) return
      if (status === 'linked') {
        done = true
        trackAlerts('telegram', routeId, heldKey)
        setStep('telegram-on')
      } else if (status === 'gone') {
        done = true
        setLink(null)
        setMessage('That link has expired. Make a new one.')
      }
    }
    const timer = setInterval(() => void check(), TELEGRAM_POLL_MS)
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void check()
    })
    return () => {
      done = true
      clearInterval(timer)
      subscription.remove()
    }
  }, [waitingTelegram, routeId, heldKey])

  // Notifications allowed in Android's settings: carry on by itself once the user comes back
  const blocked = open && step === 'denied'
  useEffect(() => {
    if (!blocked) return
    let done = false
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active' || done) return
      void notificationsAllowed().then(async (allowed) => {
        if (!allowed || done) return
        done = true
        setStep('working')
        try {
          const result = await turnDeviceAlertsOn(pickOf(routeId, heldKey))
          if (result !== 'denied') trackAlerts('push', routeId, heldKey)
          setRestricted(result === 'restricted')
          setStep(result === 'denied' ? 'denied' : 'device-on')
        } catch {
          setStep('failed')
        }
      })
    })
    return () => {
      done = true
      subscription.remove()
    }
  }, [blocked, routeId, heldKey])

  const otherWays = (lead?: string) => (
    <OtherWays email={emailOffered} telegram={telegramOffered} onEmail={toEmail} onTelegram={toTelegram} lead={lead} />
  )
  const devicePrivacy = (
    <Txt muted style={type.small}>
      {`The routes you follow stay on this phone. By email or Telegram, Hermes keeps your address or chat and the routes you follow${positions ? ' and hold' : ''}. Never your wallet.`}
    </Txt>
  )

  return (
    <Sheet open={open} onClose={close} title={TITLES[step]}>
      <Txt muted style={{ ...type.small, marginTop: -12 }}>
        {subtitle}
      </Txt>
      <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flexShrink: 1 }}>
        <ScrollView
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ gap: 16, paddingBottom: 4 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {step === 'ask' ? (
            <>
              {route || positions ? <WhatAlertsCover route={route} /> : null}
              {emailOffered || telegramOffered ? (
                <>
                  <Txt style={{ fontFamily: fonts.semibold }}>How should Hermes reach you?</Txt>
                  <View style={{ gap: 8 }}>
                    <ChannelChoice
                      icon="notifications-outline"
                      title="On this phone"
                      text="Notifications from this app. Android asks first."
                      action="Allow"
                      onPress={() => void allow()}
                      main
                    />
                    {emailOffered ? (
                      <ChannelChoice
                        icon="mail-outline"
                        title="By email"
                        text="Hermes emails a link to confirm."
                        action="Use email"
                        onPress={toEmail}
                      />
                    ) : null}
                    {telegramOffered ? (
                      <ChannelChoice
                        icon="paper-plane-outline"
                        title="On Telegram"
                        text="Tala, the Hermes bot, messages you."
                        action="Use Telegram"
                        onPress={toTelegram}
                      />
                    ) : null}
                  </View>
                  <PlainButton onPress={close}>Not now</PlainButton>
                </>
              ) : (
                <>
                  <Txt>Next, Android asks to let Hermes send you notifications. Tap Allow.</Txt>
                  <Actions
                    primary="Allow alerts"
                    onPrimary={() => void allow()}
                    secondary="Not now"
                    onSecondary={close}
                  />
                </>
              )}
              {devicePrivacy}
            </>
          ) : null}

          {step === 'working' ? (
            <Waiting>{`Turning on alerts${route ? ` for ${route.name}` : positions ? ' for your positions' : ''}`}</Waiting>
          ) : null}

          {step === 'device-on' ? (
            <>
              <IconLine icon="notifications">
                {`This phone will tell you when ${about} changes.${positions ? ' Alerts follow your wallet: routes join and leave as your positions do.' : ''} It checks about every 15 minutes, so an alert can take a little while.`}
              </IconLine>
              {restricted ? (
                <Notice>Android limits background checks for Hermes, so alerts may come late.</Notice>
              ) : null}
              <Actions primary="Done" onPrimary={close} />
            </>
          ) : null}

          {step === 'denied' ? (
            <>
              <Txt>Android has notifications off for Hermes, so it can’t ask again. To allow them:</Txt>
              <Steps
                items={[
                  'Tap Open Android settings.',
                  'Tap Notifications, then turn on Allow notifications.',
                  'Come back here. Hermes carries on by itself.',
                ]}
              />
              <Actions
                primary="Open Android settings"
                onPrimary={() => void Linking.openSettings().catch(() => {})}
                secondary="Close"
                onSecondary={close}
              />
              {otherWays()}
            </>
          ) : null}

          {step === 'failed' ? (
            <>
              <Txt>{message ?? FALLBACK_ERROR}</Txt>
              <Actions primary="Try again" onPrimary={() => void allow()} secondary="Close" onSecondary={close} />
              {otherWays()}
            </>
          ) : null}

          {step === 'email' ? (
            <EmailForm initial={state.email?.address ?? ''} message={message} about={about} onSend={sendEmail} />
          ) : null}

          {step === 'email-sent' ? (
            <EmailSent
              address={state.email?.address ?? ''}
              message={message}
              onResend={() => sendEmail(state.email?.address ?? '')}
              onChange={toEmail}
            />
          ) : null}

          {step === 'email-on' ? (
            <>
              <IconLine icon="mail-outline">
                <>
                  {'Hermes will email '}
                  <Text style={{ fontFamily: fonts.semibold }}>{state.email?.address ?? 'you'}</Text>
                  {` when ${about} changes.${positions ? ' It follows your wallet: routes join and leave as your positions do.' : ''} Each email has a link to stop them.`}
                </>
              </IconLine>
              <Actions primary="Done" onPrimary={close} />
            </>
          ) : null}

          {step === 'telegram' ? (
            <TelegramStep link={link} message={message} about={about} onRetry={() => setMessage(null)} />
          ) : null}

          {step === 'telegram-on' ? (
            <>
              <IconLine icon="paper-plane-outline">
                {`Tala will message you on Telegram when ${about} changes.${positions ? ' Tala follows your wallet: routes join and leave as your positions do.' : ''} The list is in your chat. Send /stop there, or unlink in Settings, to turn it off.`}
              </IconLine>
              <Actions primary="Done" onPrimary={close} />
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Sheet>
  )
}

// What alerts cover, true of every way: this phone's checks and Hermes's own
function WhatAlertsCover({ route }: { route: Route | null }) {
  const items = route
    ? [
        'Its APY falls 20% or more in a day',
        'It leaves Top rated',
        ...(route.category === 'liquid-staking' ? [`${route.receipt ?? 'Its token'} sells under its SOL value`] : []),
        ...(route.category === 'lending' ? ['Little of the reserve can be withdrawn'] : []),
      ]
    : [
        'A rate falls 20% or more in a day',
        'A route you hold leaves Top rated',
        'A staking token sells under its SOL value',
        'A reserve is nearly all borrowed',
      ]
  return (
    <View style={{ gap: 8 }}>
      <Txt>
        {route ? `Hermes tells you when ${route.name} changes:` : 'Hermes tells you when a route you hold changes:'}
      </Txt>
      <View style={{ gap: 6 }}>
        {items.map((item) => (
          <Check key={item}>{item}</Check>
        ))}
      </View>
      <Txt muted style={type.small}>
        {route
          ? `By email or Telegram, also when a top rated ${route.token} route pays a point more, deposits leave fast, or its terms change. At most one alert of each kind a day.`
          : 'By email or Telegram, also when a better top rated route opens, deposits leave fast, or terms change. At most one alert of each kind a day.'}
      </Txt>
    </View>
  )
}

function Check({ children }: { children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
      <Ionicons name="checkmark" size={14} color={c.muted} style={{ marginTop: 5 }} />
      <Txt style={{ flex: 1 }}>{children}</Txt>
    </View>
  )
}

// One way, for a first alert: what it is, and its button
function ChannelChoice({
  icon,
  title,
  text,
  action,
  onPress,
  main = false,
}: {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  text: string
  action: string
  onPress: () => void
  main?: boolean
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
        paddingRight: 12,
      }}
    >
      <Ionicons name={icon} size={16} color={c.muted} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt style={{ fontFamily: fonts.semibold }}>{title}</Txt>
        <Txt muted style={type.small}>
          {text}
        </Txt>
      </View>
      <Button kind={main ? 'teal' : 'frame'} size={36} onPress={onPress}>
        {action}
      </Button>
    </View>
  )
}

// The other ways, when this phone's notifications can't work
function OtherWays({
  email,
  telegram,
  onEmail,
  onTelegram,
  lead = 'Or get them another way:',
}: {
  email: boolean
  telegram: boolean
  onEmail: () => void
  onTelegram: () => void
  lead?: string
}) {
  const { c } = useTheme()
  if (!email && !telegram) return null
  return (
    <View
      style={{
        gap: 10,
        backgroundColor: c.plate,
        borderRadius: radius.field,
        paddingVertical: 12,
        paddingHorizontal: 14,
      }}
    >
      <Txt muted style={type.small}>
        {lead}
      </Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {email ? (
          <Button kind="frame" size={36} icon="mail-outline" onPress={onEmail} style={{ flexGrow: 1 }}>
            Email
          </Button>
        ) : null}
        {telegram ? (
          <Button kind="frame" size={36} icon="paper-plane-outline" onPress={onTelegram} style={{ flexGrow: 1 }}>
            Telegram
          </Button>
        ) : null}
      </View>
    </View>
  )
}

function EmailForm({
  initial,
  message,
  about,
  onSend,
}: {
  initial: string
  message: string | null
  about: string
  onSend: (address: string) => Promise<void>
}) {
  const { c } = useTheme()
  const [value, setValue] = useState(initial)
  const [sending, setSending] = useState(false)
  const [focused, setFocused] = useState(false)
  const valid = LOOKS_LIKE_EMAIL.test(value.trim())

  // Said once the box is left or sent, never while typing, and gone as soon as it is fixed
  const [checked, setChecked] = useState(false)
  const problem = checked && !valid ? 'Enter the whole address, like you@example.com.' : message
  useSpoken(problem, problem ?? '')

  async function submit() {
    setChecked(true)
    if (!valid || sending) return
    setSending(true)
    await onSend(value)
    setSending(false)
  }

  return (
    <>
      <Txt>{`Hermes will email you when ${about} changes. First it sends a link, so only you can turn these on.`}</Txt>
      <View style={{ gap: 6 }}>
        <Text
          maxFontSizeMultiplier={1.2}
          style={{
            fontFamily: fonts.semibold,
            ...type.micro,
            letterSpacing: 0.66,
            color: c.muted,
            textTransform: 'uppercase',
          }}
        >
          Email
        </Text>
        <TextInput
          value={value}
          onChangeText={setValue}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false)
            if (value.trim()) setChecked(true)
          }}
          onSubmitEditing={() => void submit()}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          inputMode="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="send"
          placeholder="you@example.com"
          placeholderTextColor={c.placeholder}
          editable={!sending}
          accessibilityLabel="Email address"
          maxFontSizeMultiplier={1.2}
          style={[
            {
              height: 48,
              borderRadius: radius.row,
              borderWidth: 1,
              borderColor: problem ? c.destructive : focused ? c.ink : c.frame,
              backgroundColor: c.background,
              paddingHorizontal: 14,
              color: c.foreground,
              fontFamily: fonts.regular,
              fontSize: 17,
            },
            Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
          ]}
        />
      </View>
      {problem ? <Txt style={{ ...type.small, color: c.destructive }}>{problem}</Txt> : null}
      <Button onPress={() => void submit()} busy={sending}>
        {sending ? 'Sending' : 'Email me a link'}
      </Button>
      <Txt muted style={type.small}>
        Hermes keeps your address and the routes you follow. Never your wallet. Each alert email has a link to stop
        them.
      </Txt>
    </>
  )
}

// Waiting for the link: it can be opened on any device, and Hermes carries on by itself
function EmailSent({
  address,
  message,
  onResend,
  onChange,
}: {
  address: string
  message: string | null
  onResend: () => Promise<void>
  onChange: () => void
}) {
  const { c } = useTheme()
  const [resending, setResending] = useState(false)
  return (
    <>
      <IconLine icon="mail-outline">
        <>
          {'Hermes sent a link to '}
          <Text style={{ fontFamily: fonts.semibold }}>{address}</Text>
          {'. Open it to turn alerts on. It can take a minute, and may land in spam.'}
        </>
      </IconLine>
      <Waiting>Waiting for the link. You can open it on any device.</Waiting>
      {message ? <Txt style={{ ...type.small, color: c.destructive }}>{message}</Txt> : null}
      <View style={{ gap: 8 }}>
        <Button
          kind="frame"
          size={44}
          busy={resending}
          onPress={() => {
            setResending(true)
            void onResend().finally(() => setResending(false))
          }}
        >
          {resending ? 'Sending' : 'Send it again'}
        </Button>
        <PlainButton onPress={onChange}>Use another address</PlainButton>
      </View>
    </>
  )
}

// The link to Tala, then a wait until Start is tapped there
function TelegramStep({
  link,
  message,
  about,
  onRetry,
}: {
  link: string | null
  message: string | null
  about: string
  onRetry: () => void
}) {
  if (message) {
    return (
      <>
        <Txt>{message}</Txt>
        <Actions primary="Try again" onPrimary={onRetry} />
      </>
    )
  }
  return (
    <>
      <Txt>{`Tala, the Hermes bot, will message you on Telegram when ${about} changes.`}</Txt>
      <Steps
        items={[
          'Tap Open Telegram.',
          'In the chat with Tala, tap Start.',
          'Come back here. Hermes carries on by itself.',
        ]}
      />
      <Button
        icon="paper-plane-outline"
        busy={!link}
        onPress={() => {
          if (link) void Linking.openURL(link).catch(() => {})
        }}
      >
        {link ? 'Open Telegram' : 'Making your link'}
      </Button>
      {link ? <Waiting>Waiting for Telegram</Waiting> : null}
      <Txt muted style={type.small}>
        Hermes keeps your Telegram chat and the routes you follow. Never your wallet. Send /stop to Tala to end it.
      </Txt>
    </>
  )
}

function IconLine({ icon, children }: { icon: keyof typeof Ionicons.glyphMap; children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
      <Ionicons name={icon} size={16} color={c.foreground} style={{ marginTop: 4 }} />
      <Txt style={{ flex: 1 }}>{children}</Txt>
    </View>
  )
}

function Waiting({ children }: { children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <ActivityIndicator size="small" color={c.muted} />
      <Txt muted style={{ ...type.small, flex: 1 }}>
        {children}
      </Txt>
    </View>
  )
}

// Numbered steps, each number in a small framed circle
function Steps({ items }: { items: string[] }) {
  const { c } = useTheme()
  return (
    <View style={{ gap: 8 }}>
      {items.map((item, index) => (
        <View key={item} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
          <View
            style={{
              width: 20,
              height: 20,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: c.frame,
              alignItems: 'center',
              justifyContent: 'center',
              marginTop: 2,
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={[{ fontFamily: fonts.semibold, ...type.micro, color: c.foreground }, tabular]}
            >
              {index + 1}
            </Text>
          </View>
          <Txt style={{ flex: 1 }}>{item}</Txt>
        </View>
      ))}
    </View>
  )
}

// The main button (teal) and, under it, a plain one
function Actions({
  primary,
  onPrimary,
  secondary,
  onSecondary,
}: {
  primary: string
  onPrimary: () => void
  secondary?: string
  onSecondary?: () => void
}) {
  return (
    <View style={{ gap: 8 }}>
      <Button onPress={onPrimary}>{primary}</Button>
      {secondary && onSecondary ? <PlainButton onPress={onSecondary}>{secondary}</PlainButton> : null}
    </View>
  )
}

// A pill with no fill: the way out of a step
function PlainButton({ children, onPress }: { children: string; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{ height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}
    >
      {({ pressed }) => (
        <Text
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={{ fontFamily: fonts.medium, ...type.body, color: pressed ? c.foreground : c.muted }}
        >
          {children}
        </Text>
      )}
    </Pressable>
  )
}
