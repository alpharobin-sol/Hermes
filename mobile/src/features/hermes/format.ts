import type { PegState } from './api'
import type { Palette } from './theme'

// The gap as the site writes it: "−0.24%", a true minus sign, two decimals
export function gapText(gap: number | null): string {
  if (gap === null || !Number.isFinite(gap)) return '—'
  const pct = gap * 100
  const rounded = Math.abs(pct) < 0.005 ? 0 : pct
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : ''
  return `${sign}${Math.abs(rounded).toFixed(2)}%`
}

export function solText(value: number | null, digits = 4): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${value.toFixed(digits)} SOL`
}

export function amountText(value: number | string | null, digits = 4): string {
  if (value === null) return '—'
  const n = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(n)) return '—'
  return n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: Math.min(2, digits) })
}

export function usdText(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `$${value.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`
}

export function pctText(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${(value * 100).toFixed(digits)}%`
}

export function agoText(iso: string | null, now = Date.now()): string {
  if (!iso) return 'never'
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}

export function shortAddress(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address
}

// A staking token's market state as a word, in its colours for the theme
export function stateWords(
  c: Palette,
): Record<PegState, { label: string; color: string; surface: string; line: string }> {
  return {
    'at-value': { label: 'At value', color: c.success, surface: c.secondary, line: c.hairline },
    watch: { label: 'Watch', color: c.warning, surface: c.warningSurface, line: c.warningLine },
    below: { label: 'Below value', color: c.destructive, surface: c.destructiveSurface, line: c.destructiveLine },
    above: { label: 'Above value', color: c.foreground, surface: c.secondary, line: c.hairline },
    stale: { label: 'Price stale', color: c.muted, surface: c.secondary, line: c.hairline },
    unknown: { label: 'No price', color: c.muted, surface: c.secondary, line: c.hairline },
  }
}

// One line on what the state means, in plain words
export function stateLine(state: PegState, staleAfterHours = 6): string {
  switch (state) {
    case 'at-value':
      return 'Sells within 0.5% of what it holds in its pool.'
    case 'watch':
      return 'Sells 0.5% to 1% under what it holds in its pool.'
    case 'below':
      return 'Sells 1% or more under what it holds in its pool.'
    case 'above':
      return 'Sells over what it holds in its pool.'
    case 'stale':
      return `CoinGecko's price is over ${staleAfterHours} hours old, so Hermes doesn't judge the gap.`
    default:
      return 'No market price right now.'
  }
}
