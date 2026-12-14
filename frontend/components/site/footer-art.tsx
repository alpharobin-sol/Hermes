"use client"

import { useEffect, useRef } from "react"
import Image from "next/image"

import type { FooterArt as Art } from "./footer-engine"
import temple from "@/public/brand/footer-temple.webp"

// The footer's art, behind the whole footer: a halftone dawn, Night behind the links, then gold dots growing toward
// the bottom edge into a vellum glow, and the temple printed in the same dots, its stairs dissolving into the light.
// Beside the links at the right on desktop, centred under them below 1024px. The duotone temple image is laid out by
// CSS and shows on its own over a plain glow until WebGL draws the halftone over it (footer-engine.ts, loaded once the
// image arrives). Below 1024px the temple stands on the note at the foot (the beta line and $HERMES's address,
// [data-footer-note]), its faded stairs reaching 36px into it, so it follows the note's height as the lines wrap.
// wide: the temple keeps to the app's frame (up to 1920px) in place of the landing page's (1440, 1600 from 1800)
export function FooterArt({ wide = false }: { wide?: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const box = boxRef.current
    const canvas = canvasRef.current
    const image = imageRef.current
    if (!box || !canvas || !image) return
    let art: Art | null = null
    let cancelled = false
    let frame = 0
    const note = canvas.closest("footer")?.querySelector<HTMLElement>("[data-footer-note]")
    const place = () => {
      if (note) box.style.setProperty("--footer-note", `${note.offsetHeight}px`)
    }
    const redraw = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => art?.draw())
    }
    const resize = new ResizeObserver(() => {
      place()
      redraw()
    })
    place()
    if (note) resize.observe(note)

    const start = async () => {
      const engine = import("./footer-engine")
      if (!image.complete) await new Promise((resolve) => image.addEventListener("load", resolve, { once: true }))
      await image.decode().catch(() => undefined)
      const { mountFooterArt } = await engine
      if (cancelled || !image.naturalWidth) return
      const sky = canvas.closest("footer")?.querySelector<HTMLElement>("[data-footer-sky]")
      art = mountFooterArt(canvas, image, {
        pitch: 6,
        // The dots start under the line and the links ([data-footer-sky]), so they stay on Night
        glow: (height) => {
          const box = canvas.getBoundingClientRect()
          const above = sky?.getBoundingClientRect()
          return above ? Math.max(160, box.bottom - above.bottom - 16) : height * 0.6
        },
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
    <div
      ref={boxRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden [--footer-note:164px] sm:[--footer-note:104px]"
    >
      {/* Without WebGL: a plain glow and the duotone temple, its stairs faded into it */}
      <div className="absolute inset-x-0 bottom-0 h-[50%] bg-linear-to-b lg:h-[36%] from-transparent via-[#f2c585]/70 to-[#f7e6c4]" />
      <Image
        ref={imageRef}
        src={temple}
        alt=""
        sizes="(min-width: 1024px) 440px, 86vw"
        className={`absolute bottom-[calc(var(--footer-note)-36px)] left-1/2 h-auto w-[min(86vw,360px)] -translate-x-1/2 [mask-image:linear-gradient(to_bottom,#000_50%,transparent_86%)] lg:bottom-0 lg:left-auto lg:w-[440px] lg:translate-x-0 ${
          wide ? "lg:right-[max(32px,calc(50%-928px))]" : "lg:right-[max(32px,calc(50%-688px))] min-[112.5rem]:right-[calc(50%-768px)]"
        }`}
      />
      <canvas
        ref={canvasRef}
        data-on="false"
        className="absolute inset-0 block size-full opacity-0 transition-opacity duration-200 data-[on=true]:opacity-100"
      />
    </div>
  )
}
