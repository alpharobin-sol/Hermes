"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Globe2, Map as MapIcon, Minus, Plus, RotateCcw } from "lucide-react"
import { cn } from "@/lib/utils"
import type { GlobePool, PoolLink } from "@/lib/api/intelligence-api"
import { canDrawGlobe, loadCountries, type CountryFeature } from "./geo"
import { GlobeView, type GlobeControls, type GlobeTarget, type Layer } from "./globe-view"
import { FlatMap } from "./flat-map"

// The globe or its flat map, with zoom, reset and the Globe/Flat switch, and a card that follows the pointer over a
// country or pool. Shared by the Solana activity page and a route's Details in the app. Falls back to the flat map when
// the screen can't draw 3D, the data saver is on, or the country shapes don't load as a globe would need.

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
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  const [canHover, setCanHover] = useState(false)
  const [gl, setGl] = useState(false)
  const controls = useRef<GlobeControls | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const can = canDrawGlobe()
    setGl(can)
    setMode(can ? "globe" : "flat")
    setCanHover(window.matchMedia("(hover: hover)").matches)
    loadCountries()
      .then(setCountries)
      .catch(() => setShapesFailed(true))
  }, [])

  const onReady = useCallback((c: GlobeControls) => {
    controls.current = c
  }, [])
  const onFail = useCallback(() => setMode("flat"), [])
  const onHover = useCallback((target: GlobeTarget | null) => setHover(target), [])

  const needsShapes = layer === "stake"
  const ready = mode !== null && (!needsShapes || countries !== null)

  return (
    <div
      ref={box}
      className={cn("relative overflow-hidden", className)}
      onPointerMove={(event) => {
        if (!canHover || !box.current) return
        const rect = box.current.getBoundingClientRect()
        setPointer({ x: event.clientX - rect.left, y: event.clientY - rect.top })
      }}
      onPointerLeave={() => {
        setHover(null)
        setPointer(null)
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
          onSelect={onSelect}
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
          onSelect={onSelect}
        />
      )}

      {/* The card under the pointer, on screens with a pointer that hovers */}
      {hover && pointer && box.current && (
        <div
          className="pointer-events-none absolute z-20 w-[248px] rounded-card bg-card/95 p-4 shadow-menu backdrop-blur"
          style={{
            left: Math.min(pointer.x + 16, box.current.clientWidth - 264),
            top: Math.min(pointer.y + 16, box.current.clientHeight - 180),
          }}
        >
          {renderHover(hover)}
        </div>
      )}

      <div className="absolute bottom-3 right-3 z-10 flex items-center gap-2">
        {mode === "globe" && (
          <>
            <button type="button" aria-label="Zoom in" onClick={() => controls.current?.zoom(0.8)} className="btn-round size-9 bg-card/90 text-foreground hover:bg-secondary">
              <Plus className="size-4" aria-hidden="true" />
            </button>
            <button type="button" aria-label="Zoom out" onClick={() => controls.current?.zoom(1.25)} className="btn-round size-9 bg-card/90 text-foreground hover:bg-secondary">
              <Minus className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Reset view"
              onClick={() => {
                controls.current?.reset()
                onSelect(null)
              }}
              className="btn-round size-9 bg-card/90 text-foreground hover:bg-secondary"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
            </button>
          </>
        )}
        {mode === "flat" && selected && (
          <button type="button" aria-label="Clear the selection" onClick={() => onSelect(null)} className="btn-round size-9 bg-card/90 text-foreground hover:bg-secondary">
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
