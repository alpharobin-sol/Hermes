"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"

// Holds back a heavy section until it is about to come into view: a chart, the 3D globe, a table with its own request.
// A section that is never shown never runs, such as the picked route's column on a phone, where it is hidden. The empty
// box keeps about the section's height, so the page doesn't grow under the reader.
export function WhenNear({ height, children }: { height: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const node = box.current
    if (!node || near) return
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: "400px 0px" })
    observer.observe(node)
    return () => observer.disconnect()
  }, [near])
  return near ? children : <div ref={box} aria-hidden="true" style={{ minHeight: height }} />
}
