import Ionicons from '@expo/vector-icons/Ionicons'
import { Linking, Pressable, Text, View } from 'react-native'

import { HERMES_SITE, type Route } from './api'
import { amountText, pctText } from './format'
import {
  estimatedReturn,
  formatEarned,
  horizonSuffix,
  HorizonToggle,
  LiveBadge,
  type Horizon,
  type LiveQuotes,
} from './live-quotes'
import type { MatchPrefs } from './match'
import { isTopRated, routePaused, safetyText, type DepositToken } from './routes'
import type { SplitSize } from './split'
import { fonts, radius, tabular, type, useTheme } from './theme'
import { LabelCaps, Logo, Segmented, Tag, Txt } from './ui'

// The routes as rows, shared by the compare list and the deposit card, as on the website's RouteRows
// (frontend/components/app/rate-board.tsx): the protocol's logo, the name and its tag, the Safety Score, and one number
// over its unit. Before an amount it is the APY; after one, what the route leaves over the horizon once entry and exit
// costs are taken off. The picked route is the filled row, with no radio.

export const TOP_ROUTES = 3

// The top three, plus the picked route and the best route (Best APY, Best quote or Best match) when they sit further
// down, so the best always shows
export function listedRoutes(routes: Route[], expanded: boolean, pickedId: string | null, bestId?: string | null) {
  if (expanded || routes.length <= TOP_ROUTES) return routes
  const top = routes.slice(0, TOP_ROUTES)
  const extra = routes.filter((route) => !top.includes(route) && (route.id === pickedId || route.id === bestId))
  return [...top, ...extra]
}

export function RouteRows({
  token,
  routes,
  listed,
  best,
  bestLabel,
  live,
  pickedId,
  onPick,
  amount,
  horizon,
  expanded,
  onExpanded,
  hidden,
  topView = false,
  match,
  onChangeMatch,
  onShowAll,
}: {
  token: string
  routes: Route[] // every route in the view, for "Show all"
  listed: Route[] // the rows on screen
  best: Route | null
  bestLabel: string
  live: LiveQuotes | null
  pickedId: string | null
  onPick: (id: string) => void
  amount: number
  horizon: Horizon
  expanded: boolean
  onExpanded: (expanded: boolean) => void
  hidden: number // routes for the token the view leaves out
  topView?: boolean // Top rated, where Home adds the best route even when it isn't top rated
  match: MatchPrefs | null
  onChangeMatch: () => void
  onShowAll: () => void
}) {
  const { c } = useTheme()
  // The best route shows in Top rated even when it isn't top rated, so say so under the list
  const pinned = !match && topView && best && !isTopRated(best) ? best : null
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={`${token} routes`} style={{ gap: 2 }}>
      {listed.map((route) => (
        <RouteRow
          key={route.id}
          route={route}
          best={route.id === best?.id && (routes.length > 1 || (!match && hidden > 0))}
          bestLabel={bestLabel}
          live={live}
          picked={route.id === pickedId}
          amount={amount}
          horizon={horizon}
          onPress={() => onPick(route.id)}
        />
      ))}
      {(expanded ? routes.length > TOP_ROUTES : routes.length > listed.length) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => onExpanded(!expanded)}
          style={({ pressed }) => ({
            paddingVertical: 12,
            borderRadius: radius.row,
            backgroundColor: pressed ? c.plate : 'transparent',
          })}
        >
          <Txt style={{ textAlign: 'center', color: c.ink, fontFamily: fonts.medium }}>
            {expanded ? `Show top ${TOP_ROUTES}` : `Show all ${routes.length} routes`}
          </Txt>
        </Pressable>
      ) : null}
      {hidden > 0 || pinned ? (
        <Txt muted style={{ ...type.small, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 4 }}>
          {pinned ? `${pinned.name} isn’t top rated. It shows as ${bestLabel.replace(/^Best/, 'the best')}. ` : ''}
          {match
            ? `${hidden} more ${hidden === 1 ? 'route doesn’t' : 'routes don’t'} fit your answers. `
            : hidden > 0
              ? `${hidden} more ${hidden === 1 ? 'route isn’t' : 'routes aren’t'} top rated. `
              : ''}
          <Text
            accessibilityRole="link"
            style={{ ...type.small, fontFamily: fonts.medium, color: c.ink, textDecorationLine: 'underline' }}
            onPress={match ? onChangeMatch : onShowAll}
          >
            {match ? 'Change answers' : 'Switch to All routes'}
          </Text>
        </Txt>
      ) : null}
    </View>
  )
}

function RouteRow({
  route,
  best,
  bestLabel,
  live,
  picked,
  amount,
  horizon,
  onPress,
}: {
  route: Route
  best: boolean
  bestLabel: string
  live: LiveQuotes | null
  picked: boolean
  amount: number
  horizon: Horizon
  onPress: () => void
}) {
  const { c } = useTheme()
  const quote = live?.byRoute[route.id]
  const earned = amount > 0 ? estimatedReturn(route, amount, quote, horizon) : null
  // A route that can't take this amount right now (over a cap, price impact) says so instead of a figure
  const noQuote = amount > 0 && !!quote && !quote.quote
  const paused = routePaused(route)
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: picked }}
      accessibilityLabel={`${route.name}, ${safetyText(route)}, ${pctText(route.apy)} APY`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 12,
        paddingVertical: 14,
        borderRadius: radius.row,
        backgroundColor: picked ? c.accent : pressed ? c.plate : 'transparent',
      })}
    >
      <Logo routeId={route.id} size={40} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 }}>
          <Txt style={{ fontFamily: fonts.semibold }} numberOfLines={1}>
            {route.name}
          </Txt>
          {best ? <Tag tone="best">{bestLabel}</Tag> : null}
          {paused ? <Tag>Paused</Tag> : null}
        </View>
        <Txt muted style={[type.small, tabular]}>
          {safetyText(route)}
        </Txt>
      </View>
      {!(amount > 0) ? (
        <Figure value={pctText(route.apy)} unit="APY" best={best} />
      ) : noQuote ? (
        <Txt muted style={type.small}>
          No quote
        </Txt>
      ) : earned === null ? (
        <Txt muted style={type.small}>
          Pending
        </Txt>
      ) : (
        <Figure
          value={formatEarned(earned, route.token)}
          unit={`${route.token} ${horizonSuffix(horizon)}`}
          best={best}
        />
      )}
    </Pressable>
  )
}

// A row's number over its unit, right-aligned. Teal only on the best route.
function Figure({ value, unit, best }: { value: string; unit: string; best: boolean }) {
  const { c } = useTheme()
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Txt
        numberOfLines={1}
        style={[{ ...type.lead, fontFamily: fonts.semibold, color: best ? c.ink : c.foreground }, tabular]}
      >
        {value}
      </Txt>
      <Txt muted numberOfLines={1} style={type.micro}>
        {unit}
      </Txt>
    </View>
  )
}

// What the split's parts leave over the horizon in all. Null while any is pending.
function splitReturn(routes: Route[], amounts: string[], live: LiveQuotes, horizon: Horizon): number | null {
  let total = 0
  for (let i = 0; i < routes.length; i++) {
    const value = estimatedReturn(routes[i], Number(amounts[i]), live.byRoute[routes[i].id], horizon)
    if (value === null) return null
    total += value
  }
  return total
}

// The split's parts in the card, in place of the one route, as on the website's SplitCard: each route, its score and
// APY, its share and what it leaves over the horizon once an amount is typed, then the whole
export function SplitCard({
  routes,
  amounts,
  token,
  size,
  maxSize,
  onSize,
  live,
  horizon,
  onHorizon,
}: {
  routes: Route[]
  amounts: string[]
  token: DepositToken
  size: SplitSize
  maxSize: number
  onSize: (size: SplitSize) => void
  live: LiveQuotes
  horizon: Horizon
  onHorizon: (horizon: Horizon) => void
}) {
  const { c } = useTheme()
  const hasAmount = amounts.length === routes.length && amounts.length > 0
  const average = routes.reduce((sum, route) => sum + route.apy, 0) / Math.max(1, routes.length)
  const combined = hasAmount ? splitReturn(routes, amounts, live, horizon) : null
  return (
    <View style={{ backgroundColor: c.background, borderRadius: radius.field, overflow: 'hidden' }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          minHeight: 48,
          paddingHorizontal: 14,
          paddingVertical: 8,
          backgroundColor: c.accent,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <LabelCaps style={{ color: c.foreground }}>Even split</LabelCaps>
          {hasAmount ? <LiveBadge live={live} /> : null}
        </View>
        {maxSize > 2 ? (
          <Segmented
            label="How many routes"
            fit
            size={28}
            fill={c.background}
            options={[
              { value: '2', label: '2 routes' },
              { value: '3', label: '3 routes' },
            ]}
            value={String(size) as '2' | '3'}
            onChange={(next) => onSize(Number(next) as SplitSize)}
          />
        ) : null}
      </View>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          paddingHorizontal: 14,
          paddingTop: 10,
          paddingBottom: 2,
        }}
      >
        <Txt muted style={type.micro}>
          {routes.every(isTopRated) ? 'Top rated only' : 'Safety 60 or more, none top rated yet'} · One approval
        </Txt>
        <Pressable
          accessibilityRole="link"
          hitSlop={8}
          onPress={() => void Linking.openURL(`${HERMES_SITE}/docs/split`)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
        >
          <Ionicons name="information-circle-outline" size={13} color={c.muted} />
          <Txt muted style={type.micro}>
            How it works
          </Txt>
        </Pressable>
      </View>

      {hasAmount ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            paddingHorizontal: 14,
            paddingVertical: 8,
          }}
        >
          <Txt muted style={type.small}>
            After costs, over
          </Txt>
          <HorizonToggle value={horizon} onChange={onHorizon} fill={c.card} />
        </View>
      ) : null}

      {routes.map((route, i) => {
        const quote = live.byRoute[route.id]
        const noQuote = hasAmount && !!quote && !quote.quote
        const earned = hasAmount ? estimatedReturn(route, Number(amounts[i]), quote, horizon) : null
        return (
          <View
            key={route.id}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 }}
          >
            <Logo routeId={route.id} size={36} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt style={{ fontFamily: fonts.semibold }} numberOfLines={1}>
                {route.name}
              </Txt>
              <Txt muted style={[type.micro, tabular]}>
                {`Safety ${route.safety?.score ?? '—'} · ${pctText(route.apy)} APY`}
              </Txt>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 2 }}>
              <Txt style={[type.small, tabular, { fontFamily: fonts.semibold }]}>
                {hasAmount
                  ? `${amountText(Number(amounts[i]), token === 'SOL' ? 4 : 2)} ${token}`
                  : `1/${routes.length}`}
              </Txt>
              {hasAmount ? (
                <Txt muted style={[type.micro, tabular]}>
                  {noQuote
                    ? 'No quote'
                    : earned === null
                      ? 'Pending'
                      : `${formatEarned(earned, token)} ${token} ${horizonSuffix(horizon)}`}
                </Txt>
              ) : null}
            </View>
          </View>
        )
      })}

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          paddingHorizontal: 14,
          paddingVertical: 10,
          backgroundColor: c.accent,
        }}
      >
        <Txt muted style={type.small}>
          {hasAmount ? 'In all, after costs' : `${pctText(average)} APY on average`}
        </Txt>
        {hasAmount ? (
          combined === null ? (
            <Txt muted style={type.small}>
              Pending
            </Txt>
          ) : (
            <Txt style={[type.body, tabular, { fontFamily: fonts.semibold, color: c.ink }]}>
              {`${formatEarned(combined, token)} `}
              <Txt style={[type.small, { fontFamily: fonts.medium, color: c.ink }]}>
                {`${token} ${horizonSuffix(horizon)}`}
              </Txt>
            </Txt>
          )
        ) : null}
      </View>
    </View>
  )
}
