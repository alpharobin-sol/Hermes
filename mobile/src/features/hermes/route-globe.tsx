import { useQuery } from '@tanstack/react-query'
import { geoGraticule10, geoOrthographic, geoPath, type GeoPermissibleObjects } from 'd3-geo'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Linking, Pressable, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native'
import Svg, { Circle, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg'

import { get, HERMES_SITE, type Attribution, type Route } from './api'
import countries from './countries.json'
import { routeLabel } from './routes'
import { fonts, radius, tabular, type, useTheme } from './theme'
import { Button, CoinGeckoCredit, LabelCaps, SectionHead, Segmented, Txt } from './ui'

// A route's globe in its Details, as on the website (frontend/components/intelligence/route-globe.tsx; owner's ask,
// 15 Dec 2026: "I want the globe to also exist inside of the app, when users click details"). A staking route with its
// own validators shows where its stake runs, by the country each server is hosted in; every route shows the pools
// Hermes tracks for its token on an abstract globe (rings by DEX, beads by size), never a map of places. Drawn in SVG
// with d3-geo's orthographic projection, so it ships in JavaScript alone. Drag to turn it, tap a country or a pool.

interface CountryStake {
  code: string
  stakeSol: number
  share: number
  validators: number
  rank: number
}

interface StakeGeography {
  epoch: number | null
  totalStakeSol: number
  validators: number
  countries: CountryStake[]
  concentration: { top3Share: number | null }
}

interface GlobePool {
  address: string
  name: string | null
  dexId: string
  liquidityUsd: number
  volumeUsd: number | null
  volumeChangePct: number | null
}

interface RouteActivity {
  stake: StakeGeography | null
  stakeScope: 'route' | 'solana'
  markets: {
    meta: { status: 'current' | 'stale' | 'partial' | 'unavailable' }
    token: { mint: string; symbol: string | null }
    overview: {
      pools: number
      dexes: number
      liquidityUsd: number | null
      volumeUsd: number | null
      volumeChangePct: number | null
    }
    dexes: { dexId: string; dex: string }[]
    globe: { pools: GlobePool[]; links: { from: string; to: string }[] }
  }
  attribution: { price: { text: string; url: string }; onchain: { text: string; url: string } }
}

interface CountryFeature {
  id: string
  properties: { n: string; c: [number, number] }
  geometry: GeoPermissibleObjects
}

const FEATURES = (countries as unknown as { features: CountryFeature[] }).features

// The stage keeps Night's colours in both themes, as the website's does
const STAGE = '#0c0605'
const LAND = 'rgba(70,44,32,0.75)'
const TEAL = [26, 181, 183]
const BRIGHT = [140, 245, 240]
const mix = (t: number, alpha = 1) => {
  const c = TEAL.map((v, i) => Math.round(v + (BRIGHT[i] - v) * t))
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`
}

function useRouteActivity(id: string) {
  return useQuery({
    queryKey: ['route-activity', id],
    queryFn: () => get<RouteActivity>(`/api/intelligence/route/${encodeURIComponent(id)}?window=7d`, (json) => json),
    staleTime: 60_000,
  })
}

const usd = (v: number | null | undefined) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  const a = Math.abs(v)
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`
  if (a >= 1e4) return `$${(v / 1e3).toFixed(1)}K`
  return `$${Math.round(v).toLocaleString('en-US')}`
}
const solText = (v: number) =>
  v >= 1e6 ? `${(v / 1e6).toFixed(2)}M SOL` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K SOL` : `${Math.round(v)} SOL`
const shareText = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v > 0 && v < 0.001 ? '<0.1%' : `${(v * 100).toFixed(1)}%`
const changeText = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
let regions: Intl.DisplayNames | null = null
const countryName = (code: string) => {
  try {
    regions ??= new Intl.DisplayNames(['en'], { type: 'region' })
    return regions.of(code) ?? code
  } catch {
    return FEATURES.find((f) => f.id === code)?.properties.n ?? code
  }
}

/** Ring latitude for the DEX at `index` of `count`, as on the website */
const ringLatitude = (index: number, count: number) => (count <= 1 ? 0 : 62 - (124 * index) / (count - 1))

export function RouteGlobe({ route }: { route: Route }) {
  const { c } = useTheme()
  const { data, isLoading } = useRouteActivity(route.id)
  const label = routeLabel(route)
  const stake = data?.stakeScope === 'route' ? data.stake : null
  const markets = data?.markets ?? null
  const hasMarkets = Boolean(markets && markets.meta.status !== 'unavailable' && markets.globe.pools.length > 0)
  const [picked, setPicked] = useState<'stake' | 'markets' | null>(null)
  const layer = picked ?? (stake ? 'stake' : 'markets')
  const [selected, setSelected] = useState<string | null>(null)

  if (isLoading) {
    return (
      <View style={{ gap: 12 }}>
        <SectionHead eyebrow="Globe" title="Where it runs and trades" />
        <View style={{ height: 280, borderRadius: radius.field, backgroundColor: c.hairline, opacity: 0.5 }} />
      </View>
    )
  }
  if (!data || (!stake && !hasMarkets)) return null

  const symbol = markets?.token.symbol ?? 'the token'
  const showStake = layer === 'stake' && stake
  const country = showStake && selected ? stake.countries.find((x) => x.code === selected) : null
  const pool = !showStake && selected ? markets?.globe.pools.find((p) => p.address === selected) : null
  const fullView = showStake
    ? `${HERMES_SITE}/intelligence?route=${encodeURIComponent(route.id)}`
    : `${HERMES_SITE}/intelligence?layer=markets&window=7d&asset=${markets?.token.mint ?? ''}`

  const cells: { label: string; value: string; accent?: boolean }[] = showStake
    ? [
        { label: 'Staked', value: solText(stake.totalStakeSol) },
        { label: 'Validators', value: String(stake.validators) },
        country
          ? { label: countryName(country.code), value: shareText(country.share), accent: true }
          : {
              label: 'Largest country',
              value: stake.countries[0]
                ? `${countryName(stake.countries[0].code)} ${shareText(stake.countries[0].share)}`
                : '—',
              accent: true,
            },
        { label: 'Top 3 countries', value: shareText(stake.concentration.top3Share) },
      ]
    : markets
      ? [
          {
            label: pool ? (pool.name ?? 'Pool') : 'Liquidity',
            value: usd(pool ? pool.liquidityUsd : markets.overview.liquidityUsd),
            accent: true,
          },
          { label: 'Volume, 7 days', value: usd(pool ? pool.volumeUsd : markets.overview.volumeUsd) },
          {
            label: '7-day change',
            value: changeText(pool ? pool.volumeChangePct : markets.overview.volumeChangePct),
          },
          { label: 'Pools and DEXs', value: `${markets.overview.pools} · ${markets.overview.dexes}` },
        ]
      : []

  return (
    <View style={{ gap: 12 }}>
      <SectionHead
        eyebrow="Globe"
        title={showStake ? `Where ${label}’s stake runs` : `Where ${symbol} trades`}
        line={
          showStake
            ? 'Its validators’ stake by the country each server is hosted in. Drag to turn it, tap a country.'
            : 'The pools Hermes tracks for it, by DEX and size. Abstract: not a map of places.'
        }
      />
      {stake && hasMarkets ? (
        <Segmented
          label="Globe"
          size={28}
          fit
          value={layer}
          onChange={(value) => {
            setPicked(value)
            setSelected(null)
          }}
          options={[
            { value: 'stake', label: 'Stake' },
            { value: 'markets', label: 'Markets' },
          ]}
        />
      ) : null}

      <Globe
        layer={showStake ? 'stake' : 'markets'}
        stake={stake}
        pools={markets?.globe.pools ?? []}
        links={markets?.globe.links ?? []}
        dexOrder={(markets?.dexes ?? []).map((d) => d.dexId)}
        selected={selected}
        onSelect={setSelected}
      />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {cells.map((cell) => (
          <View
            key={cell.label}
            style={{
              flexBasis: '47%',
              flexGrow: 1,
              borderRadius: radius.field,
              backgroundColor: c.plate,
              paddingHorizontal: 12,
              paddingVertical: 10,
              gap: 2,
            }}
          >
            <Txt muted numberOfLines={1} style={type.small}>
              {cell.label}
            </Txt>
            <Txt
              numberOfLines={1}
              style={{
                ...type.body,
                ...tabular,
                fontFamily: fonts.semibold,
                color: cell.accent ? c.ink : c.foreground,
              }}
            >
              {cell.value}
            </Txt>
          </View>
        ))}
      </View>

      {showStake ? (
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => void Linking.openURL('https://db-ip.com')}>
          <Txt muted style={type.micro}>
            From Solana’s validator list. IP Geolocation by DB-IP
          </Txt>
        </Pressable>
      ) : (
        <View style={{ gap: 2 }}>
          <CoinGeckoCredit attribution={data.attribution.price as Attribution} />
          <Pressable
            accessibilityRole="link"
            hitSlop={8}
            onPress={() => void Linking.openURL(data.attribution.onchain.url)}
          >
            <Txt muted style={type.micro}>
              {data.attribution.onchain.text}
            </Txt>
          </Pressable>
        </View>
      )}
      <Button
        kind="soft"
        size={36}
        trailing="↗"
        accessibilityLabel="Open Solana activity on hermesagg.xyz"
        onPress={() => void Linking.openURL(fullView)}
      >
        Open Solana activity
      </Button>
    </View>
  )
}

function Globe({
  layer,
  stake,
  pools,
  links,
  dexOrder,
  selected,
  onSelect,
}: {
  layer: 'stake' | 'markets'
  stake: StakeGeography | null
  pools: GlobePool[]
  links: { from: string; to: string }[]
  dexOrder: string[]
  selected: string | null
  onSelect: (id: string | null) => void
}) {
  const [width, setWidth] = useState(0)
  const [rotation, setRotation] = useState<[number, number]>([-12, -30])
  const drag = useRef<{ x: number; y: number; r: [number, number]; moved: boolean } | null>(null)
  const touchAt = useRef<{ x: number; y: number } | null>(null)
  // A drag turns the globe at most once a frame, however often the finger reports
  const next = useRef<[number, number] | null>(null)
  const frame = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    },
    [],
  )
  const height = Math.min(320, Math.max(240, width * 0.82))
  const size = Math.min(width, height) - 24

  const projection = useMemo(
    () =>
      geoOrthographic()
        .scale(size / 2)
        .translate([width / 2, height / 2])
        .rotate(rotation)
        .clipAngle(90),
    [size, width, height, rotation],
  )
  const path = useMemo(() => geoPath(projection), [projection])

  const shares = useMemo(() => new Map((stake?.countries ?? []).map((x) => [x.code, x.share])), [stake])
  const top = stake?.countries[0]?.share ?? 1
  // Countries without stake are drawn as one shape, so a turn redraws about 30 paths, not 237
  const land = useMemo(
    () =>
      ({
        type: 'GeometryCollection',
        geometries: FEATURES.filter((f) => !((shares.get(f.id) ?? 0) > 0)).map((f) => f.geometry),
      }) as GeoPermissibleObjects,
    [shares],
  )
  const lit = useMemo(() => FEATURES.filter((f) => (shares.get(f.id) ?? 0) > 0), [shares])

  // Pools on their DEX's ring, evenly around, deepest first, as the website places them
  const placed = useMemo(() => {
    const order = dexOrder.length ? dexOrder : [...new Set(pools.map((p) => p.dexId))]
    const max = Math.max(1, ...pools.map((p) => p.liquidityUsd))
    const byDex = new Map<string, GlobePool[]>()
    for (const p of pools) byDex.set(p.dexId, [...(byDex.get(p.dexId) ?? []), p])
    const out = new Map<string, { lng: number; lat: number; r: number; pool: GlobePool }>()
    order.forEach((dexId, index) => {
      const list = (byDex.get(dexId) ?? []).sort((a, b) => b.liquidityUsd - a.liquidityUsd)
      const lat = ringLatitude(index, order.length)
      list.forEach((pool, i) => {
        const lng = -180 + (360 * i) / Math.max(1, list.length) + index * 17
        out.set(pool.address, { lng, lat, r: 2.5 + 7 * Math.sqrt(pool.liquidityUsd / max), pool })
      })
    })
    return { order, out }
  }, [pools, dexOrder])

  const onLayout = (event: LayoutChangeEvent) => setWidth(Math.round(event.nativeEvent.layout.width))

  const start = (event: GestureResponderEvent) => {
    drag.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY, r: rotation, moved: false }
  }
  const move = (event: GestureResponderEvent) => {
    const d = drag.current
    if (!d) return
    const dx = event.nativeEvent.pageX - d.x
    const dy = event.nativeEvent.pageY - d.y
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true
    const k = 180 / Math.max(1, size)
    next.current = [d.r[0] + dx * k, Math.max(-80, Math.min(80, d.r[1] - dy * k))]
    if (frame.current === null) {
      frame.current = requestAnimationFrame(() => {
        frame.current = null
        if (next.current) setRotation(next.current)
      })
    }
  }
  const end = () => {
    drag.current = null
  }

  const visible = (lng: number, lat: number) => {
    const center = projection.invert?.([width / 2, height / 2])
    if (!center) return true
    const rad = Math.PI / 180
    const cos =
      Math.sin(lat * rad) * Math.sin(center[1] * rad) +
      Math.cos(lat * rad) * Math.cos(center[1] * rad) * Math.cos((lng - center[0]) * rad)
    return cos > 0
  }

  return (
    <View
      onLayout={onLayout}
      style={{ height, borderRadius: radius.field, backgroundColor: STAGE, overflow: 'hidden' }}
      onTouchStart={(event) => {
        touchAt.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }
      }}
      onStartShouldSetResponder={() => false}
      // A sideways drag turns the globe; an up-and-down one scrolls the page
      onMoveShouldSetResponder={(event) => {
        const at = touchAt.current
        if (!at) return false
        const dx = Math.abs(event.nativeEvent.pageX - at.x)
        const dy = Math.abs(event.nativeEvent.pageY - at.y)
        return dx > 6 && dx > dy
      }}
      onResponderGrant={start}
      onResponderMove={move}
      onResponderRelease={end}
      onResponderTerminate={end}
      onResponderTerminationRequest={() => false}
      accessibilityLabel={
        layer === 'stake' ? 'A globe of the route’s stake by country' : 'An abstract globe of the token’s pools by DEX'
      }
    >
      {width > 0 ? (
        <Svg width={width} height={height}>
          <Defs>
            <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
              <Stop offset="0.86" stopColor="#1ab5b7" stopOpacity={0} />
              <Stop offset="0.93" stopColor="#1ab5b7" stopOpacity={0.22} />
              <Stop offset="1" stopColor="#1ab5b7" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={width / 2} cy={height / 2} r={size / 2 + 14} fill="url(#glow)" />
          <Circle cx={width / 2} cy={height / 2} r={size / 2} fill="#140b08" stroke="rgba(26,181,183,0.35)" />
          {layer === 'stake' ? (
            <G>
              <Path
                d={path(land) ?? ''}
                fill={LAND}
                stroke="rgba(26,181,183,0.22)"
                strokeWidth={0.5}
                onPress={() => onSelect(null)}
              />
              {lit.map((feature) => {
                const d = path(feature.geometry)
                if (!d) return null
                const s = shares.get(feature.id) ?? 0
                const on = selected === feature.id
                const t = Math.sqrt(s / top)
                return (
                  <Path
                    key={feature.id}
                    d={d}
                    fill={on ? 'rgba(200,255,252,0.98)' : mix(t, 0.5 + 0.45 * t)}
                    stroke={on ? '#e8fffd' : 'rgba(26,181,183,0.22)'}
                    strokeWidth={on ? 1.2 : 0.5}
                    onPress={() => onSelect(on ? null : feature.id)}
                  />
                )
              })}
            </G>
          ) : (
            <G>
              <Path d={path(geoGraticule10()) ?? ''} stroke="rgba(26,181,183,0.08)" strokeWidth={0.5} fill="none" />
              {placed.order.map((dexId, index) => {
                const lat = ringLatitude(index, placed.order.length)
                const ring = {
                  type: 'LineString' as const,
                  coordinates: Array.from({ length: 73 }, (_, i) => [-180 + i * 5, lat]),
                }
                return (
                  <Path key={dexId} d={path(ring) ?? ''} stroke="rgba(26,181,183,0.3)" strokeWidth={1} fill="none" />
                )
              })}
              {links.map((link) => {
                const a = placed.out.get(link.from)
                const b = placed.out.get(link.to)
                if (!a || !b) return null
                const line = {
                  type: 'LineString' as const,
                  coordinates: [
                    [a.lng, a.lat],
                    [b.lng, b.lat],
                  ],
                }
                return (
                  <Path
                    key={`${link.from}-${link.to}`}
                    d={path(line) ?? ''}
                    stroke="rgba(140,245,240,0.35)"
                    strokeWidth={1}
                    fill="none"
                  />
                )
              })}
              {[...placed.out.values()].map(({ lng, lat, r, pool }) => {
                if (!visible(lng, lat)) return null
                const p = projection([lng, lat])
                if (!p) return null
                const on = selected === pool.address
                return (
                  <G key={pool.address}>
                    {on ? (
                      <Circle cx={p[0]} cy={p[1]} r={r + 5} fill="none" stroke="#e8fffd" strokeWidth={1.5} />
                    ) : null}
                    <Circle
                      cx={p[0]}
                      cy={p[1]}
                      r={r}
                      fill={on ? 'rgba(200,255,252,0.98)' : 'rgba(26,181,183,0.85)'}
                      onPress={() => onSelect(on ? null : pool.address)}
                    />
                  </G>
                )
              })}
            </G>
          )}
        </Svg>
      ) : null}
      {layer === 'stake' ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 10,
            top: 10,
            borderRadius: radius.row,
            backgroundColor: 'rgba(33,19,14,0.85)',
            paddingHorizontal: 10,
            paddingVertical: 6,
          }}
        >
          <LabelCaps style={{ color: '#c7a988' }}>Brighter: more stake</LabelCaps>
        </View>
      ) : null}
    </View>
  )
}
