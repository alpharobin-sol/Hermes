import { View } from 'react-native'

import type { Route } from './api'
import { agoText } from './format'
import {
  compactAmount,
  depthCost,
  depthSummary,
  FactTiles,
  marketFacts,
  marketSources,
  SubHead,
  toneColor,
} from './route-facts'
import { full, useChanges, type MarketChange } from './route-data'
import { routeLabel } from './routes'
import { fonts, radius, tabular, type, useTheme } from './theme'
import { Field, LabelCaps, Loading, Plaque, Row, SectionHead, Txt } from './ui'

// A route's market today and the changes to its terms (Engine I), as on the website's route page and route details
// (frontend/components/app/market.tsx): room left under a deposit limit, what borrowers may take and where they are
// liquidated, the borrow limit, a withdrawal cap and the protocol's cut; Hermes's backing check; for a staking token,
// what a Jupiter swap costs at each size; and every change Hermes has recorded to those terms.

const changeDay = (at: string) =>
  new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// A source named mid-sentence: "The stake pool's account" reads "the stake pool's account"
const lowerThe = (source: string) => (source.startsWith('The ') ? `t${source.slice(1)}` : source)

export function MarketSection({ route }: { route: Route }) {
  const { c } = useTheme()
  const market = route.market
  const changes = useChanges(route.id)
  if (!market) return null
  const r = full(route)
  const facts = marketFacts(route)
  const sources = marketSources(route)
  const label = routeLabel(route)
  const lending = route.category === 'lending'
  const backing = market.backing

  return (
    <View style={{ gap: 16 }}>
      <SectionHead
        eyebrow="Market"
        title={`${label}’s terms today`}
        line={
          lending
            ? 'How much room is left, what borrowers may take against their collateral and the protocol’s cut, read live.'
            : 'How much room is left, the pool’s cut and what a swap in or out costs, read live.'
        }
      />
      <Plaque>
        {facts.length > 0 ? (
          <FactTiles facts={facts} />
        ) : (
          <Txt muted style={type.small}>
            {`No deposit limit, caps or cut to show for ${label}.`}
          </Txt>
        )}
        {backing ? (
          <Field>
            <Row
              label="Backing check"
              value={
                backing.status === 'ok'
                  ? 'Holds'
                  : backing.status === 'waiting'
                    ? 'Waiting on an update'
                    : backing.status === 'short'
                      ? 'Short'
                      : 'Value fell'
              }
              valueStyle={
                backing.status === 'short' || backing.status === 'loss'
                  ? { color: c.destructive }
                  : backing.status === 'ok'
                    ? { color: c.success }
                    : undefined
              }
            />
            <Txt muted style={type.micro}>
              {`${backing.detail} Checked ${agoText(backing.checkedAt)} from ${lowerThe(backing.source)}.`}
            </Txt>
          </Field>
        ) : null}
        <Txt muted style={type.micro}>
          {`${sources ? `Read every 10 minutes from ${sources}. ` : ''}${r.depth ? 'Swap depth quoted on Jupiter every 30 minutes. ' : ''}Hermes records each change to the limits, borrowers’ terms, fees and price feed, and alerts anyone following the route.`}
        </Txt>
      </Plaque>

      {r.depth ? (
        <Plaque>
          <SubHead line={depthSummary(r)}>Swap depth</SubHead>
          <SwapDepth route={route} />
        </Plaque>
      ) : null}

      <Plaque>
        <SubHead>Changes to its terms</SubHead>
        {changes.isLoading ? (
          <Loading />
        ) : (
          <Changes
            label={label}
            changes={changes.data?.changes ?? null}
            since={changes.data?.since ?? null}
            readAt={changes.dataUpdatedAt}
          />
        )}
      </Plaque>
    </View>
  )
}

// What a Jupiter swap costs at each size, buying the token with SOL and selling it back, against its pool value
function SwapDepth({ route }: { route: Route }) {
  const { c } = useTheme()
  const depth = full(route).depth
  if (!depth) return null
  const token = route.receipt ?? 'the token'
  return (
    <View style={{ gap: 8 }}>
      <View
        accessibilityLabel={`What a Jupiter swap of each size costs against ${token}'s value in its pool, buying with ${route.token} and selling back to ${route.token}`}
        style={{ backgroundColor: c.plate, borderRadius: radius.field, paddingHorizontal: 16, paddingVertical: 12 }}
      >
        <View style={{ flexDirection: 'row', paddingBottom: 4 }}>
          <LabelCaps style={{ flex: 1 }}>Size</LabelCaps>
          <LabelCaps style={{ flex: 1, textAlign: 'right' }}>Buying</LabelCaps>
          <LabelCaps style={{ flex: 1, textAlign: 'right' }}>Selling</LabelCaps>
        </View>
        {depth.in.map((point) => {
          const buy = depthCost(point)
          const sell = depthCost(depth.out.find((other) => other.size === point.size))
          return (
            <View key={point.size} style={{ flexDirection: 'row', paddingVertical: 4 }}>
              <Txt style={[{ ...type.small, fontFamily: fonts.medium, flex: 1 }, tabular]}>
                {compactAmount(point.size)}
              </Txt>
              <Txt
                style={[
                  { ...type.small, flex: 1, textAlign: 'right', color: toneColor(c, buy.tone) ?? c.foreground },
                  tabular,
                ]}
              >
                {buy.text}
              </Txt>
              <Txt
                style={[
                  { ...type.small, flex: 1, textAlign: 'right', color: toneColor(c, sell.tone) ?? c.foreground },
                  tabular,
                ]}
              >
                {sell.text}
              </Txt>
            </View>
          )
        })}
      </View>
      <Txt muted style={type.micro}>
        {`Size is ${route.token} paid when buying and ${token} sold when selling. Each cost is what the swap loses against ${token}’s value in its pool, price impact and any discount together. Below zero: the market pays more than the pool. Read ${agoText(depth.at)}.`}
      </Txt>
    </View>
  )
}

// The changes to a route's terms Hermes has recorded, newest first. null: the record can't be read right now.
// readAt: when the record was read, so the page says "since" only while Hermes's record is under 90 days old
function Changes({
  label,
  changes,
  since,
  readAt,
}: {
  label: string
  changes: MarketChange[] | null
  since: string | null
  readAt: number
}) {
  const { c } = useTheme()
  const box = { backgroundColor: c.plate, borderRadius: radius.field, paddingHorizontal: 16, paddingVertical: 12 }
  if (!changes) {
    return (
      <View style={box}>
        <Txt muted style={type.small}>
          The record of changes is unavailable right now.
        </Txt>
      </View>
    )
  }
  if (changes.length === 0) {
    const from =
      since && readAt - Date.parse(since) < 90 * 86_400_000
        ? ` since Hermes began keeping them on ${changeDay(since)}`
        : ' in the last 90 days'
    return (
      <View style={box}>
        <Txt muted style={type.small}>{`No changes to ${label}’s terms${from}.`}</Txt>
      </View>
    )
  }
  return (
    <View style={{ gap: 8 }}>
      {changes.map((change, index) => (
        <View key={`${change.at}-${change.label}-${index}`} style={[box, { gap: 2 }]}>
          <Txt muted style={[type.micro, tabular]}>
            {changeDay(change.at)}
          </Txt>
          <Txt style={{ ...type.small, fontFamily: fonts.medium }}>{change.label}</Txt>
          <Txt muted style={[type.small, tabular]}>
            {`${change.before} → `}
            <Txt style={[type.small, tabular]}>{change.after}</Txt>
          </Txt>
        </View>
      ))}
    </View>
  )
}
