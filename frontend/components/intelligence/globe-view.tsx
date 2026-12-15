"use client"

import { memo, useEffect, useRef } from "react"
import { geoEquirectangular, geoPath } from "d3-geo"
import type { CountryFeature } from "./geo"
import type { GlobePool, PoolLink } from "@/lib/api/intelligence-api"

// The 3D globe (globe.gl, on three.js), loaded only on a screen that shows it.
// - stake: the earth with each country raised and lit teal by its share of the stake, after the owner's reference.
// - markets: an abstract sphere with no land. Each DEX is a ring, each pool a bead on it sized by liquidity, and arcs join
//   pools of the same pair. Placed by DEX and size, never by a place.
// The page passes the data and the selection; the globe reports hover and click. Nothing here works out a figure.
//
// Speed (owner's report, 15 Dec 2026: "The globe is super sluggish to interact with"): every country used to be its own
// see-through 3D shape, 438 shapes and about 1,300 draws a frame, and every pointer move rebuilt them all. Now the land
// is painted once onto the globe's surface, only countries with stake are raised (about 30 for all of Solana), every
// colour is solid so nothing needs sorting, and the layers are rebuilt only when the data changes; a new selection
// only recolours.

export type Layer = "stake" | "markets"

export type GlobeTarget = { kind: "country"; code: string } | { kind: "pool"; address: string }

export interface GlobeViewProps {
  layer: Layer
  countries: CountryFeature[]
  stake: Map<string, number> // country code to its share, 0 to 1
  pools: GlobePool[]
  links: PoolLink[]
  dexOrder: string[] // DEX ids, deepest first: ring order
  dexNames: Map<string, string>
  selected: GlobeTarget | null
  reducedMotion: boolean
  onHover: (target: GlobeTarget | null) => void
  onSelect: (target: GlobeTarget | null) => void
  onReady?: (controls: GlobeControls) => void
  onFail?: () => void
}

export interface GlobeControls {
  zoom: (factor: number) => void
  reset: () => void
}

const TEAL = [26, 181, 183] as const
const BRIGHT = [140, 245, 240] as const
const HOME = { lat: 30, lng: 12, altitude: 2.3 }
// A narrow stage stands further back, so the tallest country stays inside the frame
const homeFor = (width: number) => ({ ...HOME, altitude: width < 520 ? 2.9 : HOME.altitude })

// The ground the globe is painted on, and its land: the colours the see-through shapes used to blend to
const OCEAN = [20, 11, 8] as const
const LAND = [48, 29, 21] as const
const BORDER = "rgba(26,181,183,0.2)"

const mix = (t: number, alpha = 1) => {
  const c = TEAL.map((v, i) => Math.round(v + (BRIGHT[i] - v) * t))
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`
}

/** A solid colour: teal for share t, laid over the ground at the strength the see-through version had */
const solid = (t: number) => {
  const a = 0.55 + 0.4 * t
  const c = TEAL.map((v, i) => Math.round((v + (BRIGHT[i] - v) * t) * a + OCEAN[i] * (1 - a)))
  return `rgb(${c[0]},${c[1]},${c[2]})`
}
const SIDE = "rgb(22,59,57)"
const PICKED = "rgb(200,255,252)"

/** Twice a ring's area in square degrees, enough to compare parts of one country */
const ringArea = (ring: number[][]) => {
  let a = 0
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
  return Math.abs(a / 2)
}

// The raised shape of a country: its mainland and any part of a square degree or more. Small islands stay painted on
// the surface, since a raised speck can't be seen and each part costs two draws a frame. Kept per country, so the
// globe sees the same object every time and never rebuilds it.
const raisedShapes = new WeakMap<CountryFeature, CountryFeature>()
function raised(country: CountryFeature): CountryFeature {
  const known = raisedShapes.get(country)
  if (known) return known
  const geometry = country.geometry as any
  let shape = country
  if (geometry?.type === "MultiPolygon" && geometry.coordinates.length > 1) {
    const parts = geometry.coordinates as number[][][][]
    const sizes = parts.map((part) => ringArea(part[0]))
    const largest = sizes.indexOf(Math.max(...sizes))
    const kept = parts.filter((_, i) => i === largest || sizes[i] >= 1)
    if (kept.length < parts.length) shape = { ...country, geometry: { type: "MultiPolygon", coordinates: kept } as any }
  }
  raisedShapes.set(country, shape)
  return shape
}

/** Every country's shape painted once onto an equirectangular canvas, the globe's surface */
function paintLand(countries: CountryFeature[], width: number) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = width / 2
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  ctx.fillStyle = `rgb(${OCEAN.join(",")})`
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const path = geoPath(geoEquirectangular().scale(width / (2 * Math.PI)).translate([width / 2, width / 4]).precision(0.2), ctx)
  ctx.beginPath()
  for (const country of countries) path(country as any)
  ctx.fillStyle = `rgb(${LAND.join(",")})`
  ctx.fill()
  ctx.strokeStyle = BORDER
  ctx.lineWidth = Math.max(1, width / 2048)
  ctx.stroke()
  return canvas
}

/** Ring latitude for the DEX at `index` of `count`: spread between 62° north and 62° south */
export const ringLatitude = (index: number, count: number) => (count <= 1 ? 0 : 62 - (124 * index) / (count - 1))

/** Where each pool sits on its DEX's ring: evenly around, deepest first */
export function placePools(pools: GlobePool[], dexOrder: string[]) {
  const byDex = new Map<string, GlobePool[]>()
  for (const pool of pools) byDex.set(pool.dexId, [...(byDex.get(pool.dexId) ?? []), pool])
  const placed = new Map<string, { lat: number; lng: number; pool: GlobePool }>()
  dexOrder.forEach((dexId, index) => {
    const list = (byDex.get(dexId) ?? []).sort((a, b) => b.liquidityUsd - a.liquidityUsd)
    const lat = ringLatitude(index, dexOrder.length)
    const offset = index * 37 // each ring starts somewhere else, so beads don't line up in a column
    list.forEach((pool, i) => placed.set(pool.address, { lat, lng: ((offset + (360 * i) / Math.max(list.length, 1)) % 360) - 180, pool }))
  })
  return placed
}

function GlobeViewInner(props: GlobeViewProps) {
  const host = useRef<HTMLDivElement>(null)
  const globe = useRef<any>(null)
  const three = useRef<any>(null)
  const land = useRef<{ countries: CountryFeature[]; texture: any } | null>(null)
  const latest = useRef(props)
  latest.current = props

  // Build once
  useEffect(() => {
    let disposed = false
    let resize: ResizeObserver | null = null
    let visible: IntersectionObserver | null = null
    const element = host.current
    if (!element) return
    ;(async () => {
      try {
        const [{ default: Globe }, THREE] = await Promise.all([import("globe.gl"), import("three")])
        if (disposed || !host.current) return
        three.current = THREE
        const lowPower = window.matchMedia("(max-width: 640px)").matches
        const instance = new Globe(element, { rendererConfig: { antialias: !lowPower, alpha: true, powerPreference: "default" }, animateIn: false })
        instance
          .backgroundColor("rgba(0,0,0,0)")
          .showAtmosphere(true)
          .atmosphereColor("#1ab5b7")
          .atmosphereAltitude(0.16)
          .showGraticules(false)
          .pointOfView(homeFor(element.clientWidth), 0)
        // The globe's own material (a Phong material): deep umber, a faint teal glow from within
        const material = instance.globeMaterial() as any
        material.color?.set?.(`rgb(${OCEAN.join(",")})`)
        material.emissive?.set?.("#0b1a1b")
        material.shininess = 6
        instance.renderer().setPixelRatio(Math.min(window.devicePixelRatio || 1, lowPower ? 1.5 : 2))
        const controls = instance.controls()
        controls.autoRotate = !latest.current.reducedMotion
        controls.autoRotateSpeed = 0.35
        controls.enableDamping = !latest.current.reducedMotion
        controls.minDistance = 140
        controls.maxDistance = 520
        // Someone turning the globe takes over: it stops turning on its own
        controls.addEventListener("start", () => {
          controls.autoRotate = false
        })
        globe.current = instance
        const fit = () => instance.width(element.clientWidth).height(element.clientHeight)
        fit()
        resize = new ResizeObserver(fit)
        resize.observe(element)
        // No frames while the globe is off screen
        visible = new IntersectionObserver(([entry]) => (entry.isIntersecting ? instance.resumeAnimation() : instance.pauseAnimation()))
        visible.observe(element)
        applyData()
        latest.current.onReady?.({
          zoom: (factor) => {
            const view = instance.pointOfView()
            instance.pointOfView({ ...view, altitude: Math.min(4, Math.max(0.6, view.altitude * factor)) }, latest.current.reducedMotion ? 0 : 250)
          },
          reset: () => {
            controls.autoRotate = !latest.current.reducedMotion
            instance.pointOfView(homeFor(element.clientWidth), latest.current.reducedMotion ? 0 : 250)
          },
        })
      } catch {
        if (!disposed) latest.current.onFail?.()
      }
    })()
    return () => {
      disposed = true
      resize?.disconnect()
      visible?.disconnect()
      try {
        land.current?.texture?.dispose?.()
        globe.current?._destructor()
      } catch {
        // already gone
      }
      land.current = null
      globe.current = null
      element.replaceChildren()
    }
  }, [])

  // The data redraws the layers; a new selection only recolours
  const { layer, countries, stake, pools, links, dexOrder, dexNames, selected, reducedMotion } = props
  useEffect(() => {
    applyData()
  }, [layer, countries, stake, pools, links, dexOrder, dexNames, reducedMotion])
  useEffect(() => {
    applySelection()
  }, [selected])

  const isSelected = (target: GlobeTarget) => {
    const { selected } = latest.current
    return Boolean(
      selected && selected.kind === target.kind && (target.kind === "country" ? (selected as any).code === target.code : (selected as any).address === target.address)
    )
  }

  /** The land painted onto the globe for the stake layer; a bare sphere for markets */
  function paintSurface(on: boolean) {
    const instance = globe.current
    const THREE = three.current
    if (!instance || !THREE) return
    const material = instance.globeMaterial() as any
    const { countries } = latest.current
    if (on && countries.length > 0) {
      if (land.current?.countries !== countries) {
        land.current?.texture?.dispose?.()
        const canvas = paintLand(countries, window.matchMedia("(max-width: 640px)").matches ? 2048 : 4096)
        if (!canvas) return
        const texture = new THREE.CanvasTexture(canvas)
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = Math.min(4, instance.renderer().capabilities.getMaxAnisotropy())
        land.current = { countries, texture }
      }
      material.map = land.current!.texture
      material.color?.set?.("#ffffff")
    } else {
      material.map = null
      material.color?.set?.(`rgb(${OCEAN.join(",")})`)
    }
    material.needsUpdate = true
  }

  function applyData() {
    const instance = globe.current
    if (!instance) return
    const { layer, countries, stake, pools, links, dexOrder, reducedMotion } = latest.current
    instance.controls().autoRotate = instance.controls().autoRotate && !reducedMotion

    if (layer === "stake") {
      paintSurface(true)
      const top = Math.max(0.0001, ...stake.values())
      instance
        .polygonsData(countries.filter((d) => (stake.get(d.id) ?? 0) > 0).map(raised))
        .polygonGeoJsonGeometry((d: CountryFeature) => d.geometry)
        .polygonAltitude((d: CountryFeature) => 0.01 + 0.2 * Math.sqrt((stake.get(d.id) ?? 0) / top))
        .polygonSideColor(() => SIDE)
        .polygonsTransitionDuration(reducedMotion ? 0 : 250)
        .onPolygonHover((d: CountryFeature | null) => latest.current.onHover(d ? { kind: "country", code: d.id } : null))
        .onPolygonClick((d: CountryFeature) => latest.current.onSelect({ kind: "country", code: d.id }))
        .pointsData([])
        .arcsData([])
        .pathsData([])
        .labelsData([])
        .ringsData([])
      applySelection()
      return
    }

    paintSurface(false)
    const placed = placePools(pools, dexOrder)
    const maxLiquidity = Math.max(1, ...pools.map((p) => p.liquidityUsd))
    instance
      .polygonsData([])
      .pathsData(
        dexOrder.map((dexId, index) => {
          const lat = ringLatitude(index, dexOrder.length)
          return { dexId, points: Array.from({ length: 121 }, (_, i) => ({ lat, lng: -180 + i * 3 })) }
        })
      )
      .pathPoints("points")
      .pathPointLat("lat")
      .pathPointLng("lng")
      .pathPointAlt(() => 0.002)
      .pathColor(() => "rgba(26,181,183,0.22)")
      .pathStroke(0.4)
      .pathTransitionDuration(0)
      .pointsData([...placed.values()])
      .pointLat("lat")
      .pointLng("lng")
      .pointAltitude((d: any) => 0.01 + 0.28 * Math.sqrt(d.pool.liquidityUsd / maxLiquidity))
      .pointRadius((d: any) => 0.45 + 1.1 * Math.sqrt(d.pool.liquidityUsd / maxLiquidity))
      .pointResolution(10)
      .pointsTransitionDuration(reducedMotion ? 0 : 250)
      .onPointHover((d: any) => latest.current.onHover(d ? { kind: "pool", address: d.pool.address } : null))
      .onPointClick((d: any) => latest.current.onSelect({ kind: "pool", address: d.pool.address }))
      .arcsData(
        links
          .map((link) => ({ link, from: placed.get(link.from), to: placed.get(link.to) }))
          .filter((arc) => arc.from && arc.to)
      )
      .arcStartLat((d: any) => d.from.lat)
      .arcStartLng((d: any) => d.from.lng)
      .arcEndLat((d: any) => d.to.lat)
      .arcEndLng((d: any) => d.to.lng)
      .arcStroke(0.35)
      .arcAltitudeAutoScale(0.35)
      .arcDashLength(reducedMotion ? 1 : 0.5)
      .arcDashGap(reducedMotion ? 0 : 0.25)
      .arcDashAnimateTime(reducedMotion ? 0 : 4000)
      .arcsTransitionDuration(0)
      .labelsData(dexOrder.map((dexId, index) => ({ dexId, lat: ringLatitude(index, dexOrder.length) + 2.2, lng: -170 + index * 37 })))
      .labelLat("lat")
      .labelLng("lng")
      .labelText((d: any) => latest.current.dexNames.get(d.dexId) ?? d.dexId)
      .labelSize(1.6)
      .labelColor(() => "rgba(199,169,136,0.85)")
      .labelDotRadius(0)
      .labelAltitude(0.004)
      .labelResolution(2)
      .ringLat("lat")
      .ringLng("lng")
      .ringColor(() => (t: number) => `rgba(140,245,240,${1 - t})`)
      .ringMaxRadius(4)
      .ringPropagationSpeed(2)
      .ringRepeatPeriod(1200)
    applySelection()
  }

  /** Colours that follow the selection, set without rebuilding a shape */
  function applySelection() {
    const instance = globe.current
    if (!instance) return
    const { layer, stake, pools, dexOrder, selected, reducedMotion } = latest.current
    if (layer === "stake") {
      const top = Math.max(0.0001, ...stake.values())
      instance
        .polygonCapColor((d: CountryFeature) => (isSelected({ kind: "country", code: d.id }) ? PICKED : solid(Math.sqrt((stake.get(d.id) ?? 0) / top))))
        // An outline only on the picked country: the painted borders carry the rest, and each outline is a draw a frame
        .polygonStrokeColor((d: CountryFeature) => (isSelected({ kind: "country", code: d.id }) ? "#e8fffd" : false))
      return
    }
    const maxLiquidity = Math.max(1, ...pools.map((p) => p.liquidityUsd))
    const placed = placePools(pools, dexOrder)
    const selectedPool = selected?.kind === "pool" ? placed.get(selected.address) : undefined
    instance
      .pointColor((d: any) => (isSelected({ kind: "pool", address: d.pool.address }) ? "#e8fffd" : mix(Math.sqrt(d.pool.liquidityUsd / maxLiquidity), 0.9)))
      .arcColor((d: any) =>
        selectedPool && (d.link.from === selectedPool.pool.address || d.link.to === selectedPool.pool.address)
          ? ["rgba(200,255,252,0.95)", "rgba(200,255,252,0.95)"]
          : ["rgba(26,181,183,0.5)", "rgba(26,181,183,0.12)"]
      )
      .ringsData(selectedPool && !reducedMotion ? [selectedPool] : [])
  }

  return <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" aria-hidden="true" />
}

/** Draws only when its data or selection changes, never on a pointer move in the page around it */
export const GlobeView = memo(GlobeViewInner)
