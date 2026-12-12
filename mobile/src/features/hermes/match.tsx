import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'
import { createMMKV } from 'react-native-mmkv'

import { HERMES_SITE, type Route } from './api'
import { estimatedReturn, HORIZONS, horizonLong, type Horizon } from './live-quotes'
import { exitTight, isTopRated } from './routes'
import { fonts, radius, type, useTheme } from './theme'
import { Button, LabelCaps, Segmented, Sheet, Txt } from './ui'

// Match, as on the website (frontend/components/app/match.tsx): three answers (how much risk, how long, how soon the
// money may be needed) pick the routes that fit, ranked by what each leaves over that time at today's APY once the exit
// cost is taken off. The shorter the stay, the more a costly exit weighs, so a month favours lending and a year the
// highest APY. The answers stay on the phone.

export type MatchRisk = 'low' | 'moderate' | 'any'
export type MatchAccess = 'any-day' | 'can-wait'

export interface MatchPrefs {
  risk: MatchRisk
  horizon: Horizon
  access: MatchAccess
}

// The risk tier's own line: moderate from a Safety Score of 60
const MODERATE_MIN_SCORE = 60

const RISKS: { value: MatchRisk; label: string; short: string; hint: string }[] = [
  { value: 'low', label: 'Low', short: 'Low risk', hint: 'Top rated only: Safety 80 or more' },
  { value: 'moderate', label: 'Moderate', short: 'Up to moderate', hint: `Safety ${MODERATE_MIN_SCORE} or more` },
  { value: 'any', label: 'Any', short: 'Any risk', hint: 'Every route, scored or not' },
]

const ACCESS: { value: MatchAccess; label: string; hint: string }[] = [
  { value: 'any-day', label: 'Any day', hint: 'Leaves out reserves 95% or more borrowed' },
  { value: 'can-wait', label: 'It can wait', hint: 'Every route, however tight its exit' },
]

const HORIZON_SHORT: Record<Horizon, string> = { '1m': '1 mo', '6m': '6 mo', '1y': '1 yr' }

const storage = createMMKV({ id: 'hermes' })
const KEY = 'hermes.match'

export function readMatch(): MatchPrefs | null {
  try {
    const saved = JSON.parse(storage.getString(KEY) ?? 'null')
    if (
      RISKS.some((r) => r.value === saved?.risk) &&
      HORIZONS.some((h) => h.value === saved?.horizon) &&
      ACCESS.some((a) => a.value === saved?.access)
    ) {
      return { risk: saved.risk, horizon: saved.horizon, access: saved.access }
    }
  } catch {
    // A bad value: ask again
  }
  return null
}

export function saveMatch(prefs: MatchPrefs) {
  storage.set(KEY, JSON.stringify(prefs))
}

export function fitsMatch(route: Route, prefs: MatchPrefs): boolean {
  if (prefs.access === 'any-day' && exitTight(route)) return false
  if (prefs.risk === 'low') return isTopRated(route)
  if (prefs.risk === 'moderate') {
    return !!route.safety && route.safety.score >= MODERATE_MIN_SCORE && route.risk !== 'high'
  }
  return true
}

// What one token leaves over the horizon at today's APY, the exit cost taken off. Null while the exit cost loads.
const matchValue = (route: Route, horizon: Horizon) => estimatedReturn(route, 1, undefined, horizon)
const scoreOf = (route: Route) => route.safety?.score ?? -1

// Most left over the horizon first. A route whose exit cost hasn't loaded goes last. Ties go to the higher score.
export function compareMatch(horizon: Horizon) {
  return (a: Route, b: Route) => {
    const va = matchValue(a, horizon)
    const vb = matchValue(b, horizon)
    if (va === null || vb === null) return (va === null ? 1 : 0) - (vb === null ? 1 : 0) || scoreOf(b) - scoreOf(a)
    return vb - va || scoreOf(b) - scoreOf(a)
  }
}

// "Low risk · 1 yr · Any day"
export function matchSummary(prefs: MatchPrefs): string {
  const risk = RISKS.find((r) => r.value === prefs.risk)!.short
  const access = ACCESS.find((a) => a.value === prefs.access)!.label
  return `${risk} · ${HORIZON_SHORT[prefs.horizon]} · ${access}`
}

// The answers in place of the Top rated toggle while Match sorts the list. Tapping it opens the questions again.
export function MatchChip({ prefs, onChange, fill }: { prefs: MatchPrefs; onChange: () => void; fill?: string }) {
  const { c } = useTheme()
  return (
    <View style={{ padding: 2, borderRadius: 18, backgroundColor: fill ?? c.background, alignSelf: 'flex-start' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Your answers: ${matchSummary(prefs)}. Change`}
        onPress={onChange}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          height: 32,
          borderRadius: 16,
          paddingHorizontal: 14,
          backgroundColor: pressed ? c.secondary : 'transparent',
        })}
      >
        <Ionicons name="options-outline" size={14} color={c.muted} />
        <Text
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={{ ...type.small, fontFamily: fonts.medium, color: c.foreground }}
        >
          {matchSummary(prefs)}
        </Text>
      </Pressable>
    </View>
  )
}

// One line under the list's header: why the order is what it is
export function MatchNote({ horizon }: { horizon: Horizon }) {
  const { c } = useTheme()
  return (
    <Txt muted style={type.small}>
      {`Ranked by what’s left after ${horizonLong(horizon)}, exit costs taken off. `}
      <Text
        accessibilityRole="link"
        style={{ ...type.small, fontFamily: fonts.medium, color: c.ink }}
        onPress={() => void Linking.openURL(`${HERMES_SITE}/docs/match`)}
      >
        How it works
      </Text>
    </Txt>
  )
}

function Question<T extends string>({
  title,
  options,
  value,
  onChange,
}: {
  title: string
  options: { value: T; label: string; hint?: string }[]
  value: T
  onChange: (value: T) => void
}) {
  const { c } = useTheme()
  return (
    <View style={{ gap: 8 }}>
      <LabelCaps>{title}</LabelCaps>
      <View accessibilityRole="radiogroup" accessibilityLabel={title} style={{ flexDirection: 'row', gap: 6 }}>
        {options.map((option) => {
          const on = option.value === value
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(option.value)}
              style={{
                flex: 1,
                minHeight: 44,
                gap: 2,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: radius.row,
                borderWidth: 1,
                borderColor: on ? c.foreground : c.hairline,
                backgroundColor: on ? c.secondary : c.background,
              }}
            >
              <Txt style={{ fontFamily: fonts.semibold }}>{option.label}</Txt>
              {option.hint ? (
                <Txt muted style={type.micro}>
                  {option.hint}
                </Txt>
              ) : null}
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

// The three questions in a sheet. The button counts the token's routes that fit, so an answer that leaves none shows
// before the list empties.
export function MatchSheet({
  open,
  onClose,
  initial,
  routes,
  token,
  onSave,
}: {
  open: boolean
  onClose: () => void
  initial: MatchPrefs
  routes: Route[] // every route for the token
  token: string
  onSave: (prefs: MatchPrefs) => void
}) {
  const { c } = useTheme()
  const [prefs, setPrefs] = useState(initial)
  const [openedWith, setOpenedWith] = useState(open)
  // Each time the sheet opens it starts from the saved answers
  if (open !== openedWith) {
    setOpenedWith(open)
    if (open) setPrefs(initial)
  }
  const count = routes.filter((route) => fitsMatch(route, prefs)).length
  return (
    <Sheet open={open} onClose={onClose} title="Match routes to you">
      <View style={{ gap: 18 }}>
        <Txt muted style={[type.small, { marginTop: -8 }]}>
          Three questions. Your answers stay on this phone.
        </Txt>
        <Question
          title="How much risk?"
          options={RISKS}
          value={prefs.risk}
          onChange={(risk) => setPrefs({ ...prefs, risk })}
        />
        <View style={{ gap: 8 }}>
          <LabelCaps>How long will you leave it?</LabelCaps>
          <Segmented
            label="How long will you leave it?"
            size={40}
            options={HORIZONS.map((h) => ({ value: h.value, label: h.long }))}
            value={prefs.horizon}
            onChange={(horizon) => setPrefs({ ...prefs, horizon })}
          />
        </View>
        <Question
          title="When might you need it back?"
          options={ACCESS}
          value={prefs.access}
          onChange={(access) => setPrefs({ ...prefs, access })}
        />
        <Txt muted style={type.small}>
          {`The routes that fit are ranked by what each leaves after ${horizonLong(prefs.horizon)} at today’s APY, the cost of getting out taken off. Rates move, so it’s today’s picture, not a promise.`}
        </Txt>
        {count === 0 ? (
          <Txt style={{ ...type.small, color: c.warning, textAlign: 'center' }}>
            {`No ${token} route fits these answers right now.`}
          </Txt>
        ) : null}
        <Button size={52} disabled={count === 0} onPress={() => onSave(prefs)}>
          {count === 0 ? 'No match' : `Show ${count} ${token} ${count === 1 ? 'match' : 'matches'}`}
        </Button>
      </View>
    </Sheet>
  )
}
