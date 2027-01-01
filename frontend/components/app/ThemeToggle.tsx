"use client"

import { useEffect, useState } from "react"
import { useTheme } from "next-themes"
import { cn } from "@/lib/utils"
import { radioKeys, radioTab } from "./spoken"

const THEMES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Auto" },
]

// Light, Dark (Hermes's oxblood, the default) or Auto, which follows the device. In the site's footer and in Settings.
export function ThemeToggle({ className }: { className?: string }) {
  const { theme: picked, setTheme } = useTheme()
  // The stored theme is only known in the browser, so render no selection until mounted
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  return (
    <div role="radiogroup" onKeyDown={radioKeys} aria-label="Theme" className={cn("segmented pill-36 flex", className)}>
      {THEMES.map((theme, index) => {
        const active = mounted && picked === theme.value
        return (
          <button
            key={theme.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={radioTab(active, index, !mounted)}
            onClick={() => setTheme(theme.value)}
            className={cn(
              "pill text-small font-medium transition-colors",
              active ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {theme.label}
          </button>
        )
      })}
    </div>
  )
}
