"use client"

import { useEffect, useRef } from "react"

// The hero's picture, in characters: the seated Hermes, always there and kept low, an engraving rather than a picture.
// On a wide screen he sits on either side of the headline; on a narrow one he sits above it and sinks away behind it.
// Where the pointer goes a soft lens lights him, the way Gloam's hero shows its banknotes; over the hills the same lens
// lights the land and its characters turn over as it passes. On a touch screen it passes once over the hills as they
// come up, so people without a pointer see it too.
// The statue at rest is one or two still canvases, drawn again only when the size or the theme changes. Two more, the
// size of the lens, travel with it: one behind the product panel, one in front of the land. They draw only while
// something moves. A picture only: nothing in it can be focused or clicked.
// Reduced motion keeps the lens under the pointer and drops the sweep, the easing and the turning characters.

const RADIUS = 250
// A character's place in the atlas, which the land is set from
const CELL_W = 5.7
const CELL_H = 9.5
// And on the statue: the same characters set small, about one to each pixel of his map, so he has a face
const FIG_W = 3.24
const FIG_H = 5.4
const SWEEP_MS = 3400
// How strong the figure gets in each theme, out of 1: by day it is pale on pale, so it needs more
const FIGURE = { night: 0.62, day: 0.9 }
// And how much of it is there without the lens
const REST = { night: 0.46, day: 0.74 }

// Onest SemiBold, by how much of a cell each one fills: the same characters as the pictures (design-system/assets/ascii)
const RAMP = ".-:*~+=xo0#8"
// Each theme's own drawing, every list dark to bright. figure: the characters on the marble. body: the marble under them,
// so the figure is solid and isn't loose type. land: the characters over the hills. By night light is drawn with bright,
// dense characters; by day it is an engraving, so the shade carries the ink and the light is left bare.
const LOOK = {
  night: {
    figure: ["#8a5f38", "#c2955f", "#eed3a0", "#fff5dc"],
    body: ["#2b170d", "#4a2a16", "#6f4524", "#936338"],
    land: ["#8a5426", "#d4913f", "#f7cd80", "#fff3d2"],
  },
  day: {
    figure: ["#4a2a1c", "#7d573f", "#a98a6d", "#c9b296"],
    body: ["#dcc8ac", "#ebdcc4", "#f7eedd", "#ffffff"],
    land: ["#6b4a36", "#8a6446", "#9c6a22", "#b3761a"],
  },
}

// The land's own grid, as render-hero.sh draws it: cells as a share of the picture's width
const LAND_WIDE = { cell: 14.4 / 3120, row: 24 / 3120, offset: 4.8 / 3120 }
const LAND_TALL = { cell: 18 / 1200, row: 30 / 1200, offset: 6 / 1200 }

// A steady random number for a cell, 0 to 1, so the picture never reshuffles between frames
function hash(x: number, y: number, z = 0): number {
  let h = (x * 374761393 + y * 668265263 + z * 974634777) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

interface Statue {
  left: number
  top: number
  width: number
  height: number
  flip: boolean
}

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export function HeroReveal() {
  const skyRef = useRef<HTMLCanvasElement>(null)
  const landRef = useRef<HTMLCanvasElement>(null)
  const leftRef = useRef<HTMLCanvasElement>(null)
  const rightRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const sky = skyRef.current
    const land = landRef.current
    const field = sky?.closest<HTMLElement>(".hero-field")
    const skyCtx = sky?.getContext("2d")
    const landCtx = land?.getContext("2d")
    if (!sky || !land || !field || !skyCtx || !landCtx) return
    if (window.matchMedia("(forced-colors: active)").matches) return
    // One drawing of the hills for each theme; only the theme's own is shown
    const lands = Array.from(field.querySelectorAll<HTMLImageElement>("[data-hero-land]"))
    const shown = () => lands.find((img) => img.getClientRects().length > 0) ?? null
    let landImage = shown()
    const isDay = () => !document.documentElement.classList.contains("dark")
    let day = isDay()
    const words = Array.from(field.querySelectorAll<HTMLElement>("[data-hero-words]"))
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)")
    const still = window.matchMedia("(prefers-reduced-motion: reduce)")
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const size = RADIUS * 2

    for (const canvas of [sky, land]) {
      canvas.width = size * dpr
      canvas.height = size * dpr
      canvas.style.width = `${size}px`
      canvas.style.height = `${size}px`
    }

    const figures = [leftRef.current, rightRef.current].filter((c) => c !== null)
    let alive = true
    let frame = 0
    let width = 0
    let statues: Statue[] = []
    let quiet: Box[] = []
    let landBox: Box | null = null
    let clientX = 0
    let clientY = 0
    let x = 0
    let y = 0
    let targetX = 0
    let targetY = 0
    let strength = 0
    let energy = 0
    let inside = false
    let placed = false
    let sweep: { start: number; path: (t: number) => [number, number] } | null = null

    // Where the statues, the words and the land sit in the field
    const measure = () => {
      const box = field.getBoundingClientRect()
      width = box.width
      const rel = (el: Element | null): Box | null => {
        if (!el) return null
        const r = el.getBoundingClientRect()
        return { left: r.left - box.left, top: r.top - box.top, right: r.right - box.left, bottom: r.bottom - box.top }
      }
      quiet = words.map(rel).filter((b) => b !== null)
      landBox = rel(landImage)
      const tall = (w: number) => (w * 142) / 128
      if (width >= 1000) {
        // Narrow enough to stand clear of the headline
        const w = Math.max(270, Math.min(430, width * 0.265))
        const edge = Math.max(-26, width / 2 - 760)
        statues = [
          { left: edge, top: 76, width: w, height: tall(w), flip: true },
          { left: width - edge - w, top: 76, width: w, height: tall(w), flip: false },
        ]
      } else {
        // Above the headline, which starts where his lap is
        const w = Math.min(400, width * 0.86)
        const top = Math.max(40, (quiet[0]?.top ?? 300) - tall(w) * 0.66)
        statues = [{ left: (width - w) / 2, top, width: w, height: tall(w), flip: false }]
      }
    }

    // The characters, drawn once in each tint and copied from there
    const atlas = document.createElement("canvas")
    const cellW = Math.ceil(CELL_W * 2 * dpr)
    const cellH = Math.ceil(CELL_H * 1.7 * dpr)
    const paintAtlas = () => {
      atlas.width = cellW * RAMP.length
      const look = LOOK[day ? "day" : "night"]
      const tints = [...look.figure, ...look.land]
      atlas.height = cellH * tints.length
      const ctx = atlas.getContext("2d")
      if (!ctx) return
      ctx.font = `600 ${CELL_H * 1.02 * dpr}px ${getComputedStyle(field).fontFamily}`
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      tints.forEach((tint, row) => {
        ctx.fillStyle = tint
        for (let i = 0; i < RAMP.length; i++) ctx.fillText(RAMP[i], (i + 0.5) * cellW, (row + 0.5) * cellH)
      })
    }

    // The statue's light, 128 by 142: grey is light, alpha is the figure
    let marble: ImageData | null = null
    const map = new Image()
    map.decoding = "async"
    map.onload = () => {
      const c = document.createElement("canvas")
      c.width = map.naturalWidth
      c.height = map.naturalHeight
      const ctx = c.getContext("2d", { willReadFrequently: true })
      if (!ctx || !alive) return
      ctx.drawImage(map, 0, 0)
      marble = ctx.getImageData(0, 0, c.width, c.height)
      drawRest()
      wake()
    }

    // The land's colour, one pixel to a cell, to paint a cell's ground before its character turns
    let ground: { data: Uint8ClampedArray; cols: number; rows: number } | null = null
    const landGrid = () => (landBox && landBox.bottom - landBox.top > (landBox.right - landBox.left) * 1.1 ? LAND_TALL : LAND_WIDE)
    const readGround = () => {
      ground = null
      if (!landImage?.complete || !landImage.naturalWidth) return
      const grid = landGrid()
      const cols = Math.floor(1 / grid.cell)
      const rows = Math.ceil(landImage.naturalHeight / landImage.naturalWidth / grid.row)
      const c = document.createElement("canvas")
      c.width = cols
      c.height = rows
      const ctx = c.getContext("2d", { willReadFrequently: true })
      if (!ctx) return
      ctx.imageSmoothingQuality = "high"
      ctx.drawImage(landImage, 0, 0, cols, rows)
      ground = { data: ctx.getImageData(0, 0, cols, rows).data, cols, rows }
    }

    const falloff = (d: number) => {
      const t = Math.min(1, (1 - d / RADIUS) * 1.4)
      return t <= 0 ? 0 : t * t * (3 - 2 * t)
    }

    // The light on the figure at a point, 0 where there is none, and how much of him is left there: he sinks into the
    // field towards his feet
    let sunk = 0
    const marbleAt = (px: number, py: number): number => {
      if (!marble) return 0
      let best = 0
      for (const s of statues) {
        const u = (px - s.left) / s.width
        const v = (py - s.top) / s.height
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue
        const mx = Math.floor((s.flip ? 1 - u : u) * (marble.width - 1))
        const i = (Math.floor(v * marble.height) * marble.width + mx) * 4
        if (marble.data[i + 3] < 120) continue
        const foot = v < 0.56 ? 0 : Math.min(1, (v - 0.56) / 0.38)
        sunk = foot * foot * (3 - 2 * foot)
        best = 0.12 + 0.88 * (marble.data[i] / 255)
      }
      return best
    }

    // How loud a character may be: quieter behind the headline and the buttons, so the words always win
    const hush = (px: number, py: number): number => {
      let room = 1
      for (const q of quiet) {
        const dx = Math.max(q.left - px, 0, px - q.right)
        const dy = Math.max(q.top - py, 0, py - q.bottom)
        room = Math.min(room, Math.hypot(dx, dy) / 110)
      }
      return 0.06 + 0.94 * room
    }

    // One cell of the figure: the marble under it, then its character. loud: how much of it shows, 0 to 1
    const drawCell = (ctx: CanvasRenderingContext2D, px: number, py: number, light: number, index: number, loud: number) => {
      const tint = Math.min(3, Math.floor(light * 4))
      const w = (cellW * FIG_H) / CELL_H
      const h = (cellH * FIG_H) / CELL_H
      const shown = loud * (1 - sunk)
      ctx.globalAlpha = 0.85 * shown * Math.min(1, light * 4)
      ctx.fillStyle = LOOK[day ? "day" : "night"].body[tint]
      ctx.fillRect((px - FIG_W / 2) * dpr, (py - FIG_H / 2) * dpr, FIG_W * dpr, FIG_H * dpr)
      ctx.globalAlpha = Math.min(1, (0.6 + 0.4 * light) * shown)
      ctx.drawImage(atlas, index * cellW, tint * cellH, cellW, cellH, px * dpr - w / 2, py * dpr - h / 2, w, h)
    }
    const glyphFor = (light: number, col: number, row: number) =>
      Math.min(RAMP.length - 1, Math.floor(((day ? 1 - 0.8 * light : light) + (hash(col, row) - 0.5) * 0.14) * RAMP.length))

    // The statue at rest, on the lens's own grid, so the light falls on the same characters
    const drawRest = () => {
      if (!marble) return
      const rest = REST[day ? "day" : "night"]
      figures.forEach((canvas, n) => {
        const s = statues[n]
        canvas.hidden = !s
        if (!s) return
        const col0 = Math.floor(s.left / FIG_W)
        const row0 = Math.floor(s.top / FIG_H)
        const left = Math.round(col0 * FIG_W)
        const top = Math.round(row0 * FIG_H)
        const w = Math.ceil(s.width + FIG_W * 2)
        const h = Math.ceil(s.height + FIG_H * 2)
        canvas.width = w * dpr
        canvas.height = h * dpr
        canvas.style.width = `${w}px`
        canvas.style.height = `${h}px`
        canvas.style.left = `${left}px`
        canvas.style.top = `${top}px`
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        for (let row = row0; row <= row0 + h / FIG_H; row++) {
          const cy = (row + 0.5) * FIG_H
          for (let col = col0; col <= col0 + w / FIG_W; col++) {
            const cx = (col + 0.5) * FIG_W
            const light = marbleAt(cx, cy)
            const index = light > 0 ? glyphFor(light, col, row) : -1
            if (index >= 0) drawCell(ctx, cx - left, cy - top, light, index, rest * hush(cx, cy))
          }
        }
        canvas.dataset.drawn = ""
      })
    }

    const drawSky = (left: number, top: number, tick: number) => {
      skyCtx.setTransform(1, 0, 0, 1, 0, 0)
      skyCtx.clearRect(0, 0, sky.width, sky.height)
      const firstCol = Math.floor(left / FIG_W)
      const firstRow = Math.floor(top / FIG_H)
      for (let row = firstRow; row <= firstRow + size / FIG_H + 1; row++) {
        const cy = (row + 0.5) * FIG_H
        for (let col = firstCol; col <= firstCol + size / FIG_W + 1; col++) {
          const cx = (col + 0.5) * FIG_W
          const near = falloff(Math.hypot(cx - x, cy - y))
          if (near < 0.02) continue
          const light = marbleAt(cx, cy)
          if (light <= 0) continue
          let index = glyphFor(light, col, row)
          if (index < 0) continue
          // Turning over: more at the lens's edge, where a character has only just been found
          if (energy > 0.02 && hash(col, row, tick) < energy * (0.1 + 0.5 * (1 - near))) index = Math.floor(hash(col, row, tick + 7) * RAMP.length)
          drawCell(skyCtx, cx - left, cy - top, light, index, near * strength * hush(cx, cy) * FIGURE[day ? "day" : "night"])
        }
      }
      skyCtx.globalAlpha = 1
    }

    // The land keeps its colours; inside the lens its characters are set again, brighter, on the same grid as the picture
    const drawLand = (left: number, top: number, tick: number) => {
      landCtx.setTransform(1, 0, 0, 1, 0, 0)
      landCtx.clearRect(0, 0, land.width, land.height)
      if (!landBox || !ground) return
      const w = landBox.right - landBox.left
      const h = landBox.bottom - landBox.top
      // The picture is clear above its skyline, halfway down
      if (top + size < landBox.top + h * 0.42) return
      landCtx.setTransform(dpr, 0, 0, dpr, (landBox.left - left) * dpr, (landBox.top - top) * dpr)
      const grid = landGrid()
      const cw = grid.cell * w
      const ch = grid.row * w
      const ox = grid.offset * w
      const col0 = Math.max(0, Math.floor((left - landBox.left - ox) / cw))
      const row0 = Math.max(0, Math.floor((top - landBox.top) / ch))
      const col1 = Math.min(ground.cols - 1, Math.ceil((left + size - landBox.left - ox) / cw))
      const row1 = Math.min(ground.rows - 1, Math.ceil((top + size - landBox.top) / ch))
      const dw = ((cellW / dpr) * ch) / CELL_H
      const dh = ((cellH / dpr) * ch) / CELL_H
      for (let row = row0; row <= row1; row++) {
        const gy = row * ch
        for (let col = col0; col <= col1; col++) {
          const gx = ox + col * cw
          const near = falloff(Math.hypot(landBox.left + gx + cw / 2 - x, landBox.top + gy + ch / 2 - y)) * strength
          if (near < 0.02) continue
          const i = (row * ground.cols + col) * 4
          if (ground.data[i + 3] < 250) continue
          const r = ground.data[i]
          const g = ground.data[i + 1]
          const b = ground.data[i + 2]
          const light = day ? Math.max(0, Math.min(1, (r + g + b - 560) / 170)) : Math.min(1, (r + g + b) / 470)
          // The picture's own character goes under its ground colour before the new one is set
          landCtx.globalAlpha = Math.min(1, near * 1.6)
          landCtx.fillStyle = day ? `rgb(${r} ${g} ${b})` : `rgb(${(r * 0.9) | 0} ${(g * 0.9) | 0} ${(b * 0.9) | 0})`
          landCtx.fillRect(gx, gy, cw + 0.3, ch + 0.3)
          const turning = energy > 0.02 && hash(col, row, tick) < energy * (0.1 + 0.5 * (1 - near))
          const pick = turning ? hash(col, row, tick + 7) : 0.27 + 0.74 * (day ? 1 - 0.6 * light : light) + (hash(col, row) - 0.5) * 0.24
          const index = Math.max(0, Math.min(RAMP.length - 1, Math.floor(pick * RAMP.length)))
          const tint = 4 + (day ? Math.min(3, Math.floor(light * 4)) : Math.min(3, 1 + Math.floor(light * 3.8)))
          landCtx.globalAlpha = Math.min(1, near * (0.72 + 0.5 * light))
          landCtx.drawImage(atlas, index * cellW, tint * cellH, cellW, cellH, gx + cw / 2 - dw / 2, gy + ch / 2 - dh / 2, dw, dh)
        }
      }
      landCtx.globalAlpha = 1
    }

    const step = (now: number) => {
      frame = 0
      let showing = inside
      if (sweep && inside) sweep = null
      if (sweep) {
        const t = (now - sweep.start) / SWEEP_MS
        if (t >= 1) sweep = null
        else {
          const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
          ;[targetX, targetY] = sweep.path(eased)
          if (!placed) {
            x = targetX
            y = targetY
            placed = true
          }
          showing = t < 0.82
        }
      }
      const ease = still.matches ? 1 : 0.14
      const dx = (targetX - x) * ease
      const dy = (targetY - y) * ease
      x += dx
      y += dy
      const wanted = showing ? 1 : 0
      strength += (wanted - strength) * (still.matches ? 1 : 0.1)
      const speed = still.matches ? 0 : Math.min(1, Math.hypot(dx, dy) / 9)
      energy = speed > energy ? speed : energy * 0.95

      const left = Math.round(x - RADIUS)
      const top = Math.round(y - RADIUS)
      const place = `translate3d(${left}px, ${top}px, 0)`
      sky.style.transform = place
      land.style.transform = place
      const tick = Math.floor(now / 70)
      if (strength > 0.01) {
        drawSky(left, top, tick)
        drawLand(left, top, tick)
      } else {
        skyCtx.clearRect(0, 0, sky.width, sky.height)
        landCtx.clearRect(0, 0, land.width, land.height)
        if (!showing) placed = false
      }
      const moving = Math.abs(targetX - x) + Math.abs(targetY - y) > 0.3
      if (sweep || moving || Math.abs(wanted - strength) > 0.01 || energy > 0.02) wake()
    }
    const wake = () => {
      if (!frame && alive) frame = requestAnimationFrame(step)
    }

    const aim = () => {
      const box = field.getBoundingClientRect()
      targetX = clientX - box.left
      targetY = clientY - box.top
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !fine.matches) return
      clientX = event.clientX
      clientY = event.clientY
      aim()
      if (!inside) {
        inside = true
        // The lens opens where the pointer comes in, rather than sliding over from where it last closed
        if (!placed) {
          x = targetX
          y = targetY
          placed = true
        }
      }
      wake()
    }
    const leave = () => {
      inside = false
      wake()
    }
    // The page moves under a still pointer
    const scroll = () => {
      if (!inside) return
      aim()
      wake()
    }

    const begin = (path: (t: number) => [number, number]) => {
      if (inside || still.matches || !alive) return
      measure()
      placed = false
      sweep = { start: performance.now(), path }
      wake()
    }

    measure()
    paintAtlas()
    map.src = "/art/hermes-statue-map.webp"
    document.fonts.ready.then(() => {
      if (!alive) return
      paintAtlas()
      measure()
      drawRest()
    })
    const onLand = () => {
      measure()
      readGround()
    }
    if (landImage?.complete) onLand()
    for (const img of lands) img.addEventListener("load", onLand)
    // The theme switch is in the footer, so the hero can change under a page that is already open
    const themes = new MutationObserver(() => {
      if (isDay() === day) return
      day = isDay()
      landImage = shown()
      paintAtlas()
      onLand()
      drawRest()
      wake()
    })
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })

    const resize = new ResizeObserver(() => {
      measure()
      readGround()
      drawRest()
      wake()
    })
    resize.observe(field)
    // On a touch screen the hills are below the first screen, so they get their own sweep as they come up
    let hills: IntersectionObserver | null = null
    if (landImage && !fine.matches) {
      hills = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return
          hills?.disconnect()
          begin((t) => {
            const b = landBox
            return b ? [width * (0.05 + 0.9 * t), b.top + (b.bottom - b.top) * 0.62] : [width * t, 0]
          })
        },
        { threshold: 0.6 },
      )
      hills.observe(landImage)
    }

    field.addEventListener("pointermove", move, { passive: true })
    field.addEventListener("pointerleave", leave)
    window.addEventListener("scroll", scroll, { passive: true })
    return () => {
      alive = false
      cancelAnimationFrame(frame)
      resize.disconnect()
      hills?.disconnect()
      themes.disconnect()
      for (const img of lands) img.removeEventListener("load", onLand)
      field.removeEventListener("pointermove", move)
      field.removeEventListener("pointerleave", leave)
      window.removeEventListener("scroll", scroll)
    }
  }, [])

  return (
    <>
      <canvas ref={leftRef} hidden aria-hidden="true" className="hero-figure" />
      <canvas ref={rightRef} hidden aria-hidden="true" className="hero-figure" />
      <canvas ref={skyRef} aria-hidden="true" className="hero-lens z-0" />
      <canvas ref={landRef} aria-hidden="true" className="hero-lens z-20" />
    </>
  )
}
