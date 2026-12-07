"use client"

import { useEffect, useRef } from "react"

// The hero's statues: the seated Hermes in characters (design-system/assets/ascii), faint in the sky on either side of
// the headline and facing in. Where the pointer moves, a light follows it and shows them at full strength, and they
// drift a few pixels against it. A picture only: nothing in it can be focused or clicked.
// Wide screens only (globals.css); a mouse or pen brings the light, and on touch the statues stay faint. Reduced
// motion keeps the light under the pointer but drops the drift and the easing.
export function HeroStatues() {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const stage = ref.current
    const field = stage?.closest<HTMLElement>(".hero-field")
    if (!stage || !field) return
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)")
    const still = window.matchMedia("(prefers-reduced-motion: reduce)")

    let frame = 0
    let width = 1
    let height = 1
    let x = 0
    let y = 0
    let targetX = 0
    let targetY = 0
    let lit = false

    const paint = () => {
      const ease = still.matches ? 1 : 0.16
      x += (targetX - x) * ease
      y += (targetY - y) * ease
      stage.style.setProperty("--lx", `${x.toFixed(1)}px`)
      stage.style.setProperty("--ly", `${y.toFixed(1)}px`)
      stage.style.setProperty("--px", still.matches ? "0" : ((x / width) * 2 - 1).toFixed(3))
      stage.style.setProperty("--py", still.matches ? "0" : ((y / height) * 2 - 1).toFixed(3))
      frame = Math.abs(targetX - x) + Math.abs(targetY - y) > 0.4 ? requestAnimationFrame(paint) : 0
    }
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(paint)
    }

    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !fine.matches) return
      const box = field.getBoundingClientRect()
      width = box.width
      height = box.height
      targetX = event.clientX - box.left
      targetY = event.clientY - box.top
      if (!lit) {
        lit = true
        // The light appears where the pointer comes in, rather than sweeping over from where it last left
        if (!stage.style.getPropertyValue("--lx")) {
          x = targetX
          y = targetY
        }
        stage.dataset.lit = ""
      }
      queue()
    }
    const leave = () => {
      lit = false
      delete stage.dataset.lit
      // The statues settle back to the middle as the light fades
      targetX = width / 2
      targetY = height / 2
      queue()
    }

    field.addEventListener("pointermove", move, { passive: true })
    field.addEventListener("pointerleave", leave)
    return () => {
      cancelAnimationFrame(frame)
      field.removeEventListener("pointermove", move)
      field.removeEventListener("pointerleave", leave)
    }
  }, [])

  return (
    <div ref={ref} aria-hidden="true" className="hero-statues">
      <div className="hero-statues-faint">
        <Statue side="left" />
        <Statue side="right" />
      </div>
      <div className="hero-glow" />
      <div className="hero-statues-lit">
        <Statue side="left" />
        <Statue side="right" />
      </div>
    </div>
  )
}

function Statue({ side }: { side: "left" | "right" }) {
  return (
    <picture className={`hero-statue hero-statue-${side}`}>
      <source type="image/avif" srcSet="/art/hermes-statue-520.avif 520w, /art/hermes-statue-1040.avif 1040w" sizes="(min-width: 1536px) 460px, 30vw" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/art/hermes-statue-520.webp"
        srcSet="/art/hermes-statue-520.webp 520w, /art/hermes-statue-1040.webp 1040w"
        sizes="(min-width: 1536px) 460px, 30vw"
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
      />
    </picture>
  )
}
