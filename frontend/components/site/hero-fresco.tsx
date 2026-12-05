"use client"

import { useEffect, useRef } from "react"
import Image, { type StaticImageData } from "next/image"
import { useTheme } from "next-themes"

import { coverPoint, mountFresco, type Fresco, type Tones } from "./fresco-engine"

export interface FrescoPin {
  id: string
  href: string // the route's own page
  apy: number // decimal
  label: string // what you hold, or the protocol and token
  score: number
}

// Where each pin rides the banner, as fractions of its width and height: the point on a figure, and the corner of its
// tag in the sky above. Both move with the painting.
const SPOTS = [
  { at: [785 / 1500, 212 / 500], tag: [650 / 1500, 34 / 500], side: "left" }, // Apollo's hand on the reins
  { at: [902 / 1500, 262 / 500], tag: [930 / 1500, 96 / 500], side: "left" }, // the Hour at the reins
  { at: [1352 / 1500, 318 / 500], tag: [1392 / 1500, 152 / 500], side: "right" }, // the lead horse
] as const

const POSITION: [number, number] = [0.37, 0.5]
const MARK: [number, number, number] = [554.5 / 1500, 63 / 500, 60 / 1500] // the Hermes mark over Apollo

// Four inks per theme, darkest first, and the grain's sparks. Night runs from its background (#160b08) to its gold
// (--ornament); Aurora from umber to vellum.
const INKS: Record<"night" | "aurora", { tones: Tones; spark: string }> = {
  night: { tones: ["#160b08", "#5a2c1a", "#c0793f", "#f2c585"], spark: "#f7e6c4" },
  aurora: { tones: ["#2b140e", "#7a3a22", "#c9955a", "#fcf5e6"], spark: "#f2c585" },
}

// The hero's Aurora: the static image paints first and stays when motion is reduced, data is saved or WebGL2 is
// missing. Otherwise a canvas over it prints the fresco as a dither and answers the pointer (fresco-engine.ts).
// The top rated routes ride figures on the painting, live, each opening its page.
export function HeroFresco({ src, alt, pins }: { src: StaticImageData; alt: string; pins: FrescoPin[] }) {
  const stageRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pinRefs = useRef<(HTMLDivElement | null)[]>([])
  const frescoRef = useRef<Fresco | null>(null)
  const { resolvedTheme } = useTheme()
  const inks = INKS[resolvedTheme === "light" ? "aurora" : "night"]
  const inksRef = useRef(inks)
  inksRef.current = inks

  useEffect(() => {
    const stage = stageRef.current
    const image = imageRef.current
    const canvas = canvasRef.current
    if (!stage || !image || !canvas) return
    let fresco: Fresco | null = null
    let cancelled = false

    // Pins go where their figure is, shown only when the tag fits inside the arch, clear of the plaque over the
    // painting's lower edge and of the pins already shown
    const place = () => {
      const box = { w: stage.clientWidth, h: stage.clientHeight }
      const img = { w: image.naturalWidth || 1500, h: image.naturalHeight || 500 }
      const radius = parseFloat(getComputedStyle(stage).borderTopLeftRadius) || 0
      const floor = box.h * 0.76
      const inArch = (x: number, y: number) => {
        if (x < 8 || x > box.w - 8 || y < 4) return false
        if (y >= radius) return true
        const cx = x < radius ? radius : x > box.w - radius ? box.w - radius : x
        return Math.hypot(x - cx, y - radius) <= radius - 6
      }
      const taken: { x: number; y: number; w: number; h: number }[] = []
      pinRefs.current.forEach((el, i) => {
        if (!el) return
        const spot = SPOTS[i]
        const project = (f: readonly [number, number]) =>
          fresco ? fresco.project(f[0], f[1]) : coverPoint(box, img, POSITION, f[0], f[1])
        const at = project(spot.at)
        const corner = project(spot.tag)
        const tag = el.querySelector<HTMLElement>("[data-tag]")!
        const w = tag.offsetWidth
        const h = tag.offsetHeight
        const x = spot.side === "right" ? corner.x - w : corner.x
        const y = corner.y
        const fits =
          at.y < floor &&
          y + h < floor &&
          inArch(x, y) &&
          inArch(x + w, y) &&
          taken.every((t) => x > t.x + t.w + 8 || x + w + 8 < t.x || y > t.y + t.h + 8 || y + h + 8 < t.y)
        if (fits) taken.push({ x, y, w, h })
        el.dataset.fits = String(fits)
        tag.style.transform = `translate(${x}px, ${y}px)`
        el.querySelector<HTMLElement>("[data-dot]")!.style.transform = `translate(${at.x}px, ${at.y}px) rotate(45deg)`
        const line = el.querySelector("line")!
        line.setAttribute("x1", String(Math.min(Math.max(at.x, x + 12), x + w - 12)))
        line.setAttribute("y1", String(y + h))
        line.setAttribute("x2", String(at.x))
        line.setAttribute("y2", String(at.y))
      })
    }
    const show = () => {
      for (const el of pinRefs.current) if (el) el.dataset.shown = "true"
    }

    const resize = new ResizeObserver(() => place())
    resize.observe(stage)

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
    if (reduced || saveData) {
      place()
      show()
      return () => resize.disconnect()
    }

    // After the static image has painted and the page is idle
    const start = async () => {
      if (!image.complete) await new Promise((resolve) => image.addEventListener("load", resolve, { once: true }))
      await image.decode().catch(() => undefined)
      if (cancelled) return
      const rect = stage.getBoundingClientRect()
      const inView = rect.bottom > 0 && rect.top < window.innerHeight
      fresco = mountFresco(canvas, image, stage, {
        position: POSITION,
        mark: MARK,
        tones: inksRef.current.tones,
        spark: inksRef.current.spark,
        print: inView,
        onLost: () => {
          canvas.dataset.on = "false"
          fresco?.destroy()
          fresco = null
          frescoRef.current = null
          place()
        },
      })
      if (!fresco) {
        place()
        show()
        return
      }
      frescoRef.current = fresco
      canvas.dataset.on = "true"
      fresco.onFrame(place)
      fresco.onPrinted(show)
      place()
    }
    const idle = "requestIdleCallback" in window
    const handle = idle ? window.requestIdleCallback(() => void start(), { timeout: 1200 }) : window.setTimeout(() => void start(), 200)

    return () => {
      cancelled = true
      if (idle) window.cancelIdleCallback(handle)
      else window.clearTimeout(handle)
      resize.disconnect()
      fresco?.destroy()
      frescoRef.current = null
    }
    // Mounted once: the inks change through setTones below
  }, [])

  useEffect(() => {
    frescoRef.current?.setTones(inks.tones, inks.spark)
  }, [inks])

  return (
    <div
      ref={stageRef}
      className="relative aspect-[2/1] touch-pan-y touch-pinch-zoom overflow-hidden rounded-t-[96px] rounded-b-[2px] sm:aspect-[3/1] md:rounded-t-[240px]"
    >
      <Image
        ref={imageRef}
        src={src}
        alt={alt}
        sizes="(min-width: 1200px) 1136px, 100vw"
        className="absolute inset-0 block size-full object-cover object-[37%_50%]"
        preload
      />
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-on="false"
        className="absolute inset-0 block size-full opacity-0 data-[on=true]:opacity-100"
      />
      {pins.slice(0, SPOTS.length).map((pin, i) => (
        <div
          key={pin.id}
          ref={(el) => {
            pinRefs.current[i] = el
          }}
          aria-hidden="true"
          data-fits="false"
          data-shown="false"
          className="dark group pointer-events-none absolute inset-0 opacity-0 data-[fits=true]:data-[shown=true]:opacity-100 motion-safe:transition-opacity motion-safe:duration-500"
        >
          <svg className="absolute inset-0 size-full overflow-visible">
            <line className="stroke-background" strokeOpacity="0.85" strokeWidth="1" />
          </svg>
          <span
            data-dot
            className="absolute -left-[3.5px] -top-[3.5px] size-[7px] bg-ornament shadow-[0_0_0_3px_color-mix(in_srgb,var(--background)_60%,transparent)]"
          />
          <a
            data-tag
            href={pin.href}
            tabIndex={-1}
            className="absolute left-0 top-0 whitespace-nowrap rounded-[4px] border border-ornament/35 bg-background/80 px-2 py-1 sm:py-1.5 text-foreground transition-colors group-data-[fits=true]:group-data-[shown=true]:pointer-events-auto hover:border-ornament/70"
          >
            {/* One line on phones, where the arch is small: the APY and what you hold */}
            <span className="block text-small font-semibold sm:text-body">
              {(pin.apy * 100).toFixed(2)}%
              <span className="ml-1 text-micro font-semibold uppercase tracking-caps text-muted-foreground">
                <span className="sm:hidden">{pin.label}</span>
                <span className="hidden sm:inline">APY</span>
              </span>
            </span>
            <span className="hidden text-micro font-semibold uppercase tracking-caps text-muted-foreground sm:block">
              {pin.label} · Safety {pin.score}
            </span>
          </a>
        </div>
      ))}
    </div>
  )
}
