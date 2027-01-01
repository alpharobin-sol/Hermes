'use client'

import * as React from 'react'
import {
  ThemeProvider as NextThemesProvider,
  useTheme,
  type ThemeProviderProps,
} from 'next-themes'

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  return (
    <NextThemesProvider attribute="class" {...props}>
      {children}
    </NextThemesProvider>
  )
}

// The phone browser's bar in the page's own fill: oxblood by default (the viewport in app/layout.tsx), parchment when
// light is showing, so the bar never shows a band of the other theme
const BAR = { dark: '#331317', light: '#f7f5f0' } as const

export function ThemeColor() {
  const { resolvedTheme } = useTheme()
  React.useEffect(() => {
    const color = BAR[resolvedTheme === 'light' ? 'light' : 'dark']
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = color
  }, [resolvedTheme])
  // Paper is white and browsers print no grounds, so ivory words would vanish: a page prints in light, then goes back
  React.useEffect(() => {
    const root = document.documentElement
    let was = false
    const before = () => {
      was = root.classList.contains('dark')
      if (was) root.classList.replace('dark', 'light')
    }
    const after = () => {
      if (was) root.classList.replace('light', 'dark')
      was = false
    }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [])
  return null
}
