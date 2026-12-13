import Ionicons from '@expo/vector-icons/Ionicons'
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { createMMKV } from 'react-native-mmkv'
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'

import type { Route } from './api'
import { typeLabel } from './routes'
import { fonts, motion, radius, tabular, type, useTheme } from './theme'
import { Button, LabelCaps, Logo, NetworkPill, scoreColor, Serif, Txt } from './ui'
import { WING_PATH } from './wordmark-path'

// Getting started, as on the website (frontend/components/app/onboarding.tsx, owner's call, 25 Oct): the first
// launch opens on a welcome card, then a checklist of four steps to a first deposit, each with the time it takes on
// this phone. A step's button starts the real action, and every step ticks itself when it's done: a connected wallet,
// the Safety Score tour (or opening Why), a confirmed deposit or a position in Portfolio, a route you follow. The
// checklist comes back after each step until it's closed for this launch or all four are done. Kept on the phone
// (MMKV, "hermes.onboarding"), never sent anywhere.

export type OnboardingStep = 'wallet' | 'safety' | 'deposit' | 'alerts'
export const ONBOARDING_STEPS: OnboardingStep[] = ['wallet', 'safety', 'deposit', 'alerts']

export interface OnboardingState {
  done: OnboardingStep[]
  hidden: boolean // "Don't show again"
  welcomed: boolean // past the welcome card, so the checklist opens straight away
}

const storage = createMMKV({ id: 'hermes' })
const KEY = 'hermes.onboarding'
const listeners = new Set<() => void>()
let snapshot: OnboardingState | null = null
// Closed for this launch: the website keeps it for the visit (sessionStorage), the app until it's opened again
let closed = false
// Settings' Show checklist: Home opens it once it's on screen. A count, so each tap is one request.
let reopenAsked = 0

function read(): OnboardingState {
  try {
    const saved = JSON.parse(storage.getString(KEY) ?? '{}')
    const done = Array.isArray(saved.done)
      ? saved.done.filter((step: unknown): step is OnboardingStep => ONBOARDING_STEPS.includes(step as OnboardingStep))
      : []
    return { done, hidden: saved.hidden === true, welcomed: saved.welcomed === true }
  } catch {
    return { done: [], hidden: false, welcomed: false }
  }
}

export function readOnboarding(): OnboardingState {
  if (!snapshot) snapshot = read()
  return snapshot
}

function write(state: OnboardingState) {
  storage.set(KEY, JSON.stringify(state))
  snapshot = null
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useOnboarding(): OnboardingState {
  return useSyncExternalStore(subscribe, readOnboarding, readOnboarding)
}

export function markStep(step: OnboardingStep) {
  const state = readOnboarding()
  if (!state.done.includes(step)) write({ ...state, done: [...state.done, step] })
}

export function markWelcomed() {
  const state = readOnboarding()
  if (!state.welcomed) write({ ...state, welcomed: true })
}

export function hideOnboarding() {
  write({ ...readOnboarding(), hidden: true })
}

// Settings: bring the checklist back after "Don't show again"
export function showOnboardingAgain() {
  closed = false
  reopenAsked += 1
  write({ ...readOnboarding(), hidden: false })
}

// ——— How long each step takes ———
// Rough seconds, from what this phone has: the wallet app that opens to approve, whether Android lets Hermes
// notify, and the words the Safety Score tour asks you to read. The website's numbers (frontend/lib/onboarding.ts).

const WALLET_SECONDS = 45 // the wallet app opens, approve, come back
const DEPOSIT_SECONDS = 15 + 20 + 15 + 10 // type and compare quotes, review, sign, the network confirms

type AlertsReadiness = 'granted' | 'ask' | 'blocked'
const ALERTS_SECONDS: Record<AlertsReadiness, number> = { granted: 10, ask: 20, blocked: 60 }

// About 200 words a minute, plus a few seconds to move from one stop to the next
function readingSeconds(texts: string[]): number {
  const words = texts.join(' ').split(/\s+/).filter(Boolean).length
  return (words / 200) * 60 + texts.length * 4
}

// "20 sec" under a minute (in fives), whole minutes above
function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(5, Math.ceil(seconds / 5) * 5)} sec`
  return `${Math.round(seconds / 60)} min`
}

function formatTimeLeft(seconds: number): string {
  return seconds < 60 ? 'Under a minute left' : `About ${Math.round(seconds / 60)} min left`
}

function aboutMinutes(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  return seconds < 60 ? 'under a minute' : `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
}

// Whether Android lets Hermes notify, asks first, or was told no for good
function useAlertsReadiness(): AlertsReadiness {
  const [ready, setReady] = useState<AlertsReadiness>('ask')
  useEffect(() => {
    if (Platform.OS === 'web') return
    let live = true
    Notifications.getPermissionsAsync()
      .then((permission) => {
        if (!live) return
        setReady(permission.granted ? 'granted' : permission.canAskAgain ? 'ask' : 'blocked')
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return ready
}

// ——— The Safety Score tour ———

export type TourTarget = 'routes' | 'view' | 'score'
export type TargetRef = RefObject<ComponentRef<typeof View> | null>

export interface TourStop {
  target: TourTarget
  title: string
  text: string
  open?: boolean // open the Why it points at
  link?: { url: string; label: string }
}

const DOCS_LINK = { url: 'https://hermesagg.xyz/docs/safety-score', label: 'More in Docs' }
const TOP_RATED_MIN_SCORE = 80

function safetyTour(route: Route | null): TourStop[] {
  const name = route?.name ?? 'This route'
  return [
    {
      target: 'routes',
      title: 'Every route, rated',
      text: 'Each route shows a Safety Score from 0 to 100, worked out from live data. The list opens sorted by it.',
    },
    {
      target: 'view',
      title: 'Top rated',
      text: `Hermes opens on routes that score ${TOP_RATED_MIN_SCORE} or more, with low risk. All routes shows the rest.`,
    },
    route?.safety
      ? {
          target: 'score',
          open: true,
          title: `Why ${name} scores ${route.safety.score}`,
          text: 'Four parts, up to 25 points each: size, track record, 30-day outflows and how easily you can get out, less any deductions. Each shows what it measured and its source.',
          link: DOCS_LINK,
        }
      : {
          target: 'score',
          title: 'Why a route scores what it does',
          text: `${name} isn't scored right now: some of its data is missing. A scored route shows four parts here, each with what it measured and its source.`,
          link: DOCS_LINK,
        },
  ]
}

// ——— The checklist ———

const NUMERALS = ['I', 'II', 'III', 'IV']
const SHORT: Record<OnboardingStep, string> = {
  wallet: 'Connect',
  safety: 'Learn',
  deposit: 'Deposit',
  alerts: 'Alerts',
}

// Set once someone starts the checklist or one of its steps in this launch. From then on, a finished step brings the
// checklist back to show what's next.
let engaged = false
function engage() {
  engaged = true
}
function closeForThisLaunch() {
  closed = true
}

export interface OnboardingProps {
  ready: boolean // the routes have loaded (or failed), so the card opens over a page that's there
  idle: boolean // Home is on screen with no sheet of its own open
  route: Route | null // the picked route: the tour reads its score, the alerts step follows it
  connected: boolean
  hasPositions: boolean // the connected wallet already holds a position in a Hermes route
  alerting: boolean // alerts reach you and follow a route or the wallet's positions
  following: boolean // the picked route is already followed
  targets: Record<TourTarget, TargetRef>
  scrollBy: (dy: number) => void // jumps Home's scroll
  openScore: (open: boolean) => void // opens the picked route's Why for the tour's last stop
  onConnect: () => void
  onDeposit: () => void // brings the amount box into view and focuses it
  onAlerts: (route: Route) => void // the route's bell, as if tapped
}

export function Onboarding(props: OnboardingProps) {
  const { ready, idle, route, connected, hasPositions, alerting, following } = props
  const state = useOnboarding()
  const alertsReady = useAlertsReadiness()
  const [open, setOpen] = useState(false)
  const [touring, setTouring] = useState(false)
  const [finishing, setFinishing] = useState(false)

  // Opens once on launch, when the page is there
  const [opened, setOpened] = useState(false)
  if (ready && !opened) {
    setOpened(true)
    if (!closed) setOpen(true)
  }

  // Steps that tick themselves
  useEffect(() => {
    if (connected) markStep('wallet')
  }, [connected])
  useEffect(() => {
    if (hasPositions) markStep('deposit')
  }, [hasPositions])
  useEffect(() => {
    if (alerting) markStep('alerts')
  }, [alerting])

  const doneCount = ONBOARDING_STEPS.filter((step) => state.done.includes(step)).length
  const allDone = doneCount === ONBOARDING_STEPS.length

  // A step done after someone started: the checklist comes back once Home is on screen again, to show the next one.
  // The count read first is the starting point.
  const [seenCount, setSeenCount] = useState(doneCount)
  const [due, setDue] = useState(false)
  if (seenCount !== doneCount) {
    setSeenCount(doneCount)
    if (doneCount > seenCount) {
      if (allDone && (open || engaged)) setFinishing(true)
      if (engaged && !open && !touring && !state.hidden && !closed) setDue(true)
    }
  }
  // Settings' Show checklist
  const [seenReopen, setSeenReopen] = useState(reopenAsked)
  if (seenReopen !== reopenAsked && idle && !state.hidden) {
    setSeenReopen(reopenAsked)
    engage()
    setOpen(true)
  }
  useEffect(() => {
    if (!due || !idle) return
    const timer = setTimeout(() => {
      setDue(false)
      setOpen(true)
    }, 450)
    return () => clearTimeout(timer)
  }, [due, idle])

  const stops = safetyTour(route)
  const seconds: Record<OnboardingStep, number> = {
    wallet: WALLET_SECONDS,
    safety: readingSeconds(stops.map((stop) => `${stop.title} ${stop.text}`)),
    deposit: DEPOSIT_SECONDS,
    alerts: ALERTS_SECONDS[alertsReady],
  }

  const finishTour = () => {
    setTouring(false)
    props.openScore(false)
    markStep('safety')
    setOpen(true)
  }
  const skipTour = () => {
    setTouring(false)
    props.openScore(false)
    setOpen(true)
  }

  const tour = touring ? (
    <Tour
      stops={stops}
      targets={props.targets}
      scrollBy={props.scrollBy}
      openScore={props.openScore}
      onFinish={finishTour}
      onSkip={skipTour}
    />
  ) : null
  if (state.hidden || (allDone && !finishing)) return tour

  const total = ONBOARDING_STEPS.reduce((sum, step) => sum + seconds[step], 0)
  const left = ONBOARDING_STEPS.filter((step) => !state.done.includes(step)).reduce(
    (sum, step) => sum + seconds[step],
    0,
  )
  const current = ONBOARDING_STEPS.find((step) => !state.done.includes(step)) ?? null
  const face = finishing ? 'finish' : state.welcomed ? 'checklist' : 'welcome'
  const copy = stepCopy(route, alertsReady)

  const close = () => {
    closeForThisLaunch()
    setOpen(false)
    if (finishing) setFinishing(false)
  }

  // Each step's button steps aside for the action it starts
  const act = (step: OnboardingStep) => {
    engage()
    setOpen(false)
    if (step === 'wallet') setTimeout(props.onConnect, motion.fade)
    else if (step === 'safety') setTimeout(() => setTouring(true), motion.travel)
    // Once the card has gone, so its closing never takes the focus back
    else if (step === 'deposit') setTimeout(props.onDeposit, motion.travel + 100)
    else if (step === 'alerts' && route) setTimeout(() => props.onAlerts(route), motion.fade)
  }

  return (
    <>
      <Card open={open} onClose={close}>
        {face === 'welcome' ? (
          <Animated.View key="welcome" entering={FadeIn.duration(motion.fade)}>
            <Fresco height={170} focus={[0.37, 0.5]} />
            <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingBottom: 4, marginTop: -16 }}>
              <NetworkPill />
              <Serif size="displaySm" style={{ marginTop: 12, textAlign: 'center' }}>
                Your first deposit in four steps
              </Serif>
              <Txt muted style={{ marginTop: 8, textAlign: 'center' }}>
                {`Your guide to Solana yield. Ready in ${aboutMinutes(total)}.`}
              </Txt>
              <Journey done={state.done} seconds={seconds} />
              <View style={styles.footer}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    markWelcomed()
                    close()
                  }}
                  hitSlop={8}
                  style={{ paddingVertical: 8, paddingHorizontal: 4 }}
                >
                  <Txt muted style={type.small}>
                    Skip for now
                  </Txt>
                </Pressable>
                <Button
                  onPress={() => {
                    engage()
                    markWelcomed()
                  }}
                  trailing="→"
                >
                  Start
                </Button>
              </View>
            </View>
          </Animated.View>
        ) : null}

        {face === 'checklist' ? (
          <Animated.View key="checklist" entering={FadeIn.duration(motion.fade)}>
            <Fresco height={88} focus={[0.37, 0.78]} fade={56} />
            <View style={{ alignItems: 'center', paddingHorizontal: 20, marginTop: -36 }}>
              <MarkMedallion />
              <Serif size="displaySm" style={{ marginTop: 12 }}>
                Getting started
              </Serif>
              <Txt muted style={[type.small, tabular, { marginTop: 6 }]}>
                {`${doneCount} of ${ONBOARDING_STEPS.length} done · ${formatTimeLeft(left)}`}
              </Txt>
              <Progress done={state.done} />
            </View>
            <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
              {ONBOARDING_STEPS.map((step, index) => (
                <StepRow
                  key={step}
                  index={index}
                  step={step}
                  done={state.done.includes(step)}
                  active={step === current}
                  copy={copy[step]}
                  seconds={seconds[step]}
                  route={route}
                  following={following}
                  onAct={() => act(step)}
                />
              ))}
            </View>
            <ChecklistFooter
              onHide={() => {
                hideOnboarding()
                setOpen(false)
              }}
              onClose={close}
            />
          </Animated.View>
        ) : null}

        {face === 'finish' ? (
          <Animated.View key="finish" entering={FadeIn.duration(motion.fade)}>
            <Fresco height={170} focus={[0.37, 0.5]} />
            <View style={{ alignItems: 'center', paddingHorizontal: 20, marginTop: -36 }}>
              <FinishCheck />
              <Serif size="displaySm" style={{ marginTop: 14 }}>
                {'You’re set'}
              </Serif>
              <Txt muted style={{ marginTop: 10, textAlign: 'center' }}>
                Your deposit is in Portfolio, where you can withdraw it or move it. Alerts reach you when something
                changes.
              </Txt>
              <Journey done={ONBOARDING_STEPS} seconds={seconds} />
              <View style={styles.footer}>
                <Button kind="frame" onPress={close}>
                  Close
                </Button>
                <Button
                  onPress={() => {
                    close()
                    router.push('/portfolio')
                  }}
                  trailing="→"
                >
                  Open Portfolio
                </Button>
              </View>
            </View>
          </Animated.View>
        ) : null}
      </Card>
      {tour}
    </>
  )
}

// Each step's words, from what this phone has
function stepCopy(route: Route | null, alerts: AlertsReadiness) {
  const name = route?.name ?? 'a route'
  return {
    wallet: {
      title: 'Connect your wallet',
      text: 'Hermes builds each deposit for you to sign in your own wallet. It never sees your keys.',
      action: 'Connect wallet',
    },
    safety: {
      title: 'Learn the Safety Score',
      text: 'Every route scores 0 to 100 from live data. A short tour of the page shows where to read it.',
      action: 'Start the tour',
    },
    deposit: {
      title: 'Make a small deposit',
      text: 'Pick a route, type an amount and sign in your wallet. These are real funds, so start small.',
      action: 'Enter an amount',
    },
    alerts: {
      title: 'Turn on alerts',
      text:
        alerts === 'blocked'
          ? 'Notifications are off for Hermes on this phone. The guide shows how to allow them, or to get alerts by email or Telegram.'
          : `Hermes checks ${name} and tells you when something changes, on this phone, by email or on Telegram.`,
      action: alerts === 'blocked' ? 'Show me how' : 'Turn on alerts',
    },
  } satisfies Record<OnboardingStep, StepCopy>
}

interface StepCopy {
  title: string
  text: string
  action: string
}

// The card: a bottom sheet with an arched top, like the fresco's frame. No close button: its own buttons close it.
function Card({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [shown, setShown] = useState(open)
  if (open && !shown) setShown(true)
  useEffect(() => {
    if (open || !shown) return
    const timer = setTimeout(() => setShown(false), motion.fade)
    return () => clearTimeout(timer)
  }, [open, shown])
  if (!shown) return null
  const arch = Math.min(112, Math.round(width * 0.28))
  return (
    <Modal
      transparent
      visible
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      {open ? (
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Animated.View
            entering={FadeIn.duration(motion.fade)}
            exiting={FadeOut.duration(motion.hover)}
            style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]}
          >
            <Pressable style={{ flex: 1 }} accessibilityLabel="Close" onPress={onClose} />
          </Animated.View>
          <Animated.View
            entering={FadeIn.duration(motion.fade)}
            exiting={FadeOut.duration(motion.hover)}
            accessibilityViewIsModal
            style={{
              maxHeight: height - insets.top - 24,
              marginHorizontal: 8,
              marginBottom: insets.bottom + 8,
              borderWidth: 1,
              borderColor: c.gilt,
              backgroundColor: c.card,
              borderTopLeftRadius: arch,
              borderTopRightRadius: arch,
              borderBottomLeftRadius: radius.card,
              borderBottomRightRadius: radius.card,
              padding: 4,
            }}
          >
            <View
              style={{
                flexShrink: 1,
                borderWidth: 1,
                borderColor: c.hairline,
                borderTopLeftRadius: arch - 4,
                borderTopRightRadius: arch - 4,
                borderBottomLeftRadius: radius.inset,
                borderBottomRightRadius: radius.inset,
                overflow: 'hidden',
              }}
            >
              <ScrollView bounces={false} overScrollMode="never" contentContainerStyle={{ paddingBottom: 16 }}>
                {children}
              </ScrollView>
            </View>
          </Animated.View>
        </View>
      ) : null}
    </Modal>
  )
}

// The Aurora fresco, fading into the card. Cropped like the website's: a point of the painting (fx, fy, from 0 to 1)
// stays in view, as CSS object-position does.
function Fresco({ height, focus, fade = 96 }: { height: number; focus: [number, number]; fade?: number }) {
  const { c } = useTheme()
  const [width, setWidth] = useState(0)
  const scale = width ? Math.max(width / 1200, height / 400) : 0
  const iw = 1200 * scale
  const ih = 400 * scale
  return (
    <View
      style={{ height, overflow: 'hidden' }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {width ? (
        <Image
          source={require('../../../assets/images/aurora-banner.jpg')}
          style={{
            position: 'absolute',
            width: iw,
            height: ih,
            left: -(iw - width) * focus[0],
            top: -(ih - height) * focus[1],
          }}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      <Svg width="100%" height={fade} style={{ position: 'absolute', left: 0, right: 0, bottom: -1 }}>
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.card} stopOpacity={0} />
            <Stop offset="0.9" stopColor={c.card} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height={fade} fill="url(#fade)" />
      </Svg>
    </View>
  )
}

// The Hermes wing in a gilt ring
function MarkMedallion() {
  const { c } = useTheme()
  return (
    <View
      style={{
        width: 60,
        height: 60,
        borderRadius: 30,
        borderWidth: 1,
        borderColor: c.gilt,
        backgroundColor: c.card,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Wing height={30} />
    </View>
  )
}

function Wing({ height }: { height: number }) {
  return (
    <Svg width={(height * 100) / 120} height={height} viewBox="0 0 100 120">
      <Path fill="#1AB5B7" d={WING_PATH} />
    </Svg>
  )
}

function FinishCheck() {
  const { c } = useTheme()
  return (
    <Animated.View
      entering={ZoomIn.duration(motion.travel)}
      style={{
        width: 64,
        height: 64,
        borderRadius: 32,
        borderWidth: 5,
        borderColor: c.card,
        backgroundColor: c.success,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Ionicons name="checkmark" size={30} color={c.card} />
    </Animated.View>
  )
}

// The four steps in a row, joined by a gilt line, with the time each takes
function Journey({ done, seconds }: { done: OnboardingStep[]; seconds: Record<OnboardingStep, number> }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignSelf: 'stretch', marginTop: 22 }}>
      <View
        style={{ position: 'absolute', left: '12.5%', right: '12.5%', top: 19, height: 1, backgroundColor: c.gilt }}
      />
      {ONBOARDING_STEPS.map((step, index) => {
        const isDone = done.includes(step)
        return (
          <View key={step} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 19,
                borderWidth: 1,
                borderColor: isDone ? c.success : c.gilt,
                backgroundColor: isDone ? c.success : c.card,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {isDone ? (
                <Ionicons name="checkmark" size={17} color={c.card} />
              ) : (
                <Serif size="title" style={{ color: c.ornament, fontSize: 17, lineHeight: 22 }}>
                  {NUMERALS[index]}
                </Serif>
              )}
            </View>
            <Txt style={[type.small, { fontFamily: fonts.semibold, marginTop: 4 }]}>{SHORT[step]}</Txt>
            <Txt muted style={[type.micro, tabular]}>
              {isDone ? 'Done' : formatDuration(seconds[step])}
            </Txt>
          </View>
        )
      })}
    </View>
  )
}

// One segment per step, gilt when done
function Progress({ done }: { done: OnboardingStep[] }) {
  const { c } = useTheme()
  const count = ONBOARDING_STEPS.filter((step) => done.includes(step)).length
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Steps done"
      accessibilityValue={{ min: 0, max: ONBOARDING_STEPS.length, now: count }}
      style={{ flexDirection: 'row', gap: 6, alignSelf: 'stretch', marginTop: 16 }}
    >
      {ONBOARDING_STEPS.map((step) => (
        <View
          key={step}
          style={{
            flex: 1,
            height: 6,
            borderRadius: 3,
            backgroundColor: done.includes(step) ? c.gilt : c.hairline,
          }}
        />
      ))}
    </View>
  )
}

function StepRow({
  index,
  step,
  done,
  active,
  copy,
  seconds,
  route,
  following,
  onAct,
}: {
  index: number
  step: OnboardingStep
  done: boolean
  active: boolean
  copy: StepCopy
  seconds: number
  route: Route | null
  following: boolean
  onAct: () => void
}) {
  const { c } = useTheme()
  const last = index === ONBOARDING_STEPS.length - 1
  const disabled = step === 'alerts' && (!route || following)
  return (
    <View style={{ flexDirection: 'row', gap: 14, paddingVertical: 12 }}>
      {!last ? (
        <View
          style={{
            position: 'absolute',
            left: 19.5,
            top: 54,
            bottom: -10,
            borderLeftWidth: 1,
            borderStyle: done ? 'solid' : 'dashed',
            borderColor: done ? c.gilt : c.frame,
          }}
        />
      ) : null}
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: done ? c.success : active ? c.card : c.secondary,
          borderWidth: done ? 0 : active ? 1.5 : 1,
          borderColor: active ? c.ornament : c.hairline,
        }}
      >
        {done ? (
          <Ionicons name="checkmark" size={18} color={c.card} />
        ) : (
          <Serif size="title" style={{ color: active ? c.ornament : c.muted, lineHeight: 24 }}>
            {NUMERALS[index]}
          </Serif>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, paddingTop: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
          <Txt style={{ fontFamily: fonts.semibold, color: done ? c.muted : c.foreground, flexShrink: 1 }}>
            {copy.title}
          </Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {done ? null : <Ionicons name="time-outline" size={12} color={c.muted} />}
            <Txt
              style={[type.small, tabular, done ? { color: c.success, fontFamily: fonts.medium } : { color: c.muted }]}
            >
              {done ? 'Done' : formatDuration(seconds)}
            </Txt>
          </View>
        </View>
        {active ? (
          <Animated.View entering={FadeIn.duration(motion.fade)}>
            <Txt muted style={[type.small, { marginTop: 4 }]}>
              {copy.text}
            </Txt>
            <StepPreview step={step} route={route} />
            <Button onPress={onAct} size={44} trailing="→" disabled={disabled} style={{ marginTop: 12 }}>
              {copy.action}
            </Button>
          </Animated.View>
        ) : null}
      </View>
    </View>
  )
}

function ChecklistFooter({ onHide, onClose }: { onHide: () => void; onClose: () => void }) {
  const { c } = useTheme()
  return (
    <View
      style={[
        styles.footer,
        { marginTop: 8, paddingHorizontal: 20, paddingTop: 14, borderTopWidth: 1, borderTopColor: c.hairline },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        onPress={onHide}
        hitSlop={8}
        style={{ paddingVertical: 8, paddingHorizontal: 4 }}
      >
        <Txt muted style={type.small}>
          {'Don’t show again'}
        </Txt>
      </Pressable>
      <Button kind="frame" size={40} onPress={onClose}>
        Close
      </Button>
    </View>
  )
}

// What the step is about, drawn from the live page: the wallet app, the picked route's score and rate, the alert
function StepPreview({ step, route }: { step: OnboardingStep; route: Route | null }) {
  const { c } = useTheme()
  const box = {
    marginTop: 12,
    borderRadius: radius.field,
    backgroundColor: c.plate,
    paddingHorizontal: 12,
    paddingVertical: 10,
  }

  if (step === 'wallet') {
    return (
      <View style={[box, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
        <Ionicons name="wallet-outline" size={18} color={c.foreground} />
        <Txt style={[type.small, { flex: 1, fontFamily: fonts.medium }]} numberOfLines={1}>
          Your wallet app
        </Txt>
        <Txt muted style={type.micro}>
          Opens the app
        </Txt>
      </View>
    )
  }

  if (!route) return null

  if (step === 'safety') {
    if (!route.safety) return null
    return (
      <View style={box} accessible={false} importantForAccessibility="no-hide-descendants">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Logo routeId={route.id} size={36} />
          <Txt style={{ flex: 1, fontFamily: fonts.semibold }} numberOfLines={1}>
            {route.name}
          </Txt>
          <Txt>
            <Txt
              style={[type.title, tabular, { fontFamily: fonts.semibold, color: scoreColor(c, route.safety.score) }]}
            >
              {String(route.safety.score)}
            </Txt>
            <Txt muted style={type.micro}>
              {' / 100'}
            </Txt>
          </Txt>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 8, marginTop: 8 }}>
          {route.safety.parts.map((part) => (
            <View key={part.key} style={{ width: '46%', flexGrow: 1, gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Txt style={[type.micro, { fontFamily: fonts.medium, flexShrink: 1 }]} numberOfLines={1}>
                  {part.label}
                </Txt>
                <Txt muted style={[type.micro, tabular]}>{`${part.points}/${part.max}`}</Txt>
              </View>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: c.hairline, overflow: 'hidden' }}>
                <View
                  style={{
                    height: 4,
                    borderRadius: 2,
                    width: `${(part.points / part.max) * 100}%`,
                    backgroundColor: c.foreground,
                    opacity: 0.6,
                  }}
                />
              </View>
            </View>
          ))}
        </View>
      </View>
    )
  }

  if (step === 'deposit') {
    return (
      <View style={box} accessible={false} importantForAccessibility="no-hide-descendants">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Logo routeId={route.id} size={36} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt style={{ fontFamily: fonts.semibold }} numberOfLines={1}>
              {route.name}
            </Txt>
            <Txt muted style={type.micro} numberOfLines={1}>
              {`${typeLabel(route)}${route.safety ? ` · Safety ${route.safety.score}` : ''}`}
            </Txt>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Txt style={[type.lead, tabular, { fontFamily: fonts.semibold }]}>{`${route.apy.toFixed(2)}%`}</Txt>
            <Txt muted style={type.micro}>
              APY
            </Txt>
          </View>
        </View>
        {route.deposit === 'beta' && route.depositCap != null ? (
          <Txt
            muted
            style={[type.micro, { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.hairline }]}
          >
            {`Up to ${route.depositCap.toLocaleString('en-US')} ${route.token} per deposit while Hermes is in beta.`}
          </Txt>
        ) : null}
      </View>
    )
  }

  const kinds =
    route.category === 'lending'
      ? 'A rate drop, a better route, a reserve nearly all borrowed or a score under 80.'
      : 'A rate drop, a better route or a score under 80.'
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        marginTop: 12,
        flexDirection: 'row',
        gap: 12,
        padding: 12,
        borderRadius: radius.row,
        borderWidth: 1,
        borderColor: c.hairline,
        backgroundColor: c.card,
      }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: radius.tile,
          borderWidth: 1,
          borderColor: c.hairline,
          backgroundColor: c.background,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Wing height={18} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <LabelCaps>Hermes</LabelCaps>
        <Txt style={[type.small, { fontFamily: fonts.semibold }]}>{`Alerts for ${route.name}`}</Txt>
        <Txt muted style={type.small}>
          {kinds}
        </Txt>
      </View>
    </View>
  )
}

// ——— The tour: the page dims, the control stays lit, a card at the foot says what it is ———

const MARGIN = 16
const PAD = 6
const DIM = 'rgba(22, 11, 8, 0.62)'

type Box = { x: number; y: number; width: number; height: number }

function measure(view: ComponentRef<typeof View> | null): Promise<Box | null> {
  return new Promise((resolve) => {
    if (!view) return resolve(null)
    view.measureInWindow((x, y, width, height) => resolve(width > 0 && height > 0 ? { x, y, width, height } : null))
  })
}

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))

function Tour({
  stops: initialStops,
  targets,
  scrollBy,
  openScore,
  onFinish,
  onSkip,
}: {
  stops: TourStop[]
  targets: Record<TourTarget, TargetRef>
  scrollBy: (dy: number) => void
  openScore: (open: boolean) => void
  onFinish: () => void
  onSkip: () => void
}) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  // The tour keeps the words it started with, so a rate refresh never moves it mid-way
  const [stops] = useState(initialStops)
  const [index, setIndex] = useState(0)
  const [spot, setSpot] = useState<Box | null>(null)
  const [cardHeight, setCardHeight] = useState(240)
  const stop = stops[index]
  const last = index === stops.length - 1
  const latest = useRef({ onFinish, scrollBy, openScore, cardHeight })
  useEffect(() => {
    latest.current = { onFinish, scrollBy, openScore, cardHeight }
  })

  // Each stop jumps its control into the room the card leaves, then lights it
  useEffect(() => {
    let live = true
    void (async () => {
      setSpot(null)
      if (stop.open) latest.current.openScore(true)
      await nextFrame()
      let box = await measure(targets[stop.target].current)
      if (!live) return
      if (!box) {
        // A control that isn't on screen right now (rates still loading) is passed over
        if (last) latest.current.onFinish()
        else setIndex((i) => i + 1)
        return
      }
      const roomTop = insets.top + 72
      const roomBottom = height - insets.bottom - latest.current.cardHeight - MARGIN * 2
      const room = roomBottom - roomTop
      if (box.y < roomTop || box.y + box.height > roomBottom) {
        const delta = box.height > room ? box.y - roomTop : box.y - (roomTop + (room - box.height) / 2)
        latest.current.scrollBy(delta)
        await nextFrame()
        box = (await measure(targets[stop.target].current)) ?? box
      }
      if (live) setSpot({ x: box.x - PAD, y: box.y - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 })
    })()
    return () => {
      live = false
    }
  }, [stop, last, targets, insets.top, insets.bottom, height])

  // The card sits at the foot, or at the top when the lit control fills the foot
  const atTop = spot ? spot.y + spot.height > height - insets.bottom - cardHeight - MARGIN * 2 : false
  const hole = spot
    ? `M0 0H${width}V${height}H0Z M${spot.x + radius.card} ${spot.y}H${spot.x + spot.width - radius.card}A${radius.card} ${radius.card} 0 0 1 ${spot.x + spot.width} ${spot.y + radius.card}V${spot.y + spot.height - radius.card}A${radius.card} ${radius.card} 0 0 1 ${spot.x + spot.width - radius.card} ${spot.y + spot.height}H${spot.x + radius.card}A${radius.card} ${radius.card} 0 0 1 ${spot.x} ${spot.y + spot.height - radius.card}V${spot.y + radius.card}A${radius.card} ${radius.card} 0 0 1 ${spot.x + radius.card} ${spot.y}Z`
    : `M0 0H${width}V${height}H0Z`

  return (
    <Modal
      transparent
      visible
      animationType="none"
      onRequestClose={onSkip}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <Animated.View entering={FadeIn.duration(motion.fade)} style={StyleSheet.absoluteFill}>
        <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path d={hole} fill={DIM} fillRule="evenodd" />
          {spot ? (
            <Rect
              x={spot.x}
              y={spot.y}
              width={spot.width}
              height={spot.height}
              rx={radius.card}
              fill="none"
              stroke={c.frame}
              strokeWidth={2}
            />
          ) : null}
        </Svg>
        {/* The page stays out of reach while the tour runs */}
        <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={() => {}} />

        <View
          onLayout={(event) => setCardHeight(event.nativeEvent.layout.height)}
          accessibilityViewIsModal
          style={{
            position: 'absolute',
            left: MARGIN,
            right: MARGIN,
            ...(atTop ? { top: insets.top + MARGIN } : { bottom: insets.bottom + MARGIN }),
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: c.gilt,
            backgroundColor: c.card,
            padding: 4,
            opacity: spot ? 1 : 0,
          }}
        >
          <Animated.View
            key={index}
            entering={FadeIn.duration(motion.fade)}
            style={{ borderRadius: radius.inset, borderWidth: 1, borderColor: c.hairline, padding: 16 }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
              <Serif size="title" style={{ flex: 1 }}>
                {stop.title}
              </Serif>
              <Pressable
                accessibilityRole="button"
                onPress={onSkip}
                hitSlop={10}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2 }}
              >
                <Txt muted style={type.small}>
                  Skip
                </Txt>
                <Ionicons name="close" size={14} color={c.muted} />
              </Pressable>
            </View>
            <Txt muted style={[type.small, { marginTop: 6 }]}>
              {stop.text}
            </Txt>
            {stop.link ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => {
                  const url = stop.link?.url
                  if (url) void Linking.openURL(url)
                }}
                hitSlop={8}
                style={{ alignSelf: 'flex-start', marginTop: 8 }}
              >
                <Txt style={[type.small, { color: c.ink, fontFamily: fonts.medium, textDecorationLine: 'underline' }]}>
                  {stop.link.label}
                </Txt>
              </Pressable>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 4, marginTop: 16 }}>
              {stops.map((_, i) => (
                <View
                  key={i}
                  style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: i <= index ? c.gilt : c.hairline }}
                />
              ))}
            </View>
            <View
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 }}
            >
              <View style={{ opacity: index === 0 ? 0 : 1 }} pointerEvents={index === 0 ? 'none' : 'auto'}>
                <Button kind="frame" size={36} onPress={() => setIndex((i) => i - 1)} icon="arrow-back">
                  Back
                </Button>
              </View>
              <Txt
                muted
                style={[type.small, tabular, { fontFamily: fonts.medium }]}
              >{`${index + 1} / ${stops.length}`}</Txt>
              <Button
                size={36}
                onPress={() => (last ? onFinish() : setIndex((i) => i + 1))}
                trailing={last ? undefined : '→'}
              >
                {last ? 'Done' : 'Next'}
              </Button>
            </View>
          </Animated.View>
        </View>
      </Animated.View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    alignSelf: 'stretch',
    marginTop: 24,
  },
})

// ——— Settings: how far the checklist got, and a way back to it after "Don't show again" ———

export function OnboardingSettings() {
  const state = useOnboarding()
  const doneCount = ONBOARDING_STEPS.filter((step) => state.done.includes(step)).length
  const allDone = doneCount === ONBOARDING_STEPS.length
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
      <View style={{ flex: 1 }}>
        <LabelCaps>Getting started</LabelCaps>
        <Txt muted style={[type.small, { marginTop: 4 }]}>
          {allDone ? 'All four steps done.' : `${doneCount} of ${ONBOARDING_STEPS.length} steps done.`}
        </Txt>
      </View>
      {!allDone ? (
        <Button
          kind="soft"
          size={36}
          onPress={() => {
            showOnboardingAgain()
            router.navigate('/')
          }}
        >
          Show checklist
        </Button>
      ) : null}
    </View>
  )
}
