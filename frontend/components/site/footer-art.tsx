"use client"

import { useEffect, useRef } from "react"
import Image from "next/image"

import type { FooterArt as Art } from "./footer-engine"
import temple from "@/public/brand/footer-temple.webp"

// The footer's art, a band under the links and the beta note: a halftone dawn, Night at its top, gold dots growing
// toward the bottom edge into a vellum glow, and the temple printed in the same dots, its stairs dissolving into the
// light. At the right of the content on desktop, centred below 1024px. The duotone temple image is laid out by CSS and
// shows on its own over a plain glow until WebGL draws the halftone over it (footer-engine.ts, loaded once the image
// arrives).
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
      const { mountFooterArt } = await engine
      if (cancelled || !image.naturalWidth) return
      art = mountFooterArt(canvas, image, {
        pitch: 6,
        // The dots grow over the whole band, from none at its top
        glow: (height) => height,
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
    <div aria-hidden="true" className="pointer-events-none relative h-[calc(min(86vw,360px)*0.912+40px)] lg:h-[400px]">
      {/* Without WebGL: a plain glow and the duotone temple, its stairs faded into it */}
      <div className="absolute inset-0 bg-linear-to-b from-transparent via-[#f2c585]/70 to-[#f7e6c4]" />
      <Image
        ref={imageRef}
        src={temple}
        alt=""
        sizes="(min-width: 1024px) 390px, 86vw"
        className="absolute bottom-0 left-1/2 h-auto w-[min(86vw,360px)] -translate-x-1/2 [mask-image:linear-gradient(to_bottom,#000_55%,transparent_95%)] lg:left-auto lg:right-[max(32px,calc(50%-600px+32px))] lg:w-[390px] lg:translate-x-0"
      />
      <canvas
        ref={canvasRef}
        data-on="false"
        className="absolute inset-0 block size-full opacity-0 transition-opacity duration-500 data-[on=true]:opacity-100"
      />
    </div>
  )
}
