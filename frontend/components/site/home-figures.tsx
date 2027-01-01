"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, routePaused } from "@/lib/top-rated"
import { routePath } from "@/lib/route-copy"
import { protocolName } from "@/lib/protocol-logos"
import { RouteLogo } from "@/components/route-logo"

// Hermes in three live figures, in one ruled box: what sits in the routes it compares, how many there are, and how
// many are top rated today. Each figure comes with the picture it is counted from. The first is the protocols' own
// deposits, never Hermes's, drawn as a band of characters shared out by size: point at a part and the figure becomes
// that protocol's. Every number is read live with the page; none is stored here.

// One character to a protocol, largest first, from the densest in the hero's set to the lightest
const INKS = ["8", "0", "#", "x", "o", "=", "+", "~", ":"]
const NAMED = 8 // protocols with a part of their own; the rest share the last one
const LOGO_FROM = 0.045 // a part narrower than this has no room for its logo

interface Part {
  key: string
  name: string
  logo: string | null
  href: string
  tvl: number
  share: number
}

function usd(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}B`
  if (value >= 1e6) return `$${Math.round(value / 1e6)}M`
  return `$${Math.round(value).toLocaleString("en-US")}`
}

const percent = (share: number) => (share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`)

const deposits = (route: YieldRoute) => (Number.isFinite(route.tvl) ? route.tvl : 0)

function partsOf(routes: YieldRoute[], total: number): Part[] {
  const groups = new Map<string, YieldRoute[]>()
  for (const route of routes) groups.set(route.protocol, [...(groups.get(route.protocol) ?? []), route])
  const ranked = [...groups.entries()]
    .map(([protocol, own]) => ({
      protocol,
      main: [...own].sort((a, b) => deposits(b) - deposits(a))[0],
      tvl: own.reduce((sum, route) => sum + deposits(route), 0),
    }))
    .sort((a, b) => b.tvl - a.tvl)
  const parts: Part[] = ranked.slice(0, NAMED).map(({ protocol, main, tvl }) => ({
    key: protocol,
    name: protocolName(protocol),
    logo: main.id,
    href: routePath(main),
    tvl,
    share: tvl / total,
  }))
  const rest = ranked.slice(NAMED)
  if (rest.length > 0) {
    const tvl = rest.reduce((sum, group) => sum + group.tvl, 0)
    const name = rest.length === 1 ? protocolName(rest[0].protocol) : `${rest.length} more protocols`
    parts.push({ key: "rest", name, logo: null, href: "/routes", tvl, share: tvl / total })
  }
  return parts
}

// A figure whose digits turn over when it changes, and once as it comes into view. They turn through the hero's
// characters and never through other digits, so no wrong figure is ever on the screen, not even for a moment. Each
// keeps its width while it turns, so nothing beside it moves. What a screen reader hears never turns.
const TURNING = "#xo=+*~"

function TurningFigure({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const shown = useRef(value)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const settle = () => {
      Array.from(el.children).forEach((cell, i) => {
        cell.textContent = value[i]
        ;(cell as HTMLElement).style.width = ""
      })
    }
    settle()
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    let frame = 0
    const turn = (ms: number) => {
      const cells = (Array.from(el.children) as HTMLElement[]).filter((_, i) => /\d/.test(value[i]))
      const digits = cells.map((cell) => cell.textContent)
      const widths = cells.map((cell) => cell.getBoundingClientRect().width)
      cells.forEach((cell, i) => (cell.style.width = `${widths[i]}px`))
      const start = performance.now()
      const step = (now: number) => {
        const t = (now - start) / ms
        if (t >= 1) return settle()
        const beat = Math.floor(now / 50)
        cells.forEach((cell, i) => {
          cell.textContent = t * cells.length > i + 0.5 ? digits[i] : TURNING[(beat * 3 + i * 2) % TURNING.length]
        })
        frame = requestAnimationFrame(step)
      }
      frame = requestAnimationFrame(step)
    }
    if (shown.current !== value) {
      shown.current = value
      turn(240)
      return () => cancelAnimationFrame(frame)
    }
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        seen.disconnect()
        turn(700)
      },
      { threshold: 1 },
    )
    seen.observe(el)
    return () => {
      seen.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [value])

  return (
    <span className={cn("figure block", className)}>
      <span className="sr-only">{value}</span>
      <span ref={ref} aria-hidden="true" className="block whitespace-nowrap">
        {[...value].map((character, index) => (
          <span key={index} className="inline-block text-center">
            {character}
          </span>
        ))}
      </span>
    </span>
  )
}

const FIGURE = "text-display font-medium md:text-display-lg"
const CELL = "flex min-h-[240px] min-w-0 flex-col bg-background p-5 sm:p-6 md:min-h-[296px] md:p-8"

export function HomeFigures({ routes }: { routes: YieldRoute[] }) {
  const [at, setAt] = useState<string | null>(null)
  const total = routes.reduce((sum, route) => sum + deposits(route), 0)
  if (total <= 0) return null
  const parts = partsOf(routes, total)
  const open = parts.find((part) => part.key === at) ?? null
  const ranked = [...routes].sort((a, b) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1))
  const isTop = (route: YieldRoute) => isTopRated(route) && !routePaused(route)
  const top = ranked.filter(isTop)

  return (
    <div className="mt-12 grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-border bg-border md:mt-14 lg:grid-cols-[2fr_1fr_1fr]">
      <div className={cn(CELL, "col-span-2 lg:col-span-1")}>
        <TurningFigure value={usd(open ? open.tvl : total)} className={FIGURE} />
        <p className="m-0 mt-2 flex h-6 items-center gap-2 whitespace-nowrap text-body text-muted-foreground">
          {open ? (
            <>
              {open.logo && <RouteLogo routeId={open.logo} name={open.name} className="size-5" />}
              in {open.name}, {percent(open.share)} of it
            </>
          ) : (
            "deposited in the routes we compare"
          )}
        </p>
        <ul className="m-0 mt-auto flex list-none gap-1 p-0 pt-10" onPointerLeave={() => setAt(null)}>
          {parts.map((part, index) => (
            <li key={part.key} style={{ flexGrow: part.share }} className="min-w-2 basis-0 sm:min-w-3">
              <Link
                href={part.href}
                prefetch={false}
                aria-label={`${part.name}: ${usd(part.tvl)}, ${percent(part.share)}`}
                onPointerEnter={(event) => event.pointerType !== "touch" && setAt(part.key)}
                onFocus={() => setAt(part.key)}
                onBlur={() => setAt(null)}
                className="ink-part block"
                data-state={open ? (open.key === part.key ? "on" : "off") : undefined}
              >
                <span aria-hidden="true" className="ink-fill">
                  {INKS[index].repeat(Math.ceil(part.share * 2600) + 40)}
                </span>
                <span aria-hidden="true" className="mt-3 flex h-5 overflow-hidden">
                  {part.logo && part.share >= LOGO_FROM && (
                    <RouteLogo routeId={part.logo} name={part.name} className={cn("size-5 shrink-0", part.share < 0.08 && "max-sm:hidden")} />
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>

      <Link href="/routes" className={cn(CELL, "group relative transition-colors duration-200 hover:bg-card")}>
        <CellArrow />
        <TurningFigure value={String(routes.length)} className={FIGURE} />
        <span className="mt-2 text-body text-muted-foreground">{routes.every((route) => route.safety) ? "routes, each with a Safety Score" : "routes compared, read live"}</span>
        {/* Every route by its Safety Score, best first; the top rated ones are lit */}
        <span aria-hidden="true" className="mt-auto flex h-[108px] items-end gap-0.5 pt-8 sm:gap-1">
          {ranked.map((route) => (
            <span
              key={route.id}
              style={{ height: `${Math.max(6, route.safety?.score ?? 0)}%` }}
              className={cn("score-bar", isTop(route) && "score-bar-top")}
            />
          ))}
        </span>
      </Link>

      <Link href="/app" className={cn(CELL, "group relative transition-colors duration-200 hover:bg-card")}>
        <CellArrow />
        <TurningFigure value={String(top.length)} className={FIGURE} />
        <span className="mt-2 text-body text-muted-foreground">top rated today, 80 or more</span>
        <span aria-hidden="true" className="logo-stack mt-auto flex pt-8">
          {top.slice(0, 5).map((route) => (
            <span key={route.id} className="logo-stack-item">
              <RouteLogo routeId={route.id} name={route.name} className="size-9 ring-3 ring-background sm:size-11 transition-shadow duration-200 group-hover:ring-card" />
              <span className="figure mt-2 block text-center text-small font-medium">{route.safety?.score ?? ""}</span>
            </span>
          ))}
        </span>
      </Link>
    </div>
  )
}

function CellArrow() {
  return (
    <ArrowUpRight
      aria-hidden="true"
      className="absolute right-5 top-5 size-5 text-muted-foreground transition-[color,transform] duration-200 group-hover:text-foreground motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5 md:right-6 md:top-6"
    />
  )
}
