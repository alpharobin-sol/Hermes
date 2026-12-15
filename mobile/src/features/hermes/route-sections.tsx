import { Linking, Pressable, Text, View } from 'react-native'

import { HERMES_SITE, type Route } from './api'
import { apyWindowText, rewardNote, sourceName } from './route-facts'
import { ratedSentence, UNSCORED } from './route-words'
import { routeLabel, typeLabel } from './routes'
import { fonts, tabular, type, useTheme } from './theme'
import { Logo, Meter, Num, Plaque, scoreColor, SectionHead, Txt } from './ui'

// Why a route scores what it does, part by part with sources, as on the website (frontend/components/app/safety.tsx and
// the route pages). Shown in the route's Details on Home.

// A link in the ink colour with an arrow, as the site's "How the score works →"
function InkLink({ label, onPress }: { label: string; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable accessibilityRole="link" onPress={onPress} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
      <Txt style={{ ...type.small, fontFamily: fonts.semibold, color: c.ink }}>{`${label} ›`}</Txt>
    </Pressable>
  )
}

const openSite = (path: string) => () => void Linking.openURL(`${HERMES_SITE}${path}`)

// ---- Why it scores what it does ----

// Four parts of 25 points, then every deduction, taken or not, each with what it measured and where from
export function ScoreSection({ route }: { route: Route }) {
  const { c } = useTheme()
  const safety = route.safety
  const label = routeLabel(route)
  return (
    <View style={{ gap: 16 }}>
      <SectionHead
        eyebrow="Safety Score"
        title={safety ? `Why ${label} scores ${safety.score}` : `${label} isn’t scored yet`}
        line={safety ? `${safety.score} of 100 from live data. ${ratedSentence(route)}` : UNSCORED}
      />
      <Txt muted style={type.small}>
        Four parts from live data, 25 points each, then deductions for the backing check, validator spread and
        incidents. It does not cover smart contract bugs or a sudden depeg.
      </Txt>
      {safety ? (
        <Plaque arch={80} innerStyle={{ gap: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Logo routeId={route.id} size={44} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Txt style={{ ...type.lead, fontFamily: fonts.semibold }} numberOfLines={1}>
                {route.name}
              </Txt>
              <Txt muted style={type.small} numberOfLines={2}>
                {`${route.receipt ?? route.token} · ${typeLabel(route)}`}
              </Txt>
            </View>
            <Txt style={tabular}>
              <Txt
                style={[{ ...type.displaySm, fontFamily: fonts.semibold, color: scoreColor(c, safety.score) }, tabular]}
              >
                {String(safety.score)}
              </Txt>
              <Txt muted style={type.small}>
                {' / 100'}
              </Txt>
            </Txt>
          </View>
          <View style={{ height: 1, backgroundColor: c.hairline }} />
          {safety.parts.map((part) => (
            <View key={part.key} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                <Txt style={{ ...type.small, fontFamily: fonts.semibold, flexShrink: 1 }}>{part.label}</Txt>
                <Num
                  style={{ ...type.small, color: c.muted, fontFamily: fonts.regular }}
                >{`${part.points}/${part.max}`}</Num>
              </View>
              <Meter share={part.points / part.max} color={scoreColor(c, (part.points / part.max) * 100)} />
              <Txt muted style={type.micro}>
                {`${part.detail} Source: ${part.source}.`}
              </Txt>
            </View>
          ))}
          {(safety.deductions ?? []).map((deduction, i) => (
            <View key={`${deduction.key}-${i}`} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                <Txt style={{ ...type.small, fontFamily: fonts.semibold, flexShrink: 1 }}>{deduction.label}</Txt>
                <Num
                  style={{
                    ...type.small,
                    color: deduction.points < 0 ? c.destructive : c.muted,
                    fontFamily: deduction.points < 0 ? fonts.semibold : fonts.regular,
                  }}
                >
                  {deduction.points < 0 ? `−${-deduction.points}` : '0'}
                </Num>
              </View>
              <Txt muted style={type.micro}>
                {`${deduction.detail} Source: `}
                {deduction.link ? (
                  <Text
                    accessibilityRole="link"
                    onPress={() => void Linking.openURL(deduction.link!)}
                    style={{
                      fontFamily: fonts.regular,
                      ...type.micro,
                      color: c.muted,
                      textDecorationLine: 'underline',
                    }}
                  >
                    {deduction.source}
                  </Text>
                ) : (
                  deduction.source
                )}
                .
              </Txt>
            </View>
          ))}
          <Txt muted style={type.micro}>
            {`Live from the Hermes API. Each part names what it measured and its source. APY${apyWindowText(route)} and TVL from ${sourceName(route)}.${rewardNote(route)}`}
          </Txt>
          <InkLink label="How the score works" onPress={openSite('/docs/safety-score')} />
        </Plaque>
      ) : (
        <InkLink label="How the score works" onPress={openSite('/docs/safety-score')} />
      )}
    </View>
  )
}
