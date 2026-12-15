// How the Solana activity page writes its numbers. A missing value is an em dash with its reason nearby, never a zero.

export const DASH = "—"

export function usd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH
  const abs = Math.abs(value)
  if (abs >= 1e9) return `$${(value / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 })}B`
  if (abs >= 1e6) return `$${(value / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })}M`
  if (abs >= 1e4) return `$${(value / 1e3).toLocaleString("en-US", { maximumFractionDigits: 1 })}K`
  if (abs >= 1) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
  if (abs === 0) return "$0"
  return `$${value.toLocaleString("en-US", { maximumSignificantDigits: 3 })}`
}

export function price(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH
  if (value >= 1000) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
  if (value >= 1) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
  return `$${value.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`
}

export function sol(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH
  if (value >= 1e6) return `${(value / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })}M SOL`
  if (value >= 1e3) return `${(value / 1e3).toLocaleString("en-US", { maximumFractionDigits: 1 })}K SOL`
  return `${value.toLocaleString("en-US", { maximumFractionDigits: 0 })} SOL`
}

/** A share from 0 to 1 as a percentage */
export function share(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH
  const pct = value * 100
  if (pct > 0 && pct < 0.1) return "<0.1%"
  return `${pct.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`
}

/** A change already in percent, signed: +12.3%, −4.0% */
export function change(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH
  const fixed = Number(value.toFixed(digits))
  const sign = fixed > 0 ? "+" : fixed < 0 ? "−" : ""
  return `${sign}${Math.abs(fixed).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`
}

export function count(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH
  return value >= 1e6
    ? `${(value / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })}M`
    : value.toLocaleString("en-US", { maximumFractionDigits: 0 })
}

export const shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`

/** "14 Dec, 22:40 UTC": the display time zone is said every time */
export function when(at: number | null | undefined): string {
  if (!at) return DASH
  const date = new Date(at)
  return `${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}, ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`
}

export function day(at: number): string {
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
}

/** "4 min ago", "2 h ago" */
export function ago(at: number | null | undefined, now = Date.now()): string {
  if (!at) return DASH
  const minutes = Math.max(0, Math.round((now - at) / 60_000))
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}

const regionNames = typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["en"], { type: "region" }) : null

/** A country's name from its ISO code */
export function countryName(code: string): string {
  try {
    return regionNames?.of(code) ?? code
  } catch {
    return code
  }
}

export const WINDOW_LABEL: Record<string, string> = { "24h": "24 hours", "7d": "7 days", "30d": "30 days" }
