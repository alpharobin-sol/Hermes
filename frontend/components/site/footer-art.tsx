"use client"

import { useEffect, useRef } from "react"
import Image from "next/image"

import type { FooterArt as Art } from "./footer-engine"
import temple from "@/public/brand/footer-temple.webp"

// HERMES in the headline face's Roman capitals, white on clear, for the engine to set in Night ink. Spaced like an
// inscription. Returns the canvas and its width over height.
async function inscribe(family: string) {
  const size = 320
  const font = `600 ${size}px ${family}`
  // The page already uses the face, so this is normally instant. A load that fails (a fallback face with no file can
  // reject the whole call) still leaves the face the page loaded.
  await Promise.race([document.fonts.load(font, "HERMES").catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 3000))])
  const canvas = document.createElement("canvas")
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  ctx.font = font
  const letters = [..."HERMES"]
  const track = size * 0.08
  const widths = letters.map((letter) => ctx.measureText(letter).width)
  const box = ctx.measureText("HERMES")
  const pad = 4
  canvas.width = Math.ceil(widths.reduce((a, b) => a + b, 0) + track * (letters.length - 1)) + pad * 2
  canvas.height = Math.ceil(box.actualBoundingBoxAscent + box.actualBoundingBoxDescent) + pad * 2
  ctx.font = font
  ctx.fillStyle = "#fff"
  let x = pad
  letters.forEach((letter, i) => {
    ctx.fillText(letter, x, pad + box.actualBoundingBoxAscent)
    x += widths[i] + track
  })
  return { image: canvas, aspect: canvas.width / canvas.height }
}

// The footer's art: a halftone dawn behind the footer, Night at the top where the links sit, gold dots growing toward
// the bottom edge, and the temple on the horizon. On wide screens HERMES stands behind the temple, from the links'
// left edge to just under the temple's corner, the way a subject stands in front of the name on a poster. The
// duotone temple image is laid out by CSS and shows on its own over a plain glow until WebGL draws the halftone over
// it (footer-engine.ts, loaded once the image arrives).
export function FooterArt() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const image = imageRef.current
    if (!canvas || !image) return
    let art: Art | null = null
    let cancelled = false
    let frame = 0
    const redraw = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => art?.draw())
    }
    const resize = new ResizeObserver(redraw)

    const start = async () => {
      const engine = import("./footer-engine")
      if (!image.complete) await new Promise((resolve) => image.addEventListener("load", resolve, { once: true }))
      await image.decode().catch(() => undefined)
      const footer = canvas.closest("footer")
      const content = footer?.querySelector<HTMLElement>("[data-footer-content]")
      const family = getComputedStyle(footer?.querySelector(".font-display") ?? document.body).fontFamily
      const [{ mountFooterArt }, word] = await Promise.all([engine, inscribe(family).catch(() => null)])
      if (cancelled || !image.naturalWidth) return
      art = mountFooterArt(canvas, image, {
        pitch: 6,
        templePitch: 3,
        // The dots start to grow under the links and the beta note ([data-footer-content]), so the text sits on Night
        glow: (height) => {
          const box = canvas.getBoundingClientRect()
          const above = content?.getBoundingClientRect()
          return above ? Math.max(160, box.bottom - above.bottom) : height * 0.6
        },
        word: word
          ? {
              image: word.image,
              rect: (box, temple) => {
                if (!content || box.width < 1024) return null
                const left = content.getBoundingClientRect().left + parseFloat(getComputedStyle(content).paddingLeft) - box.left
                const w = temple.left - box.left + temple.width * 0.05 - left
                const h = w / word.aspect
                return w < 360 ? null : { x: left, y: box.height - h * 1.16, w, h }
              },
            }
          : undefined,
        ink: "#160b08",
        gold: "#f2c585",
        vellum: "#f7e6c4",
        onLost: () => {
          canvas.dataset.on = "false"
          art = null
        },
      })
      if (!art) return
      canvas.dataset.on = "true"
      resize.observe(canvas)
      resize.observe(image)
    }
    void start().catch(() => undefined)

    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      resize.disconnect()
      art?.destroy()
    }
  }, [])

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Without WebGL: a plain dawn and the duotone temple */}
      <div className="absolute inset-x-0 bottom-0 h-[70%] bg-linear-to-b from-transparent via-[#5a2c1a]/60 to-[#c0793f]/70" />
      <Image
        ref={imageRef}
        src={temple}
        alt=""
        sizes="(min-width: 1024px) 520px, 92vw"
        className="absolute bottom-[-3%] left-1/2 h-auto w-[min(92vw,440px)] -translate-x-1/2 lg:left-auto lg:right-[max(32px,calc(50%-600px+32px))] lg:w-[500px] lg:translate-x-0"
      />
      <canvas
        ref={canvasRef}
        data-on="false"
        className="absolute inset-0 block size-full opacity-0 transition-opacity duration-500 data-[on=true]:opacity-100"
      />
    </div>
  )
}
