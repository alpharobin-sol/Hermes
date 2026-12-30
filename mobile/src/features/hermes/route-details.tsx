import { type ReactNode } from 'react'
import { Linking, View } from 'react-native'

import { HERMES_SITE, type Route } from './api'
import { pctText } from './format'
import { MarketCheckCard } from './market-check'
import { DepositCosts } from './route-costs'
import { RouteGlobe } from './route-globe'
import { HistorySection } from './route-history'
import { MarketSection } from './route-market'
import { OnTheMarket } from './route-on-market'
import { ScoreSection } from './route-sections'
import { rewardShort } from './route-facts'
import { exitStat, TOP_RATED_MIN_SCORE } from './route-words'
import { exitTight, isTopRated, ordinal, routeLabel, routeSlug, usdShort } from './routes'
import { fonts, radius, tabular, type, useTheme } from './theme'
import { Button, Diamond, InCard, LabelCaps, Notice, scoreColor, Txt } from './ui'
import { WhenNear } from './when-near'

// The picked route in detail, inside the deposit card, the way the website's phone card opens it from Details
// (frontend/components/app/route-detail.tsx, RouteDetail inCard): four live numbers, what a deposit costs, the APY and
// deposits over time, why it scores what it does, the route on the market, its Market check and its terms today, then
// its route page on the website. The app has no route page of its own (owner's call, 12 Dec 2026).
export function RouteDetails({ route, sameToken }: { route: Route; sameToken: Route[] }) {
  const { c } = useTheme()
  const list = sameToken.some((r) => r.id === route.id) ? sameToken : [...sameToken, route]
  const best = Math.max(...list.map((r) => r.apy))
  const rank = [...list].sort((a, b) => b.apy - a.apy).findIndex((r) => r.id === route.id) + 1
  const exit = exitStat(route)
  const score = route.safety?.score ?? null
  const label = routeLabel(route)
  const big = { ...type.title, fontFamily: fonts.semibold }

  const cells: { label: string; value: ReactNode; note: ReactNode }[] = [
    {
      label: 'APY today',
      // The ink colour only when it is the best rate for the token, like the list
      value: (
        <Txt numberOfLines={1} style={[{ ...big, color: route.apy === best ? c.ink : c.foreground }, tabular]}>
          {pctText(route.apy)}
        </Txt>
      ),
      note: `${list.length === 1 ? `The only ${route.token} route` : route.apy === best ? `Highest of ${list.length} ${route.token} routes` : `${ordinal(rank)} of ${list.length} by APY`}${route.reward ? `\n${rewardShort(route)}` : ''}`,
    },
    {
      label: 'Safety Score',
      value:
        score === null ? (
          <Txt muted style={big}>
            –
          </Txt>
        ) : (
          <Txt numberOfLines={1} style={[big, tabular]}>
            <Txt style={[{ ...big, color: scoreColor(c, score) }, tabular]}>{String(score)}</Txt>
            <Txt muted style={{ ...type.small, fontFamily: fonts.medium }}>
              {' / 100'}
            </Txt>
          </Txt>
        ),
      note: isTopRated(route) ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Diamond />
          <Txt muted style={type.small}>
            Top rated
          </Txt>
        </View>
      ) : score !== null ? (
        `Below Top rated (${TOP_RATED_MIN_SCORE}+)`
      ) : (
        'Not scored right now'
      ),
    },
    {
      label: 'Deposited',
      value: (
        <Txt numberOfLines={1} style={[big, tabular]}>
          {usdShort(route.tvl)}
        </Txt>
      ),
      note: `in ${route.name}`,
    },
    ...(exit
      ? [
          {
            label: route.category === 'liquid-staking' ? 'Exit cost' : 'Exit',
            value: (
              <Txt numberOfLines={1} style={[big, tabular]}>
                {exit.value}
              </Txt>
            ),
            note: exit.label,
          },
        ]
      : []),
  ]

  return (
    <View
      accessibilityLabel={`${route.name} in detail`}
      style={{ backgroundColor: c.background, borderRadius: radius.field, overflow: 'hidden' }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: c.plate }}>
        {cells.map((cell) => (
          <View key={cell.label} style={{ width: '50%', paddingHorizontal: 14, paddingVertical: 14, gap: 4 }}>
            <LabelCaps>{cell.label}</LabelCaps>
            {cell.value}
            {typeof cell.note === 'string' ? (
              <Txt muted style={type.small}>
                {cell.note}
              </Txt>
            ) : (
              cell.note
            )}
          </View>
        ))}
      </View>
      <InCard>
        <View style={{ padding: 12, paddingTop: 16, gap: 28 }}>
          {exitTight(route) ? (
            <Notice>
              Almost all of this reserve is borrowed right now, so a withdrawal may wait until borrowers repay.
            </Notice>
          ) : null}
          <DepositCosts route={route} />
          <WhenNear key={`HistorySection-${route.id}`} height={720}>
            <HistorySection route={route} />
          </WhenNear>
          <ScoreSection route={route} />
          <WhenNear key={`RouteGlobe-${route.id}`} height={580}>
            <RouteGlobe route={route} />
          </WhenNear>
          <WhenNear key={`OnTheMarket-${route.id}`} height={1550}>
            <OnTheMarket route={route} />
          </WhenNear>
          <WhenNear key={`MarketCheckCard-${route.id}`} height={730}>
            <MarketCheckCard route={route} />
          </WhenNear>
          <WhenNear key={`MarketSection-${route.id}`} height={1100}>
            <MarketSection route={route} />
          </WhenNear>
          <Button
            kind="soft"
            size={44}
            trailing="↗"
            accessibilityLabel={`Open ${label}’s route page on hermesagg.xyz`}
            onPress={() => void Linking.openURL(`${HERMES_SITE}/routes/${routeSlug(route)}`)}
          >
            {`Open ${label}’s route page`}
          </Button>
        </View>
      </InCard>
    </View>
  )
}
