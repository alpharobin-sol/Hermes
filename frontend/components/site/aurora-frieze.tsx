"use client"

import { useEffect, useRef } from "react"

// The fresco across the foot of every page on the site, in characters, and a lens under the pointer that uncovers the
// painting itself (globals.css, .aurora). The lens is a mask that follows two variables, so moving it paints nothing but
// the picture. Touch has no pointer to follow, so a tap or a drag across the picture moves it. The painting loads only
// once someone reaches for it.
export function AuroraFrieze() {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const field = box.current
    if (!field) return
    let frame = 0
    const at = (event: PointerEvent) => {
      const { clientX, clientY } = event
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const area = field.getBoundingClientRect()
        field.style.setProperty("--lens-x", `${clientX - area.left}px`)
        field.style.setProperty("--lens-y", `${clientY - area.top}px`)
        field.dataset.lens = "on"
      })
    }
    const off = () => {
      cancelAnimationFrame(frame)
      delete field.dataset.lens
    }
    field.addEventListener("pointermove", at, { passive: true })
    field.addEventListener("pointerdown", at, { passive: true })
    field.addEventListener("pointerleave", off)
    field.addEventListener("pointercancel", off)
    return () => {
      off()
      field.removeEventListener("pointermove", at)
      field.removeEventListener("pointerdown", at)
      field.removeEventListener("pointerleave", off)
      field.removeEventListener("pointercancel", off)
    }
  }, [])

  return (
    <div ref={box} aria-hidden="true" className="aurora">
      <picture>
        <source media="(min-width: 768px)" type="image/avif" srcSet="/art/aurora-frieze-1440.avif 1440w, /art/aurora-frieze-2880.avif 2880w" sizes="100vw" />
        <source media="(min-width: 768px)" type="image/webp" srcSet="/art/aurora-frieze-1440.webp 1440w, /art/aurora-frieze-2880.webp 2880w" sizes="100vw" />
        <source type="image/avif" srcSet="/art/aurora-frieze-portrait-600.avif 600w, /art/aurora-frieze-portrait-1200.avif 1200w" sizes="100vw" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/art/aurora-frieze-portrait-600.webp"
          srcSet="/art/aurora-frieze-portrait-600.webp 600w, /art/aurora-frieze-portrait-1200.webp 1200w"
          sizes="100vw"
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
        />
      </picture>
      <picture>
        <source media="(min-width: 768px)" type="image/avif" srcSet="/art/aurora-painting-1440.avif" />
        <source media="(min-width: 768px)" type="image/webp" srcSet="/art/aurora-painting-1440.webp" />
        <source type="image/avif" srcSet="/art/aurora-painting-portrait-750.avif" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/art/aurora-painting-portrait-750.webp" alt="" loading="lazy" decoding="async" draggable={false} className="aurora-lens" />
      </picture>
    </div>
  )
}
