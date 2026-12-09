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

// The phone browser's bar in the page's own fill: Night's by default (the viewport in app/layout.tsx), Aurora's plaster
// when Aurora is picked, so the bar never shows a dark band over a light page
const BAR = { dark: '#160b08', light: '#f6ead0' } as const

export function ThemeColor() {
  const { resolvedTheme } = useTheme()
  React.useEffect(() => {
    const color = BAR[resolvedTheme === 'light' ? 'light' : 'dark']
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = color
  }, [resolvedTheme])
  return null
}
