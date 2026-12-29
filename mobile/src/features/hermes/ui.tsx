import Ionicons from '@expo/vector-icons/Ionicons'
import { marketSourceUrl } from './market-source'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router } from 'expo-router'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AccessibilityInfo,
  ActivityIndicator,
  Image,
  Linking,
  Modal,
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
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path, SvgXml } from 'react-native-svg'

import { get, type Attribution, type PegState, type Status } from './api'
import { solMark, talaEmpty, usdcMark } from './art-svg'
import { shortAddress, stateWords } from './format'
import { fonts, MAT, motion, radius, tabular, type, useTheme } from './theme'
import { WING_PATH, WORD_PATH } from './wordmark-path'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'

// Hermes's brand kit for the app, after design-system/ and the website: the plaque and the arch, Roman capitals over
// each section, pills for every button and toggle, protocol logos in circles, and live numbers in Inter's tabular
// figures. Every colour comes from the theme, so Night and Aurora both read right.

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
  nysa: require('../../../assets/protocols/nysa.png'),
  hastra: require('../../../assets/protocols/hastra.png'),
  onre: require('../../../assets/protocols/onre.png'),
}
const LOGO_KEYS = Object.keys(LOGOS).sort((a, b) => b.length - a.length)

export function routeLogo(routeId: string): number | null {
  const key = LOGO_KEYS.find((k) => routeId === k || routeId.startsWith(`${k}-`))
  return key ? LOGOS[key] : null
}

// ——— Type ———

// Text in Inter, in the text colour unless muted. Large system text grows it, up to a point the layout holds.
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
  const { c } = useTheme()
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[{ color: muted ? c.muted : c.foreground, fontFamily: fonts.regular, ...type.body }, style]}
      maxFontSizeMultiplier={1.3}
    >
      {children}
    </Text>
  )
}

// A live number: Inter semibold, tabular figures, so rates line up and hold their width as they refresh
export function Num({
  children,
  style,
  numberOfLines,
}: {
  children: ReactNode
  style?: StyleProp<TextStyle>
  numberOfLines?: number
}) {
  return (
    <Txt numberOfLines={numberOfLines} style={[{ fontFamily: fonts.semibold }, tabular, style]}>
      {children}
    </Txt>
  )
}

// A headline in Cormorant, never under 20px
export function Serif({
  children,
  size = 'heading',
  muted,
  style,
}: {
  children: ReactNode
  size?: 'title' | 'heading' | 'displaySm' | 'display'
  muted?: boolean
  style?: StyleProp<TextStyle>
}) {
  const { c } = useTheme()
  return (
    <Text
      maxFontSizeMultiplier={1.2}
      style={[
        { fontFamily: fonts.serif, color: muted ? c.muted : c.foreground, ...type[size], letterSpacing: -0.1 },
        style,
      ]}
    >
      {children}
    </Text>
  )
}

// The Roman capitals over a section: Cormorant capitals, spaced wide, in the ornament colour
export function Eyebrow({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme()
  return (
    <Text
      maxFontSizeMultiplier={1.2}
      style={[
        { fontFamily: fonts.serif, fontSize: 15, lineHeight: 20, letterSpacing: 2.1, color: c.ornament },
        { textTransform: 'uppercase' },
        style,
      ]}
    >
      {children}
    </Text>
  )
}

// The eyebrow in a framed pill with the diamond, as over each section of the website
export function EyebrowPill({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={[s.eyebrowPill, { borderColor: c.frame }]}>
      {icon ?? <Diamond />}
      <Eyebrow style={{ fontSize: 13, lineHeight: 18, letterSpacing: 1.8 }}>{children}</Eyebrow>
    </View>
  )
}

// Field labels and column heads: short capitals in Inter
export function LabelCaps({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme()
  return (
    <Text
      maxFontSizeMultiplier={1.2}
      style={[
        { fontFamily: fonts.semibold, ...type.micro, letterSpacing: 0.66, color: c.muted },
        { textTransform: 'uppercase' },
        style,
      ]}
    >
      {children}
    </Text>
  )
}

// The bullet, the divider and the Top rated mark: a small square turned 45°, in gilt
export function Diamond({ size = 6, color }: { size?: number; color?: string }) {
  const { c } = useTheme()
  return (
    <View style={{ width: size, height: size, backgroundColor: color ?? c.gilt, transform: [{ rotate: '45deg' }] }} />
  )
}

// A short line with a diamond before it, like the website's facts under a button
export function Fact({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Diamond />
      <Txt style={type.small}>{children}</Txt>
    </View>
  )
}

// ——— Frames ———

// Inside a card (a route's Details on Home), sections drop their framing the way the website's in-card view does: a
// plaque is a plain card fill on the Details' darker ground, so the plate boxes inside it still show, and a section's
// head is a short title, so nothing frames a frame
const InCardContext = createContext(false)
export function InCard({ children }: { children: ReactNode }) {
  return <InCardContext.Provider value>{children}</InCardContext.Provider>
}

// The plaque: an outer frame, a 4px mat in the card's fill, an inner hairline. With arch, its top corners turn into
// the fresco's curve. Every panel that holds live content sits in one.
export function Plaque({
  children,
  arch,
  style,
  innerStyle,
  top,
  bottom,
}: {
  children: ReactNode
  arch?: number
  style?: StyleProp<ViewStyle>
  innerStyle?: StyleProp<ViewStyle>
  top?: ReactNode // drawn edge to edge in the arch, before the padded content: the fresco
  bottom?: ReactNode // edge to edge after it: ruled stat cells
}) {
  const { c } = useTheme()
  const inCard = useContext(InCardContext)
  const outer = radius.card
  const curve = arch ?? outer
  if (inCard) {
    return (
      <View style={[{ backgroundColor: c.card, borderRadius: radius.field, overflow: 'hidden' }, style]}>
        {top}
        <View style={[{ padding: 16, gap: 14 }, innerStyle]}>{children}</View>
        {bottom}
      </View>
    )
  }
  return (
    <View
      style={[
        {
          backgroundColor: c.card,
          borderColor: c.frame,
          borderWidth: 1,
          padding: MAT,
          borderRadius: outer,
          borderTopLeftRadius: curve,
          borderTopRightRadius: curve,
        },
        style,
      ]}
    >
      <View
        style={{
          borderColor: c.hairline,
          borderWidth: 1,
          borderRadius: outer - MAT,
          borderTopLeftRadius: curve - MAT,
          borderTopRightRadius: curve - MAT,
          overflow: 'hidden',
        }}
      >
        {top}
        <View style={[{ padding: 20, gap: 16 }, innerStyle]}>{children}</View>
        {bottom}
      </View>
    </View>
  )
}

// A working surface: the card's fill and no inner rule, its edge a hairline in Aurora and fill alone in Night
export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c, name } = useTheme()
  return (
    <View
      style={[
        {
          backgroundColor: c.card,
          borderRadius: radius.card,
          borderWidth: 1,
          borderColor: name === 'aurora' ? c.hairline : 'transparent',
          padding: 20,
          gap: 16,
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}

// A box inside a card: what lands, a quote, a list. A fill, never a line.
export function Field({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme()
  return (
    <View style={[{ backgroundColor: c.plate, borderRadius: radius.field, padding: 16, gap: 10 }, style]}>
      {children}
    </View>
  )
}

// A rule across a card, with the diamond in its middle
export function Rule() {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: c.hairline }} />
      <Diamond />
      <View style={{ flex: 1, height: 1, backgroundColor: c.hairline }} />
    </View>
  )
}

// ——— Pills ———

// Every button is a pill, its radius half its height. A text side takes the curve's optical allowance,
// radius × (1 − π/4), so the label sits where the eye expects. One teal button per screen.
const OPTICAL = 1 - Math.PI / 4

export function Button({
  children,
  onPress,
  kind = 'teal',
  size = 48,
  disabled,
  busy,
  icon,
  trailing,
  style,
  accessibilityLabel,
}: {
  children: ReactNode
  onPress: () => void
  kind?: 'teal' | 'soft' | 'frame'
  size?: 32 | 36 | 40 | 44 | 48 | 52
  disabled?: boolean
  busy?: boolean
  icon?: keyof typeof Ionicons.glyphMap
  trailing?: string // a plain glyph after the label: ↗ or ›
  style?: StyleProp<ViewStyle>
  accessibilityLabel?: string
}) {
  const { c } = useTheme()
  const r = size / 2
  const teal = kind === 'teal'
  const ink = teal ? c.tealInk : c.foreground
  const text = size <= 36 ? type.small : type.body
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        {
          height: size,
          borderRadius: r,
          paddingHorizontal: Math.round((size >= 44 ? 20 : 14) + r * OPTICAL),
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        },
        teal && { backgroundColor: c.teal },
        kind === 'soft' && { backgroundColor: c.secondary },
        kind === 'frame' && { borderWidth: 1, borderColor: c.frame },
        kind === 'frame' && pressed && { backgroundColor: c.secondary },
        (disabled || busy) && { opacity: 0.5 },
        pressed && kind !== 'frame' && { opacity: 0.85 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={ink} /> : null}
      {icon && !busy ? <Ionicons name={icon} size={size <= 36 ? 16 : 18} color={ink} /> : null}
      <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ fontFamily: fonts.semibold, ...text, color: ink }}>
        {children}
        {trailing ? ` ${trailing}` : ''}
      </Text>
    </Pressable>
  )
}

// A circle holding one icon: back, close, refresh
export function IconButton({
  icon,
  onPress,
  label,
  size = 40,
}: {
  icon: keyof typeof Ionicons.glyphMap
  onPress: () => void
  label: string
  size?: number
}) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: pressed ? c.hairline : c.secondary,
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      <Ionicons name={icon} size={size * 0.45} color={c.foreground} />
    </Pressable>
  )
}

// Toggles are pills in a pill: the page's ground with a 2px mat, the picked pill filled
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled,
  size = 36,
  fill,
  fit,
  strong,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  label: string
  disabled?: boolean
  size?: 28 | 32 | 36 | 40
  fill?: string
  fit?: boolean // as wide as its labels, not the row
  strong?: boolean // the picked one filled in the text colour, as a chart's range is
}) {
  const { c } = useTheme()
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        gap: 2,
        padding: 2,
        borderRadius: size / 2 + 2,
        backgroundColor: fill ?? c.background,
        alignSelf: fit ? 'flex-start' : undefined,
      }}
    >
      {options.map((option) => {
        const on = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled }}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={{
              flex: fit ? undefined : 1,
              height: size,
              borderRadius: size / 2,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: fit ? (size <= 28 ? 12 : 14) : 10,
              backgroundColor: on ? (strong ? c.foreground : c.secondary) : 'transparent',
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
              style={{
                ...type.small,
                fontFamily: fonts.semibold,
                color: on ? (strong ? c.background : c.foreground) : c.muted,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

// A small label beside a name. best: the highest APY among the routes shown; top: Top rated, with the diamond
export function Tag({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'best' | 'top' }) {
  const { c } = useTheme()
  return (
    <View
      style={[
        s.tag,
        { backgroundColor: tone === 'best' ? c.inkSurface : tone === 'top' ? c.accent : c.secondary },
        tone === 'top' && { borderWidth: 1, borderColor: c.frame },
      ]}
    >
      {tone === 'top' ? <Diamond size={5} /> : null}
      <Text
        maxFontSizeMultiplier={1.2}
        numberOfLines={1}
        style={{ ...type.micro, fontFamily: fonts.semibold, color: tone === 'best' ? c.ink : c.foreground }}
      >
        {children}
      </Text>
    </View>
  )
}

// The network the app deposits on: mainnet beta, real funds
export function NetworkPill() {
  const { c } = useTheme()
  return (
    <View style={[s.tag, { height: 32, paddingHorizontal: 14, gap: 8, backgroundColor: c.secondary }]}>
      <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: c.betaDot }} />
      <Text maxFontSizeMultiplier={1.2} style={{ ...type.small, fontFamily: fonts.medium, color: c.foreground }}>
        Mainnet beta
      </Text>
    </View>
  )
}

// The Safety Score's tier colour: olive from 80, amber from 60, terracotta under
export function scoreColor(c: ReturnType<typeof useTheme>['c'], score: number | null | undefined): string {
  if (typeof score !== 'number') return c.muted
  return score >= 80 ? c.success : score >= 60 ? c.warning : c.destructive
}

// "Safety 93" with its tier dot, beside the number so colour never stands alone
export function SafetyText({ score, style }: { score: number | null | undefined; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: scoreColor(c, score) }} />
      <Txt muted style={[{ ...type.small }, tabular, style]} numberOfLines={1}>
        {typeof score === 'number' ? `Safety ${score}` : 'Not scored'}
      </Txt>
    </View>
  )
}

// A score part's meter: a thin bar in the tier's colour
export function Meter({ share, color }: { share: number; color?: string }) {
  const { c } = useTheme()
  return (
    <View style={{ height: 4, borderRadius: 2, backgroundColor: c.secondary, overflow: 'hidden' }}>
      <View
        style={{
          height: 4,
          borderRadius: 2,
          width: `${Math.max(0, Math.min(1, share)) * 100}%`,
          backgroundColor: color ?? c.gilt,
        }}
      />
    </View>
  )
}

// ——— Marks ———

export function Logo({ routeId, size = 40 }: { routeId: string; size?: number }) {
  const { c } = useTheme()
  const source = routeLogo(routeId)
  // A claim link of the wallet's own token (token-SOL, token-USDC, token-JupUSD) shows that token's mark
  if (routeId.startsWith('token-')) return <TokenMark token={routeId.slice(6)} size={size} />
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: c.secondary,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {source ? (
        <Image source={source} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
      ) : (
        <Txt style={{ ...type.small, fontFamily: fonts.semibold }}>{routeId.slice(0, 2).toUpperCase()}</Txt>
      )}
      {/* A hairline ring over the edge, so a black or white logo still reads on either theme */}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: 1, borderColor: c.hairline }]}
      />
    </View>
  )
}

const JUPUSD_MARK = require('../../../assets/tokens/jupusd.png')

export function TokenMark({ token, size = 24 }: { token: string; size?: number }) {
  // JupUSD's mark is Jupiter's own image, from its token list
  if (token === 'JupUSD')
    return <Image source={JUPUSD_MARK} style={{ width: size, height: size, borderRadius: size / 2 }} />
  const xml = token === 'SOL' ? solMark : token === 'USDC' ? usdcMark : null
  if (!xml) return <View style={{ width: size, height: size }} />
  return <SvgXml xml={xml} width={size} height={size} />
}

// The Hermes wordmark from the vector master: the teal wing and the word in the text colour
export function Wordmark({ height = 24 }: { height?: number }) {
  const { c } = useTheme()
  return (
    <Svg width={(height * 695.67) / 120} height={height} viewBox="0 0 695.67 120" accessibilityLabel="Hermes">
      <Path fill="#1AB5B7" d={WING_PATH} />
      <Path fill={c.foreground} d={WORD_PATH} />
    </Svg>
  )
}

export function Tala({ size = 120 }: { size?: number }) {
  return <SvgXml xml={talaEmpty} width={size} height={(size * 660) / 630} />
}

// The fresco in an arch: Reni's Aurora with the Hermes mark as Apollo, cut to the plaque's curve
export function Fresco({ height = 132 }: { height?: number }) {
  return (
    <Image
      source={require('../../../assets/images/aurora-banner.jpg')}
      style={{ width: '100%', height }}
      resizeMode="cover"
      accessibilityIgnoresInvertColors
      accessible={false}
    />
  )
}

// ——— Notes ———

// Tells a screen reader something once per key: the quote for an amount, a step of a payment, how it ended. A refresh
// with the same key stays quiet.
export function useSpoken(key: string | null, text: string) {
  const said = useRef<string | null>(null)
  useEffect(() => {
    if (key === said.current) return
    said.current = key
    if (key && text) AccessibilityInfo.announceForAccessibility(text)
  }, [key, text])
}

// Each step of a payment in the words a screen reader is given. Errors speak through their Notice.
export function stepWords(status: string, done: string): string {
  if (status.endsWith('signing')) return 'Approve in your wallet.'
  if (status.endsWith('confirming') || status === 'landing') return 'Sent. Confirming.'
  if (status === 'building' || status === 'finishing') return 'Building the transaction.'
  if (status === 'rent-ready' || status === 'step2-ready' || status === 'next-ready') {
    return 'Ready to sign. Opening the account has a one-time cost, shown here.'
  }
  if (status === 'success' || status === 'done') return done
  if (status === 'unknown') return "Hermes can't tell yet whether it went out. Check before trying again."
  return ''
}

export function Notice({
  children,
  tone = 'warning',
}: {
  children: ReactNode
  tone?: 'warning' | 'destructive' | 'ink'
}) {
  const { c } = useTheme()
  // An error is said as it appears
  const alarm = tone === 'destructive' && typeof children === 'string' ? children : null
  useSpoken(alarm, alarm ?? '')
  const tones = {
    warning: { bg: c.warningSurface, line: c.warningLine, ink: c.warning, icon: 'alert-circle-outline' as const },
    destructive: {
      bg: c.destructiveSurface,
      line: c.destructiveLine,
      ink: c.destructive,
      icon: 'warning-outline' as const,
    },
    ink: { bg: c.inkSurface, line: c.inkLine, ink: c.ink, icon: 'information-circle-outline' as const },
  }[tone]
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 10,
        backgroundColor: tones.bg,
        borderColor: tones.line,
        borderWidth: 1,
        borderRadius: radius.row,
        padding: 12,
      }}
    >
      <Ionicons name={tones.icon} size={16} color={tones.ink} style={{ marginTop: 2 }} />
      <Txt style={{ ...type.small, color: tones.ink, flex: 1 }}>{children}</Txt>
    </View>
  )
}

// What the admin has switched on for everyone, in one line, as on the site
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

export function StatePill({ state }: { state: PegState }) {
  const { c } = useTheme()
  const words = stateWords(c)[state]
  return (
    <View
      style={[s.tag, { height: 26, gap: 6, backgroundColor: words.surface, borderWidth: 1, borderColor: words.line }]}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: words.color }} />
      <Text maxFontSizeMultiplier={1.2} style={{ ...type.micro, fontFamily: fonts.semibold, color: words.color }}>
        {words.label}
      </Text>
    </View>
  )
}

// A label and its value on one line, the value in tabular figures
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
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 16 }}>
      <Txt muted style={type.small}>
        {label}
      </Txt>
      <Num style={[{ ...type.small, flexShrink: 1, textAlign: 'right' }, valueStyle]}>{value}</Num>
    </View>
  )
}

// Live numbers in ruled cells, two to a row, as under the website's route page plaque
export function StatGrid({ cells }: { cells: { label: string; value: ReactNode; note?: ReactNode }[] }) {
  const { c } = useTheme()
  const rows: (typeof cells)[] = []
  for (let i = 0; i < cells.length; i += 2) rows.push(cells.slice(i, i + 2))
  return (
    <View style={{ borderTopWidth: 1, borderColor: c.hairline }}>
      {rows.map((row, index) => (
        <View
          key={index}
          style={{ flexDirection: 'row', borderBottomWidth: index < rows.length - 1 ? 1 : 0, borderColor: c.hairline }}
        >
          {row.map((cell, i) => (
            <View
              key={cell.label}
              style={{
                flex: 1,
                paddingVertical: 16,
                paddingHorizontal: 16,
                gap: 4,
                borderLeftWidth: i === 1 ? 1 : 0,
                borderColor: c.hairline,
              }}
            >
              <LabelCaps>{cell.label}</LabelCaps>
              {typeof cell.value === 'string' ? (
                <Num style={{ ...type.title }} numberOfLines={1}>
                  {cell.value}
                </Num>
              ) : (
                cell.value
              )}
              {cell.note ? (
                typeof cell.note === 'string' ? (
                  <Txt muted style={type.small}>
                    {cell.note}
                  </Txt>
                ) : (
                  cell.note
                )
              ) : null}
            </View>
          ))}
          {row.length === 1 ? <View style={{ flex: 1, borderLeftWidth: 1, borderColor: c.hairline }} /> : null}
        </View>
      ))}
    </View>
  )
}

// A section's head: the eyebrow pill, a Cormorant title, and a line under it
export function SectionHead({ eyebrow, title, line }: { eyebrow: string; title?: string; line?: ReactNode }) {
  const inCard = useContext(InCardContext)
  if (inCard) {
    return (
      <View style={{ gap: 6 }}>
        {title ? (
          <Txt style={{ ...type.lead, fontFamily: fonts.semibold }}>{title}</Txt>
        ) : (
          <LabelCaps>{eyebrow}</LabelCaps>
        )}
        {line ? (
          <Txt muted style={type.small}>
            {line}
          </Txt>
        ) : null}
      </View>
    )
  }
  return (
    <View style={{ gap: 12, alignItems: 'flex-start' }}>
      <EyebrowPill>{eyebrow}</EyebrowPill>
      {title ? <Serif size="heading">{title}</Serif> : null}
      {line ? (
        <Txt muted style={type.small}>
          {line}
        </Txt>
      ) : null}
    </View>
  )
}

// CoinGecko's attribution, the way the owner picked from CoinGecko's attribution guide (15 Dec 2026): "Data powered
// by" beside CoinGecko's logo, linked to CoinGecko, close to the data it covers. The logos are CoinGecko's Brand Kit
// files, unchanged: CG-Lockup.png (white wordmark) on Night and CG-Lockup-2.png (dark wordmark) on Aurora.
export const COINGECKO_URL = 'https://www.coingecko.com/en/api/?utm_source=hermes&utm_medium=referral'
const COINGECKO_ON_DARK = require('../../../assets/images/coingecko-on-dark.png')
const COINGECKO_ON_LIGHT = require('../../../assets/images/coingecko-on-light.png')
// The lockup is 2000 by 438. At 18 high its wordmark's lowercase letters sit level with 11px text
const COINGECKO_RATIO = 2000 / 438

export function CoinGeckoLogo({ height = 18 }: { height?: number }) {
  const { name } = useTheme()
  return (
    <Image
      source={name === 'aurora' ? COINGECKO_ON_LIGHT : COINGECKO_ON_DARK}
      style={{ height, width: Math.round(height * COINGECKO_RATIO) }}
      resizeMode="contain"
      accessibilityLabel="CoinGecko"
      accessibilityIgnoresInvertColors
    />
  )
}

/** "Data powered by [CoinGecko]": a tap opens CoinGecko */
export function DataPoweredBy({ url }: { url?: string }) {
  const source = url ?? marketSourceUrl()
  if (source?.includes('coingecko.com')) {
    return (
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Data powered by CoinGecko"
        onPress={() => void Linking.openURL(COINGECKO_URL)}
        hitSlop={8}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <Txt muted style={type.micro}>
          Data powered by
        </Txt>
        <CoinGeckoLogo />
      </Pressable>
    )
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="Market data from Pyth, Jupiter and GeckoTerminal"
      onPress={() => void Linking.openURL('https://www.geckoterminal.com')}
      hitSlop={8}
    >
      <Txt muted style={type.micro}>
        Market data from Pyth, Jupiter and GeckoTerminal
      </Txt>
    </Pressable>
  )
}

// CoinGecko's credit, placed with the prices it covers. extra: what else the line says, after the credit
export function CoinGeckoCredit({ attribution, extra }: { attribution?: Attribution; extra?: string }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 4 }}>
      <DataPoweredBy url={attribution?.url} />
      {extra ? (
        <Txt muted style={type.micro}>
          {extra}
        </Txt>
      ) : null}
    </View>
  )
}

// A link in a list: its label, and ↗ when it leaves the app
export function LinkRow({ label, onPress, external }: { label: string; onPress: () => void; external?: boolean }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={({ pressed }) => [s.linkRow, pressed && { backgroundColor: c.plate }]}
    >
      <Txt style={{ flex: 1 }}>{label}</Txt>
      <Ionicons
        name={external ? 'arrow-up-outline' : 'chevron-forward'}
        size={16}
        color={c.muted}
        style={external ? { transform: [{ rotate: '45deg' }] } : undefined}
      />
    </Pressable>
  )
}

export function Loading({ label }: { label?: string }) {
  const { c } = useTheme()
  return (
    <View style={{ paddingVertical: 32, alignItems: 'center', gap: 12 }}>
      <ActivityIndicator color={c.muted} />
      {label ? (
        <Txt muted style={type.small}>
          {label}
        </Txt>
      ) : null}
    </View>
  )
}

// ——— Pages ———

// A tab's page: the header (the wordmark and the wallet) on the page's ground, the content scrolling under it
export function Screen({
  children,
  refreshControl,
  header = true,
}: {
  children: ReactNode
  refreshControl?: React.ReactElement<RefreshControlProps>
  header?: boolean
}) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {header ? <AppHeader /> : <View style={{ height: insets.top }} />}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: 8, paddingBottom: 40, paddingHorizontal: 16, gap: 20 }}
        refreshControl={refreshControl}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </View>
  )
}

// The app's header, like the website's: the wordmark (home), then the wallet. Its name opens Portfolio.
export function AppHeader() {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const { account, connect } = useMobileWallet()
  const domain = useGetPrimarySkrDomain(account?.address)
  // The SNS or AllDomains name, as the website's header shows it, when there's no .skr name
  const named = useQuery({
    queryKey: ['wallet-name', account?.address],
    queryFn: () =>
      get<string | null>(`/api/names/${account?.address}`, (json) =>
        typeof json.name === 'string' && json.name ? json.name : null,
      ),
    enabled: Boolean(account?.address) && domain.isFetched && !domain.data,
    staleTime: 60 * 60 * 1000,
    retry: false,
  })
  const [busy, setBusy] = useState(false)
  const name = account ? (domain.data ?? named.data ?? shortAddress(account.address)) : null

  return (
    <View style={[s.header, { paddingTop: insets.top + 8, backgroundColor: c.background }]}>
      <Pressable accessibilityRole="link" accessibilityLabel="Hermes, home" onPress={() => router.navigate('/')}>
        <Wordmark height={22} />
      </Pressable>
      {name ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Wallet ${name}, open Portfolio`}
          onPress={() => router.navigate('/portfolio')}
          style={({ pressed }) => [s.walletPill, { backgroundColor: pressed ? c.hairline : c.secondary }]}
        >
          <View style={[s.walletIcon, { backgroundColor: c.background }]}>
            <Ionicons name="wallet-outline" size={14} color={c.foreground} />
          </View>
          <Text
            maxFontSizeMultiplier={1.2}
            numberOfLines={1}
            style={{ ...type.small, fontFamily: fonts.semibold, color: c.foreground, maxWidth: 140 }}
          >
            {name}
          </Text>
        </Pressable>
      ) : (
        <Button
          kind="frame"
          size={44}
          icon="wallet-outline"
          busy={busy}
          onPress={() => {
            setBusy(true)
            connect()
              .catch(() => {})
              .finally(() => setBusy(false))
          }}
        >
          Connect
        </Button>
      )}
    </View>
  )
}

// A pushed page's bar: back, the title, and room for one action
export function TopBar({ title, close, action }: { title?: string; close?: boolean; action?: ReactNode }) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View style={[s.topBar, { paddingTop: insets.top + 8, backgroundColor: c.background }]}>
      <IconButton
        icon={close ? 'close' : 'chevron-back'}
        label={close ? 'Close' : 'Back'}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />
      <Text
        maxFontSizeMultiplier={1.2}
        numberOfLines={1}
        style={{ flex: 1, textAlign: 'center', fontFamily: fonts.semibold, ...type.body, color: c.foreground }}
      >
        {title ?? ''}
      </Text>
      <View style={{ width: 40, alignItems: 'flex-end' }}>{action}</View>
    </View>
  )
}

// A page pushed over the tabs: its bar, then the content scrolling under it
export function Page({
  children,
  title,
  close,
  action,
  refreshControl,
  footer,
  scrollRef,
}: {
  children: ReactNode
  title?: string
  close?: boolean
  action?: ReactNode
  refreshControl?: React.ReactElement<RefreshControlProps>
  footer?: ReactNode // held at the foot of the screen, over the content: the main button
  scrollRef?: React.Ref<React.ComponentRef<typeof ScrollView>> // for a link that jumps down the page
}) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <TopBar title={title} close={close} action={action} />
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: 8,
          paddingBottom: footer ? 24 : insets.bottom + 40,
          paddingHorizontal: 16,
          gap: 20,
        }}
        refreshControl={refreshControl}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      {footer ? (
        <View
          style={{
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: insets.bottom + 12,
            gap: 8,
            backgroundColor: c.background,
          }}
        >
          {footer}
        </View>
      ) : null}
    </View>
  )
}

// A bottom sheet: the page dims and the sheet rises from the foot in 250ms. Escape on Android's back closes it.
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
}) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const [shown, setShown] = useState(open)
  if (open && !shown) setShown(true)
  if (!shown) return null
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
            entering={SlideInDown.duration(motion.travel)}
            exiting={SlideOutDown.duration(motion.fade).withCallback((finished) => {
              'worklet'
              void finished
            })}
            style={[s.sheet, { backgroundColor: c.card, borderColor: c.frame, paddingBottom: insets.bottom + 16 }]}
          >
            <View style={[s.grabber, { backgroundColor: c.hairline }]} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Serif size="title">{title}</Serif>
              <IconButton icon="close" label="Close" size={36} onPress={onClose} />
            </View>
            {children}
          </Animated.View>
        </View>
      ) : (
        <SheetGone onGone={() => setShown(false)} />
      )}
    </Modal>
  )
}

// Unmounts the sheet's modal once its exit has run
function SheetGone({ onGone }: { onGone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onGone, motion.fade)
    return () => clearTimeout(timer)
  }, [onGone])
  return null
}

const s = StyleSheet.create({
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignSelf: 'flex-start',
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 9,
    alignSelf: 'flex-start',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
  },
  walletPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 36,
    borderRadius: 18,
    paddingLeft: 4,
    paddingRight: 14,
  },
  walletIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 8 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: radius.row,
  },
  sheet: {
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 16,
    maxHeight: '88%',
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2 },
})
