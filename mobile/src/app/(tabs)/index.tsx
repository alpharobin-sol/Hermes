import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native'

import type { Route } from '@/features/hermes/api'
import { useRoutes, useStatus } from '@/features/hermes/data'
import { agoText, pctText } from '@/features/hermes/format'
import {
  bestApyRoute,
  isTopRated,
  listedRoutes,
  routePaused,
  safetyText,
  TOKENS,
  typeLabel,
  type DepositToken,
} from '@/features/hermes/routes'
import { colors, fonts, radius, type } from '@/features/hermes/theme'
import {
  Button,
  Card,
  Eyebrow,
  Heading,
  Loading,
  Logo,
  Num,
  Screen,
  Segmented,
  StatusLine,
  Tag,
  Txt,
} from '@/features/hermes/ui'

type Shown = 'top' | 'all'

// The app opens on the tool, like the website's /app: every route for a token, Top rated first, each with its Safety
// Score and today's APY. A route opens its page, with why it scores what it does and the deposit.
export default function RoutesScreen() {
  const routes = useRoutes()
  const status = useStatus()
  const [token, setToken] = useState<DepositToken>('SOL')
  const [view, setView] = useState<Shown>('top')

  const all = listedRoutes(routes.data?.routes ?? [], token)
  const top = all.filter(isTopRated)
  const shown = view === 'top' ? top : all
  const best = bestApyRoute(shown)
  const updated = all.reduce<string | null>(
    (latest, r) => (!latest || r.updatedAt > latest ? r.updatedAt : latest),
    null,
  )

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={routes.isRefetching}
          onRefresh={() => {
            void routes.refetch()
            void status.refetch()
          }}
          tintColor={colors.muted}
        />
      }
    >
      <View style={{ gap: 4 }}>
        <Eyebrow>Hermes · Mainnet beta</Eyebrow>
        <Heading>Compare routes</Heading>
        <Txt muted style={type.small}>
          Live rates across Solana staking and lending, each rated by a Safety Score from live data. You sign every
          deposit in your own wallet.
        </Txt>
      </View>

      {status.data ? <StatusLine status={status.data} /> : null}

      <Segmented
        label="Token"
        options={TOKENS.map((t) => ({ value: t, label: t }))}
        value={token}
        onChange={(t) => setToken(t as DepositToken)}
      />

      {routes.isLoading ? <Loading /> : null}

      {routes.isError && !routes.data ? (
        <Card>
          <Txt>{routes.error instanceof Error ? routes.error.message : "Hermes didn't answer."}</Txt>
          <Button kind="soft" onPress={() => void routes.refetch()}>
            Try again
          </Button>
        </Card>
      ) : null}

      {routes.data ? (
        <>
          <Segmented
            label="Routes shown"
            options={[
              { value: 'top', label: `Top rated · ${top.length}` },
              { value: 'all', label: `All routes · ${all.length}` },
            ]}
            value={view}
            onChange={(v) => setView(v as Shown)}
          />

          {shown.length === 0 ? (
            <Card>
              <Txt style={{ fontFamily: fonts.semibold }}>No {token} route is top rated right now</Txt>
              <Txt muted style={type.small}>
                Top rated needs a Safety Score of 80 or more and a reserve that isn’t nearly all borrowed. Some scores
                wait on data after a restart.
              </Txt>
              <Button kind="soft" onPress={() => setView('all')}>
                {`Show all ${all.length} routes`}
              </Button>
            </Card>
          ) : (
            <Card style={{ padding: 8, gap: 0 }}>
              {shown.map((route) => (
                <RouteRow key={route.id} route={route} best={route.id === best?.id && shown.length > 1} />
              ))}
            </Card>
          )}

          <Txt muted style={{ ...type.micro, paddingHorizontal: 4 }}>
            APY is today’s rate from the chain or the protocol, never a promise.
            {updated ? ` Read ${agoText(updated)}.` : ''} Tap a route to see why it scores what it does.
          </Txt>
        </>
      ) : null}
    </Screen>
  )
}

function RouteRow({ route, best }: { route: Route; best: boolean }) {
  const paused = routePaused(route)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${route.name}, ${typeLabel(route)}, ${safetyText(route)}, ${pctText(route.apy)} APY`}
      onPress={() => router.push({ pathname: '/route/[id]', params: { id: route.id } })}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.plate }]}
    >
      <Logo routeId={route.id} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt style={{ fontFamily: fonts.semibold, flexShrink: 1 }} numberOfLines={1}>
            {route.name}
          </Txt>
          {best ? <Tag tone="best">Best APY</Tag> : null}
          {paused ? <Tag>Paused</Tag> : null}
        </View>
        <Txt muted style={type.small} numberOfLines={1}>
          {safetyText(route)} · {typeLabel(route)}
        </Txt>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Num style={{ ...type.lead, fontFamily: fonts.semibold }}>{pctText(route.apy)}</Num>
        <Txt muted style={type.micro}>
          APY
        </Txt>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.row, minHeight: 70 },
})
