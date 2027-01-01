"use client"

import { memo, useMemo } from "react"
import { geoEqualEarth, geoPath } from "d3-geo"
import type { CountryFeature } from "./geo"
import type { GlobePool, PoolLink } from "@/lib/api/intelligence-api"
import type { GlobeTarget, Layer } from "./globe-view"

// The globe drawn flat, in SVG: for a screen without 3D, someone who prefers less motion, or anyone who picks Flat.
// - stake: an Equal Earth map, each country shaded teal by its share of the stake; a small country with stake gets a dot.
// - markets: the same abstract layout as the globe, drawn as rings: each DEX a ring, each pool a dot sized by liquidity.

const W = 960
const H = 500

const shade = (t: number) => `rgba(${Math.round(26 + 114 * t)},${Math.round(181 + 64 * t)},${Math.round(183 + 57 * t)},${(0.45 + 0.5 * t).toFixed(2)})`

function FlatMapInner({
  layer,
  countries,
  stake,
  pools,
  links,
  dexOrder,
  dexNames,
  selected,
  onHover,
  onSelect,
}: {
  layer: Layer
  countries: CountryFeature[]
  stake: Map<string, number>
  pools: GlobePool[]
  links: PoolLink[]
  dexOrder: string[]
  dexNames: Map<string, string>
  selected: GlobeTarget | null
  onHover: (target: GlobeTarget | null) => void
  onSelect: (target: GlobeTarget | null) => void
}) {
  const projection = useMemo(() => geoEqualEarth().fitExtent([[8, 8], [W - 8, H - 8]], { type: "Sphere" } as any), [])
  const path = useMemo(() => geoPath(projection), [projection])
  const top = Math.max(0.0001, ...stake.values())
  // Each country's outline is worked out once per set of shapes, not on every render
  const shapes = useMemo(
    () => countries.map((country) => ({ country, d: path(country as any) ?? undefined, area: path.area(country as any) })),
    [countries, path]
  )
  const sphere = useMemo(() => path({ type: "Sphere" } as any) ?? undefined, [path])

  if (layer === "stake") {
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 m-auto h-full w-full" role="img" aria-label="Map of Solana's stake by country">
        <path d={sphere} fill="#22140d" stroke="rgba(26,181,183,0.25)" />
        {shapes.map(({ country, d }) => {
          const s = stake.get(country.id) ?? 0
          const isOn = selected?.kind === "country" && selected.code === country.id
          return (
            <path
              key={country.id + country.properties.n}
              d={d}
              fill={isOn ? "rgba(200,255,252,0.95)" : s > 0 ? shade(Math.sqrt(s / top)) : "rgba(112,80,54,0.75)"}
              stroke={isOn ? "#e8fffd" : "rgba(22,11,8,0.9)"}
              strokeWidth={0.5}
              onPointerEnter={() => onHover({ kind: "country", code: country.id })}
              onPointerLeave={() => onHover(null)}
              onClick={() => onSelect({ kind: "country", code: country.id })}
              className="cursor-pointer"
            />
          )
        })}
        {/* Countries too small to see at this scale, with stake: a dot at their label point */}
        {shapes
          .filter(({ country }) => (stake.get(country.id) ?? 0) > 0)
          .map(({ country, area }) => {
            if (area > 40) return null
            const at = projection(country.properties.c)
            if (!at) return null
            const s = stake.get(country.id) ?? 0
            return (
              <circle
                key={`dot-${country.id}`}
                cx={at[0]}
                cy={at[1]}
                r={3 + 6 * Math.sqrt(s / top)}
                fill={shade(Math.sqrt(s / top))}
                stroke="#e8fffd"
                strokeWidth={selected?.kind === "country" && selected.code === country.id ? 1.5 : 0.5}
                onPointerEnter={() => onHover({ kind: "country", code: country.id })}
                onPointerLeave={() => onHover(null)}
                onClick={() => onSelect({ kind: "country", code: country.id })}
                className="cursor-pointer"
              />
            )
          })}
      </svg>
    )
  }

  // Markets, flat: rings around a centre, the deepest DEX innermost
  const cx = W / 2
  const cy = H / 2
  const step = Math.min(H / 2 - 24, 230) / Math.max(dexOrder.length, 1)
  const maxLiquidity = Math.max(1, ...pools.map((p) => p.liquidityUsd))
  const at = new Map<string, { x: number; y: number; pool: GlobePool }>()
  dexOrder.forEach((dexId, index) => {
    const list = pools.filter((p) => p.dexId === dexId).sort((a, b) => b.liquidityUsd - a.liquidityUsd)
    const r = step * (index + 1)
    list.forEach((pool, i) => {
      const angle = (index * 37 * Math.PI) / 180 + (2 * Math.PI * i) / Math.max(list.length, 1)
      at.set(pool.address, { x: cx + r * Math.cos(angle) * 1.6, y: cy + r * Math.sin(angle), pool })
    })
  })
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 m-auto h-full w-full" role="img" aria-label="Abstract map of tracked pools by DEX">
      {dexOrder.map((dexId, index) => (
        <g key={dexId}>
          <ellipse cx={cx} cy={cy} rx={step * (index + 1) * 1.6} ry={step * (index + 1)} fill="none" stroke="rgba(26,181,183,0.2)" />
          <text x={cx + step * (index + 1) * 1.6 + 4} y={cy - 4} fontSize={11} fill="rgba(232,214,200,0.9)" className="font-sans">
            {dexNames.get(dexId) ?? dexId}
          </text>
        </g>
      ))}
      {links.map((link) => {
        const a = at.get(link.from)
        const b = at.get(link.to)
        if (!a || !b) return null
        const on = selected?.kind === "pool" && (selected.address === link.from || selected.address === link.to)
        return <line key={`${link.from}-${link.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={on ? "rgba(200,255,252,0.9)" : "rgba(26,181,183,0.25)"} strokeWidth={on ? 1.2 : 0.7} />
      })}
      {[...at.values()].map(({ x, y, pool }) => {
        const t = Math.sqrt(pool.liquidityUsd / maxLiquidity)
        const isOn = selected?.kind === "pool" && selected.address === pool.address
        return (
          <circle
            key={pool.address}
            cx={x}
            cy={y}
            r={2.5 + 9 * t}
            fill={isOn ? "#e8fffd" : shade(t)}
            stroke={isOn ? "#1ab5b7" : "none"}
            strokeWidth={2}
            onPointerEnter={() => onHover({ kind: "pool", address: pool.address })}
            onPointerLeave={() => onHover(null)}
            onClick={() => onSelect({ kind: "pool", address: pool.address })}
            className="cursor-pointer"
          />
        )
      })}
    </svg>
  )
}

/** Redraws only when its data or selection changes */
export const FlatMap = memo(FlatMapInner)
