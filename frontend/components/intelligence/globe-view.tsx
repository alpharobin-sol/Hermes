"use client"

import { useEffect, useRef } from "react"
import type { CountryFeature } from "./geo"
import type { GlobePool, PoolLink } from "@/lib/api/intelligence-api"

// The 3D globe (globe.gl, on three.js), loaded only on a screen that shows it.
// - stake: the earth with each country raised and lit teal by its share of the stake, after the owner's reference.
// - markets: an abstract sphere with no land. Each DEX is a ring, each pool a bead on it sized by liquidity, and arcs join
//   pools of the same pair. Placed by DEX and size, never by a place.
// The page passes the data and the selection; the globe reports hover and click. Nothing here works out a figure.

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

const mix = (t: number, alpha = 1) => {
  const c = TEAL.map((v, i) => Math.round(v + (BRIGHT[i] - v) * t))
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`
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

export function GlobeView(props: GlobeViewProps) {
  const host = useRef<HTMLDivElement>(null)
  const globe = useRef<any>(null)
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
        const { default: Globe } = await import("globe.gl")
        if (disposed || !host.current) return
        const lowPower = window.matchMedia("(max-width: 640px)").matches
        const instance = new Globe(element, { rendererConfig: { antialias: !lowPower, alpha: true, powerPreference: "low-power" }, animateIn: false })
        instance
          .backgroundColor("rgba(0,0,0,0)")
          .showAtmosphere(true)
          .atmosphereColor("#1ab5b7")
          .atmosphereAltitude(0.16)
          .showGraticules(false)
          .pointOfView(homeFor(element.clientWidth), 0)
        // The globe's own material (a Phong material): deep umber, a faint teal glow from within
        const material = instance.globeMaterial() as any
        material.color?.set?.("#140b08")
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
        apply()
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
        globe.current?._destructor()
      } catch {
        // already gone
      }
      globe.current = null
      element.replaceChildren()
    }
  }, [])

  // Every prop change redraws the layers
  useEffect(() => {
    apply()
  })

  function apply() {
    const instance = globe.current
    if (!instance) return
    const { layer, countries, stake, pools, links, dexOrder, selected, reducedMotion } = latest.current
    const top = Math.max(0.0001, ...stake.values())
    const isSelected = (target: GlobeTarget) =>
      selected && selected.kind === target.kind && (target.kind === "country" ? (selected as any).code === target.code : (selected as any).address === target.address)

    instance.controls().autoRotate = instance.controls().autoRotate && !reducedMotion

    if (layer === "stake") {
      instance
        .polygonsData(countries)
        .polygonGeoJsonGeometry((d: CountryFeature) => d.geometry)
        .polygonAltitude((d: CountryFeature) => {
          const s = stake.get(d.id) ?? 0
          return s > 0 ? 0.01 + 0.2 * Math.sqrt(s / top) : 0.004
        })
        .polygonCapColor((d: CountryFeature) => {
          const s = stake.get(d.id) ?? 0
          if (isSelected({ kind: "country", code: d.id })) return "rgba(200,255,252,0.98)"
          return s > 0 ? mix(Math.sqrt(s / top), 0.55 + 0.4 * Math.sqrt(s / top)) : "rgba(70,44,32,0.55)"
        })
        .polygonSideColor((d: CountryFeature) => ((stake.get(d.id) ?? 0) > 0 ? "rgba(26,181,183,0.28)" : "rgba(70,44,32,0.25)"))
        .polygonStrokeColor((d: CountryFeature) => (isSelected({ kind: "country", code: d.id }) ? "#e8fffd" : "rgba(26,181,183,0.18)"))
        .polygonsTransitionDuration(reducedMotion ? 0 : 250)
        .onPolygonHover((d: CountryFeature | null) => latest.current.onHover(d ? { kind: "country", code: d.id } : null))
        .onPolygonClick((d: CountryFeature) => latest.current.onSelect({ kind: "country", code: d.id }))
        .pointsData([])
        .arcsData([])
        .pathsData([])
        .labelsData([])
        .ringsData([])
      return
    }

    const placed = placePools(pools, dexOrder)
    const maxLiquidity = Math.max(1, ...pools.map((p) => p.liquidityUsd))
    const beads = [...placed.values()]
    const selectedPool = selected?.kind === "pool" ? placed.get(selected.address) : undefined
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
      .pointsData(beads)
      .pointLat("lat")
      .pointLng("lng")
      .pointAltitude((d: any) => 0.01 + 0.28 * Math.sqrt(d.pool.liquidityUsd / maxLiquidity))
      .pointRadius((d: any) => 0.45 + 1.1 * Math.sqrt(d.pool.liquidityUsd / maxLiquidity))
      .pointColor((d: any) => (isSelected({ kind: "pool", address: d.pool.address }) ? "#e8fffd" : mix(Math.sqrt(d.pool.liquidityUsd / maxLiquidity), 0.9)))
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
      .arcColor((d: any) =>
        selectedPool && (d.link.from === selectedPool.pool.address || d.link.to === selectedPool.pool.address)
          ? ["rgba(200,255,252,0.95)", "rgba(200,255,252,0.95)"]
          : ["rgba(26,181,183,0.5)", "rgba(26,181,183,0.12)"]
      )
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
      .ringsData(selectedPool && !reducedMotion ? [selectedPool] : [])
      .ringLat("lat")
      .ringLng("lng")
      .ringColor(() => (t: number) => `rgba(140,245,240,${1 - t})`)
      .ringMaxRadius(4)
      .ringPropagationSpeed(2)
      .ringRepeatPeriod(1200)
  }

  return <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" aria-hidden="true" />
}
