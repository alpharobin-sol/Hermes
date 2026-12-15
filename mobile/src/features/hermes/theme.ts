import { createContext, createElement, useContext, useMemo, useState, type ReactNode } from 'react'
import { useColorScheme } from 'react-native'
import { createMMKV } from 'react-native-mmkv'

// Hermes's two themes, from design-system/tokens.json (the site's frontend/app/globals.css). Night is the brand's
// default; Aurora is the light one. The app follows the phone's dark mode unless Settings picks one.
const night = {
  background: '#160b08', // umber night
  foreground: '#f7e6c4', // parchment
  card: '#21130e',
  plate: '#1c100b',
  secondary: '#2c1a13',
  muted: '#c7a988', // sand: labels, sources, units
  accent: '#2e2310', // the picked route's fill
  ink: '#3fd0d2', // teal as text: the best APY, links
  ornament: '#f2c585', // gold: eyebrows, Roman numerals, section pills
  teal: '#1ab5b7', // fills only: the main button, the best mark
  tealInk: '#2b140e', // text on teal, in both themes
  gilt: '#6b4a36', // frames and ornament, never text
  frame: '#6b4a36',
  hairline: '#45291e',
  rowLine: '#3a2318',
  placeholder: '#8e755e',
  betaDot: '#e9a84e',
  success: '#a9c08a',
  warning: '#e9a84e',
  destructive: '#f08a6b',
  warningSurface: '#2e2310',
  warningLine: '#5a4416',
  destructiveSurface: '#2e1712',
  destructiveLine: '#6b2e22',
  inkSurface: '#14282a',
  inkLine: '#1d5557',
  scrim: 'rgba(8, 4, 3, 0.62)',
  chart: '#1ab5b7', // a chart's one hue: teal, as the site's --chart-1
}

export type Palette = typeof night

const aurora: Palette = {
  background: '#f6ead0', // plaster from Reni's fresco
  foreground: '#2b140e', // umber
  card: '#fcf5e6', // vellum
  plate: '#f8eeda',
  secondary: '#efddb8',
  muted: '#6b4a36', // sienna
  accent: '#f2e0ba',
  ink: '#086668',
  ornament: '#8e3b1f', // terracotta
  teal: '#1ab5b7',
  tealInk: '#2b140e',
  gilt: '#b99467',
  frame: '#cdb185',
  hairline: '#e3cfa8',
  rowLine: '#eadbbe',
  placeholder: '#9c7b61',
  betaDot: '#c27a1a',
  success: '#456028',
  warning: '#865408',
  destructive: '#a33a22',
  warningSurface: '#f7e3b8',
  warningLine: '#d9b26a',
  destructiveSurface: '#f6dccf',
  destructiveLine: '#e3a898',
  inkSurface: '#ddefe9',
  inkLine: '#8ccfc8',
  scrim: 'rgba(43, 20, 14, 0.42)',
  chart: '#0d9294', // teal, deeper on the light ground
}

export const palettes = { night, aurora } as const
export type ThemeName = keyof typeof palettes
export type ThemeChoice = 'system' | ThemeName

// Two families, as on the site: Cormorant for headlines from 20px up and the Roman capitals, Inter for everything else
export const fonts = {
  serif: 'HermesCormorant-SemiBold',
  regular: 'Inter-Regular',
  medium: 'Inter-Medium',
  semibold: 'HermesInter-SemiBold',
} as const

export const fontFiles = {
  [fonts.serif]: require('../../../assets/fonts/HermesCormorant-SemiBold.ttf'),
  [fonts.regular]: require('../../../assets/fonts/Inter-Regular.ttf'),
  [fonts.medium]: require('../../../assets/fonts/Inter-Medium.ttf'),
  [fonts.semibold]: require('../../../assets/fonts/HermesInter-SemiBold.ttf'),
}

// The site's size steps, each with its line height (design-system: micro 11 to display 44)
export const type = {
  micro: { fontSize: 11, lineHeight: 16 },
  small: { fontSize: 13, lineHeight: 20 },
  body: { fontSize: 15, lineHeight: 24 },
  lead: { fontSize: 17, lineHeight: 26 },
  title: { fontSize: 20, lineHeight: 26 },
  heading: { fontSize: 26, lineHeight: 32 },
  displaySm: { fontSize: 34, lineHeight: 40 },
  display: { fontSize: 44, lineHeight: 48 },
} as const

// Corners on 4px steps, as on the site. An arch is a plaque's top corners turned into the fresco's curve.
export const radius = { tile: 8, row: 12, field: 16, inset: 20, card: 24, panel: 32, arch: 80 } as const

// The plaque's mat: the gap between its outer frame and its inner rule
export const MAT = 4

// Numbers line up and hold their width as they refresh
export const tabular = { fontVariant: ['tabular-nums' as const] }

// Every UI motion runs under 300ms (the owner's rule): colour 150, fades 200, anything that travels 250
export const motion = { hover: 150, fade: 200, travel: 250 } as const

const storage = createMMKV({ id: 'hermes' })
const KEY_THEME = 'theme'

function savedChoice(): ThemeChoice {
  const value = storage.getString(KEY_THEME)
  return value === 'night' || value === 'aurora' ? value : 'system'
}

type Theme = { c: Palette; name: ThemeName; choice: ThemeChoice; setChoice: (choice: ThemeChoice) => void }

const ThemeContext = createContext<Theme>({ c: night, name: 'night', choice: 'system', setChoice: () => {} })

export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme()
  const [choice, setChoiceState] = useState<ThemeChoice>(savedChoice)
  const name: ThemeName = choice === 'system' ? (scheme === 'light' ? 'aurora' : 'night') : choice
  const value = useMemo<Theme>(
    () => ({
      c: palettes[name],
      name,
      choice,
      setChoice: (next) => {
        storage.set(KEY_THEME, next)
        setChoiceState(next)
      },
    }),
    [name, choice],
  )
  return createElement(ThemeContext.Provider, { value }, children)
}

export function useTheme(): Theme {
  return useContext(ThemeContext)
}
