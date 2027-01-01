"use client"

import { useState } from "react"
import type React from "react"

// The moving row of logos. A pointer stops it by resting on it; the button, which shows when the keyboard reaches it,
// stops it for anyone else. With reduced motion the row stands still, so there is nothing to stop.
export function LogoRow({ label, children }: { label: string; children: React.ReactNode }) {
  const [stopped, setStopped] = useState(false)
  return (
    <div className="relative mt-7 md:mt-9">
      <div className="logo-row" data-stopped={stopped || undefined}>
        {children}
      </div>
      <button
        type="button"
        onClick={() => setStopped((was) => !was)}
        className="btn-soft pill-36 sr-only text-small focus-visible:not-sr-only focus-visible:absolute focus-visible:right-0 focus-visible:top-1/2 focus-visible:-translate-y-1/2 motion-reduce:hidden"
      >
        {stopped ? `Move ${label}` : `Stop ${label}`}
      </button>
    </div>
  )
}
