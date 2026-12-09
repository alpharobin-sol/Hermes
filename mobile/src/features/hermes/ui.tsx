import type { ReactNode } from 'react'
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type RefreshControlProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import type { Attribution, PegState, Status } from './api'
import { STATE_WORDS } from './format'
import { colors, fonts, radius, tabular, type } from './theme'

const LOGOS: Record<string, number> = {
  jito: require('../../../assets/protocols/jito.png'),
  marinade: require('../../../assets/protocols/marinade.png'),
  jpool: require('../../../assets/protocols/jpool.png'),
  sanctum: require('../../../assets/protocols/sanctum.png'),
  blazestake: require('../../../assets/protocols/blazestake.png'),
  binance: require('../../../assets/protocols/binance.png'),
  jupiter: require('../../../assets/protocols/jupiter.png'),
  drift: require('../../../assets/protocols/drift.png'),
  helius: require('../../../assets/protocols/helius.png'),
  bybit: require('../../../assets/protocols/bybit.png'),
  kamino: require('../../../assets/protocols/kamino.png'),
  project0: require('../../../assets/protocols/project0.png'),
  steakhouse: require('../../../assets/protocols/steakhouse.png'),
}
const LOGO_KEYS = Object.keys(LOGOS).sort((a, b) => b.length - a.length)

export function routeLogo(routeId: string): number | null {
  const key = LOGO_KEYS.find((k) => routeId === k || routeId.startsWith(`${k}-`))
  return key ? LOGOS[key] : null
}

export function Logo({ routeId, size = 40 }: { routeId: string; size?: number }) {
  const source = routeLogo(routeId)
  return (
    <View style={[styles.logo, { width: size, height: size, borderRadius: size / 2 }]}>
      {source ? (
        <Image source={source} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
      ) : (
        <Txt style={{ ...type.small, fontFamily: fonts.semibold }}>{routeId.slice(0, 2).toUpperCase()}</Txt>
      )}
    </View>
  )
}

export function Txt({
  children,
  style,
  muted,
  numberOfLines,
}: {
  children: ReactNode
  style?: StyleProp<TextStyle>
  muted?: boolean
  numberOfLines?: number
}) {
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[styles.text, muted && { color: colors.muted }, style]}
      maxFontSizeMultiplier={1.6}
    >
      {children}
    </Text>
  )
}

export function Num({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Txt style={[tabular, style]}>{children}</Txt>
}

// A page: safe area on top, the content scrolling under it
export function Screen({
  children,
  refreshControl,
}: {
  children: ReactNode
  refreshControl?: React.ReactElement<RefreshControlProps>
}) {
  const insets = useSafeAreaInsets()
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: 32, paddingHorizontal: 16, gap: 16 }}
      refreshControl={refreshControl}
    >
      {children}
    </ScrollView>
  )
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <Txt style={styles.eyebrow}>{children}</Txt>
}

export function Heading({ children }: { children: ReactNode }) {
  return <Txt style={styles.heading}>{children}</Txt>
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>
}

export function StatePill({ state }: { state: PegState }) {
  const words = STATE_WORDS[state]
  return (
    <View style={[styles.pill, { backgroundColor: words.surface, borderColor: words.line }]}>
      <View style={[styles.dot, { backgroundColor: words.color }]} />
      <Txt style={[styles.pillText, { color: words.color }]}>{words.label}</Txt>
    </View>
  )
}

// One teal button per screen: the screen's main action
export function Button({
  children,
  onPress,
  kind = 'teal',
  disabled,
  busy,
}: {
  children: ReactNode
  onPress: () => void
  kind?: 'teal' | 'soft' | 'frame'
  disabled?: boolean
  busy?: boolean
}) {
  const teal = kind === 'teal'
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        teal && { backgroundColor: colors.teal },
        kind === 'soft' && { backgroundColor: colors.secondary },
        kind === 'frame' && { borderWidth: 1, borderColor: colors.hairline },
        (disabled || busy) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
      ]}
    >
      {busy ? <ActivityIndicator color={teal ? colors.tealInk : colors.foreground} /> : null}
      <Txt style={[styles.buttonText, { color: teal ? colors.tealInk : colors.foreground }]}>{children}</Txt>
    </Pressable>
  )
}

// CoinGecko's credit, placed with the prices it covers
export function CoinGeckoCredit({ attribution, extra }: { attribution?: Attribution; extra?: string }) {
  const url = attribution?.url ?? 'https://www.coingecko.com/en/api/?utm_source=hermes&utm_medium=referral'
  return (
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(url)} hitSlop={8}>
      <Txt muted style={{ ...type.micro }}>
        Price data by{' '}
        <Txt style={{ ...type.micro, color: colors.foreground, textDecorationLine: 'underline' }}>CoinGecko</Txt>
        {extra ? ` · ${extra}` : ''}
      </Txt>
    </Pressable>
  )
}

export function Notice({ children, tone = 'warning' }: { children: ReactNode; tone?: 'warning' | 'destructive' }) {
  const warning = tone === 'warning'
  return (
    <View
      style={[
        styles.notice,
        {
          backgroundColor: warning ? colors.warningSurface : colors.destructiveSurface,
          borderColor: warning ? colors.warningLine : colors.destructiveLine,
        },
      ]}
    >
      <Txt style={{ ...type.small, color: warning ? colors.warning : colors.destructive }}>{children}</Txt>
    </View>
  )
}

// Toggles are pills in a pill, as on the site: the page's background with the picked pill filled
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  label: string
  disabled?: boolean
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.segmented}>
      {options.map((option) => {
        const on = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled }}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={[styles.segment, on && { backgroundColor: colors.secondary }]}
          >
            <Txt
              numberOfLines={1}
              style={{ ...type.small, fontFamily: fonts.semibold, color: on ? colors.foreground : colors.muted }}
            >
              {option.label}
            </Txt>
          </Pressable>
        )
      })}
    </View>
  )
}

// A small label beside a name. best: the highest APY among the routes shown
export function Tag({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'best' | 'top' }) {
  return (
    <View
      style={[
        styles.tag,
        tone === 'best' && { backgroundColor: colors.teal },
        tone === 'top' && { backgroundColor: colors.accent },
      ]}
    >
      <Txt
        numberOfLines={1}
        style={{
          ...type.micro,
          fontFamily: fonts.semibold,
          color: tone === 'best' ? colors.tealInk : colors.foreground,
        }}
      >
        {children}
      </Txt>
    </View>
  )
}

// What the admin has switched on for everyone, in one line under the header, as on the site
export function StatusLine({ status }: { status: Status }) {
  const text = status.maintenance.on
    ? (status.maintenance.message ??
      'Hermes is under maintenance. Deposits and quotes are paused, withdrawals stay open.')
    : !status.deposits.open
      ? `Deposits are paused${status.deposits.reason ? `: ${status.deposits.reason}` : '.'} Withdrawals stay open.`
      : (status.banner?.text ?? null)
  if (!text) return null
  const critical = status.maintenance.on || !status.deposits.open || status.banner?.tone === 'critical'
  return <Notice tone={critical ? 'destructive' : 'warning'}>{text}</Notice>
}

export function Row({
  label,
  value,
  valueStyle,
}: {
  label: string
  value: ReactNode
  valueStyle?: StyleProp<TextStyle>
}) {
  return (
    <View style={styles.row}>
      <Txt muted style={type.small}>
        {label}
      </Txt>
      <Num style={[{ ...type.small, fontFamily: fonts.medium, flexShrink: 1, textAlign: 'right' }, valueStyle]}>
        {value}
      </Num>
    </View>
  )
}

export function Loading() {
  return (
    <View style={{ paddingVertical: 48, alignItems: 'center' }}>
      <ActivityIndicator color={colors.muted} />
    </View>
  )
}

const styles = StyleSheet.create({
  text: { color: colors.foreground, fontFamily: fonts.regular, ...type.body },
  eyebrow: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 0.66,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  heading: { fontFamily: fonts.serif, ...type.heading, color: colors.foreground },
  card: { backgroundColor: colors.card, borderRadius: radius.card, padding: 20, gap: 12 },
  logo: { backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 24,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 16 },
  button: {
    height: 48,
    borderRadius: 24,
    paddingHorizontal: 24,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontFamily: fonts.semibold, ...type.body },
  notice: { borderRadius: radius.row, borderWidth: 1, padding: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  segmented: { flexDirection: 'row', backgroundColor: colors.plate, borderRadius: 20, padding: 2 },
  segment: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  tag: {
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 8,
    justifyContent: 'center',
    backgroundColor: colors.secondary,
  },
})
