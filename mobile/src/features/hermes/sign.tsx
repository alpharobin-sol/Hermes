import Ionicons from '@expo/vector-icons/Ionicons'
import type { ReactNode } from 'react'
import { Linking, Pressable, View } from 'react-native'

import { fonts, radius, tabular, type, useTheme } from './theme'
import { LabelCaps, Notice, Txt } from './ui'

// The pieces of a deposit or withdrawal review, as in the website's dialogs: what leaves and what lands in two boxes,
// a circle on the seam between them, then how it went once it's sent.

export function Side({ label, right, children }: { label: string; right?: ReactNode; children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={{ backgroundColor: c.plate, borderRadius: radius.field, padding: 16, gap: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <LabelCaps>{label}</LabelCaps>
        {typeof right === 'string' ? (
          <Txt muted style={[type.small, tabular]}>
            {right}
          </Txt>
        ) : (
          right
        )}
      </View>
      {children}
    </View>
  )
}

// The arrow between what leaves and what lands: a circle on the seam, ringed in the card's fill (never a diamond)
export function SeamArrow() {
  const { c } = useTheme()
  return (
    <View style={{ height: 4, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          borderWidth: 4,
          borderColor: c.card,
          backgroundColor: c.secondary,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="arrow-down" size={16} color={c.foreground} />
      </View>
    </View>
  )
}

// A big amount with its token beside it
export function Amount({ value, unit, muted }: { value: string; unit: string; muted?: boolean }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
      <Txt
        numberOfLines={1}
        style={[
          { fontFamily: fonts.semibold, ...type.heading, color: muted ? c.placeholder : c.foreground, flexShrink: 1 },
          tabular,
        ]}
      >
        {value}
      </Txt>
      <Txt style={{ fontFamily: fonts.semibold, ...type.lead }}>{unit}</Txt>
    </View>
  )
}

export type SendStep =
  | { kind: 'review' }
  | { kind: 'building' }
  | { kind: 'signing' }
  | { kind: 'landing'; signature: string }
  | { kind: 'done'; signature: string }
  | { kind: 'failed'; message: string; signature?: string }

// How a sent transaction is going: waiting to land, landed, or failed with what happened
export function SendState({ step, doneText }: { step: SendStep; doneText: string }) {
  const { c } = useTheme()
  if (step.kind === 'landing' || step.kind === 'done') {
    const done = step.kind === 'done'
    return (
      <View
        style={{
          flexDirection: 'row',
          gap: 12,
          alignItems: 'center',
          padding: 14,
          borderRadius: radius.row,
          borderWidth: 1,
          backgroundColor: done ? c.inkSurface : c.plate,
          borderColor: done ? c.inkLine : c.hairline,
        }}
      >
        <Ionicons name={done ? 'checkmark-circle' : 'time-outline'} size={20} color={done ? c.ink : c.muted} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt style={{ fontFamily: fonts.semibold }}>{done ? doneText : 'Sent. Waiting for it to land…'}</Txt>
          <SolscanLink signature={step.signature} />
        </View>
      </View>
    )
  }
  if (step.kind === 'failed') {
    return (
      <View style={{ gap: 8 }}>
        <Notice tone="destructive">{step.message}</Notice>
        {step.signature ? <SolscanLink signature={step.signature} /> : null}
      </View>
    )
  }
  return null
}

export function SolscanLink({ signature }: { signature: string }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="link"
      hitSlop={8}
      onPress={() => void Linking.openURL(`https://solscan.io/tx/${signature}`)}
    >
      <Txt style={{ ...type.small, color: c.ink }}>See it on Solscan ↗</Txt>
    </Pressable>
  )
}
