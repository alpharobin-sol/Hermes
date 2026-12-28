import type { ReactNode } from 'react'
import { Platform, Pressable, Text, TextInput, View } from 'react-native'

import { typedAmount } from './amount'
import { fonts, tabular, type, useTheme } from './theme'
import { LabelCaps, Num, TokenMark, Txt } from './ui'

// A caps label, then a toggle of token pills: what a withdrawal pays out in, or a Reroute goes into, as the website's
// TokenToggle. Pills in a pill: each token's mark sits in the round end with the same gap on top, bottom and side.
export function TokenToggle({
  label,
  options,
  value,
  onChange,
  disabled,
  fill,
}: {
  label: string
  options: string[]
  value: string
  onChange: (symbol: string) => void
  disabled?: boolean
  fill?: string // the well's fill: the card's on a plate, the page's ground elsewhere
}) {
  const { c } = useTheme()
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        columnGap: 12,
        rowGap: 8,
      }}
    >
      <LabelCaps>{label}</LabelCaps>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={{ flexDirection: 'row', gap: 2, padding: 2, borderRadius: 18, backgroundColor: fill ?? c.background }}
      >
        {options.map((symbol) => {
          const on = symbol === value
          const mark = symbol === 'SOL' || symbol === 'USDC'
          return (
            <Pressable
              key={symbol}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, disabled }}
              accessibilityLabel={symbol}
              disabled={disabled}
              onPress={() => onChange(symbol)}
              style={{
                height: 32,
                borderRadius: 16,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingLeft: mark ? 6 : 15,
                paddingRight: 15,
                backgroundColor: on ? c.secondary : 'transparent',
                opacity: disabled ? 0.6 : 1,
              }}
            >
              {mark ? <TokenMark token={symbol} size={20} /> : null}
              <Text
                maxFontSizeMultiplier={1.2}
                numberOfLines={1}
                style={{ ...type.small, fontFamily: fonts.semibold, color: on ? c.foreground : c.muted }}
              >
                {symbol}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

// The amount typed, with its unit beside it. 17px or more, so a phone never zooms into it.
export function AmountInput({
  value,
  onChange,
  unit,
  editable,
  label,
}: {
  value: string
  onChange: (value: string) => void
  unit: string
  editable: boolean
  label: string
}) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <TextInput
        value={value}
        onChangeText={(text) => onChange(typedAmount(text) ?? value)}
        placeholder="0.00"
        placeholderTextColor={c.placeholder}
        keyboardType="decimal-pad"
        editable={editable}
        accessibilityLabel={label}
        maxFontSizeMultiplier={1.2}
        style={[
          {
            flex: 1,
            minWidth: 0,
            color: editable ? c.foreground : c.muted,
            fontFamily: fonts.semibold,
            fontSize: 26,
            lineHeight: 32,
            paddingVertical: 2,
          },
          tabular,
          Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
        ]}
      />
      <Txt style={{ fontFamily: fonts.semibold, ...type.lead }} numberOfLines={1}>
        {unit}
      </Txt>
    </View>
  )
}

// A detail row whose label keeps its line while a long value wraps under itself: "You get ≈ 76.27 USDC in Kamino Lend"
export function WideRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 16 }}>
      <Txt muted style={[type.small, { flexShrink: 0 }]}>
        {label}
      </Txt>
      <Num style={{ ...type.small, flexShrink: 1, textAlign: 'right' }}>{value}</Num>
    </View>
  )
}
