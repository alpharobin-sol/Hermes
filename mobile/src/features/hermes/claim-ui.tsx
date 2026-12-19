import { useState } from 'react'
import { Platform, Pressable, Text, TextInput, View, type TextInputProps } from 'react-native'

import { fonts, radius, type, useTheme } from './theme'

// A labelled one-line field, as the alerts sheet draws its email box: 17px so the phone never zooms, the frame turning
// ink while it is focused
export function TextField({
  label,
  value,
  onChange,
  placeholder,
  editable = true,
  maxLength,
  ...rest
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  editable?: boolean
  maxLength?: number
} & Pick<TextInputProps, 'autoFocus' | 'onSubmitEditing' | 'returnKeyType' | 'multiline' | 'textAlign'>) {
  const { c } = useTheme()
  const [focused, setFocused] = useState(false)
  return (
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
        {label}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        placeholder={placeholder}
        placeholderTextColor={c.placeholder}
        editable={editable}
        maxLength={maxLength}
        accessibilityLabel={label}
        maxFontSizeMultiplier={1.2}
        {...rest}
        style={[
          {
            minHeight: 48,
            borderRadius: radius.row,
            borderWidth: 1,
            borderColor: focused ? c.ink : c.frame,
            backgroundColor: c.background,
            paddingHorizontal: 14,
            paddingVertical: 10,
            color: editable ? c.foreground : c.muted,
            fontFamily: fonts.regular,
            fontSize: 17,
          },
          Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
        ]}
      />
    </View>
  )
}

// A switch on its own row: "Sponsor gas". Teal when on, with the umber thumb Hermes puts on teal.
export function SwitchRow({
  label,
  on,
  onChange,
  disabled,
}: {
  label: string
  on: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
}) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => onChange(!on)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        minHeight: 44,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text maxFontSizeMultiplier={1.2} style={{ ...type.body, fontFamily: fonts.medium, color: c.foreground }}>
        {label}
      </Text>
      <View
        style={{
          width: 44,
          height: 24,
          borderRadius: 12,
          justifyContent: 'center',
          backgroundColor: on ? c.teal : c.secondary,
        }}
      >
        <View
          style={{
            width: 18,
            height: 18,
            borderRadius: 9,
            marginLeft: on ? 23 : 3,
            backgroundColor: on ? c.tealInk : c.card,
          }}
        />
      </View>
    </Pressable>
  )
}
