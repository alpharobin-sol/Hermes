"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Globe2, Map as MapIcon, Minus, Plus, RotateCcw } from "lucide-react"
import { cn } from "@/lib/utils"
import type { GlobePool, PoolLink } from "@/lib/api/intelligence-api"
import { canDrawGlobe, loadCountries, type CountryFeature } from "./geo"
import { GlobeView, type GlobeControls, type GlobeTarget, type Layer } from "./globe-view"
import { FlatMap } from "./flat-map"

// The globe or its flat map, with zoom, reset and the Globe/Flat switch, and a card that follows the pointer over a
// country or pool. Shared by the Solana activity page and a route's Details in the app. Falls back to the flat map when
// the screen can't draw 3D, the data saver is on, or the country shapes don't load as a globe would need.
// The pointer never re-renders the globe: the card under it is moved by hand, and only a new country or pool under the
// pointer redraws the card's content.

export interface GlobeCanvasProps {
  layer: Layer
  stake: Map<string, number>
  pools: GlobePool[]
  links: PoolLink[]
  dexOrder: string[]
  dexNames: Map<string, string>
  selected: GlobeTarget | null
  onSelect: (target: GlobeTarget | null) => void
  renderHover: (target: GlobeTarget) => ReactNode
  className?: string
  label: string
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setReduced(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])
  return reduced
}

export function GlobeCanvas({ layer, stake, pools, links, dexOrder, dexNames, selected, onSelect, renderHover, className, label }: GlobeCanvasProps) {
  const reducedMotion = useReducedMotion()
  const [countries, setCountries] = useState<CountryFeature[] | null>(null)
  const [shapesFailed, setShapesFailed] = useState(false)
  const [mode, setMode] = useState<"globe" | "flat" | null>(null)
  const [hover, setHover] = useState<GlobeTarget | null>(null)
  const [canHover, setCanHover] = useState(false)
  const [gl, setGl] = useState(false)
  const controls = useRef<GlobeControls | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const frame = useRef(0)
  const hoverKey = useRef("")
  const hovers = useRef(false)
  const select = useRef(onSelect)
  select.current = onSelect

  useEffect(() => {
    const can = canDrawGlobe()
    setGl(can)
    setMode(can ? "globe" : "flat")
    hovers.current = window.matchMedia("(hover: hover)").matches
    setCanHover(hovers.current)
    loadCountries()
      .then(setCountries)
      .catch(() => setShapesFailed(true))
    return () => cancelAnimationFrame(frame.current)
  }, [])

  // The card follows the pointer without a render: its position is written straight to the element, once a frame
  const place = useCallback(() => {
    frame.current = 0
    const el = card.current
    const at = pointer.current
    const host = box.current
    if (!el || !at || !host) return
    el.style.left = `${Math.max(8, Math.min(at.x + 16, host.clientWidth - 264))}px`
    el.style.top = `${Math.max(8, Math.min(at.y + 16, host.clientHeight - 180))}px`
  }, [])
  useLayoutEffect(() => {
    if (hover) place()
  }, [hover, place])

  const onReady = useCallback((c: GlobeControls) => {
    controls.current = c
  }, [])
  const onFail = useCallback(() => setMode("flat"), [])
  // Touch screens get no hover card; a pointer that hovers redraws the card only when what's under it changes
  const onHover = useCallback((target: GlobeTarget | null) => {
    if (!hovers.current) return
    const key = target ? (target.kind === "country" ? `c:${target.code}` : `p:${target.address}`) : ""
    if (key === hoverKey.current) return
    hoverKey.current = key
    setHover(target)
  }, [])
  const onPick = useCallback((target: GlobeTarget | null) => select.current(target), [])

  const needsShapes = layer === "stake"
  const ready = mode !== null && (!needsShapes || countries !== null)

  return (
    <div
      ref={box}
      className={cn("relative overflow-hidden", className)}
      onPointerMove={(event) => {
        if (!canHover || !box.current) return
        const rect = box.current.getBoundingClientRect()
        pointer.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }
        if (hoverKey.current && !frame.current) frame.current = requestAnimationFrame(place)
      }}
      onPointerLeave={() => {
        pointer.current = null
        onHover(null)
      }}
    >
      <span className="sr-only">{label}</span>
      {!ready && !shapesFailed && <div className="absolute inset-0 grid place-items-center text-small text-muted-foreground">Drawing the globe…</div>}
      {needsShapes && shapesFailed && (
        <div className="absolute inset-0 grid place-items-center px-6 text-center text-small text-muted-foreground">
          The country shapes didn’t load. The figures below are unaffected.
        </div>
      )}
      {ready && mode === "globe" && (
        <GlobeView
          layer={layer}
          countries={countries ?? []}
          stake={stake}
          pools={pools}
          links={links}
          dexOrder={dexOrder}
          dexNames={dexNames}
          selected={selected}
          reducedMotion={reducedMotion}
          onHover={onHover}
          onSelect={onPick}
          onReady={onReady}
          onFail={onFail}
        />
      )}
      {ready && mode === "flat" && (
        <FlatMap
          layer={layer}
          countries={countries ?? []}
          stake={stake}
          pools={pools}
          links={links}
          dexOrder={dexOrder}
          dexNames={dexNames}
          selected={selected}
          onHover={onHover}
          onSelect={onPick}
        />
      )}

      {/* The card under the pointer, on screens with a pointer that hovers */}
      {hover && (
        <div ref={card} className="pointer-events-none absolute left-0 top-0 z-20 w-[248px] rounded-card bg-card/95 p-4 shadow-menu backdrop-blur">
          {renderHover(hover)}
        </div>
      )}

      <div className="absolute bottom-4 right-4 z-10 flex items-center gap-2">
        {mode === "globe" && (
          <>
            <button type="button" aria-label="Zoom in" onClick={() => controls.current?.zoom(0.8)} className="grid size-9 place-items-center rounded-full border border-border bg-card/90 text-foreground transition-colors duration-150 hover:bg-secondary">
              <Plus className="size-4" aria-hidden="true" />
            </button>
            <button type="button" aria-label="Zoom out" onClick={() => controls.current?.zoom(1.25)} className="grid size-9 place-items-center rounded-full border border-border bg-card/90 text-foreground transition-colors duration-150 hover:bg-secondary">
              <Minus className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Reset view"
              onClick={() => {
                controls.current?.reset()
                onSelect(null)
              }}
              className="grid size-9 place-items-center rounded-full border border-border bg-card/90 text-foreground transition-colors duration-150 hover:bg-secondary"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
            </button>
          </>
        )}
        {mode === "flat" && selected && (
          <button type="button" aria-label="Clear the selection" onClick={() => onSelect(null)} className="grid size-9 place-items-center rounded-full border border-border bg-card/90 text-foreground transition-colors duration-150 hover:bg-secondary">
            <RotateCcw className="size-4" aria-hidden="true" />
          </button>
        )}
        {mode !== null && gl && (
          <button
            type="button"
            onClick={() => setMode(mode === "globe" ? "flat" : "globe")}
            className="btn-soft pill pill-36 bg-card/90 text-small"
            aria-label={mode === "globe" ? "Show as a flat map" : "Show as a globe"}
          >
            {mode === "globe" ? <MapIcon className="size-4" aria-hidden="true" /> : <Globe2 className="size-4" aria-hidden="true" />}
            <span>{mode === "globe" ? "Flat" : "Globe"}</span>
          </button>
        )}
      </div>
    </div>
  )
}
