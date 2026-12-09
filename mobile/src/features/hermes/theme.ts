// Hermes's Night theme, from frontend/app/globals.css and design-system/tokens.json. Night is Hermes's default, so the
// app keeps it (a phone app that watches markets reads best dark).
export const colors = {
  background: '#160b08', // umber night
  foreground: '#f7e6c4', // parchment
  card: '#21130e',
  plate: '#1c100b',
  accent: '#2e2310', // gold-tinted fill for a badge
  secondary: '#2c1a13',
  muted: '#c7a988', // sand: labels, sources
  hairline: '#45291e',
  gilt: '#6b4a36', // bronze: frames, never text
  teal: '#1ab5b7', // fills only: the main button, the best mark
  tealInk: '#2b140e', // text on teal
  success: '#a9c08a',
  warning: '#e9a84e',
  destructive: '#f08a6b',
  warningSurface: '#2e2310',
  warningLine: '#5a4416',
  destructiveSurface: '#2e1712',
  destructiveLine: '#6b2e22',
} as const

// Two families, as on the site: Cormorant for headlines from 20px up, Inter for everything else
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

// The site's size steps (text-micro 11 to display 44)
export const type = {
  micro: { fontSize: 11, lineHeight: 16 },
  small: { fontSize: 13, lineHeight: 18 },
  body: { fontSize: 15, lineHeight: 22 },
  lead: { fontSize: 17, lineHeight: 24 },
  title: { fontSize: 20, lineHeight: 26 },
  heading: { fontSize: 26, lineHeight: 32 },
  displaySm: { fontSize: 34, lineHeight: 40 },
} as const

// Corners on 4px steps, as on the site
export const radius = { tile: 8, row: 12, field: 16, card: 24, full: 999 } as const

// Numbers line up and hold their width as they refresh
export const tabular = { fontVariant: ['tabular-nums' as const] }
