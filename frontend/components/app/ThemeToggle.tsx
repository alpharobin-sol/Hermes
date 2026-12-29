"use client"

import { useEffect, useState } from "react"
import { useTheme } from "next-themes"
import { cn } from "@/lib/utils"
import { radioKeys, radioTab } from "./spoken"

const THEMES = [
  { value: "dark", label: "Night" },
  { value: "light", label: "Aurora" },
]

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme()
  // The stored theme is only known in the browser, so render no selection until mounted
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  return (
    <div role="radiogroup" onKeyDown={radioKeys} aria-label="Theme" className={cn("segmented pill-36 flex", className)}>
      {THEMES.map((theme, index) => {
        const active = mounted && resolvedTheme === theme.value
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
