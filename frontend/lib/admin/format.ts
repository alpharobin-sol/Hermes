// Number and time formats for the admin: compact money for headlines, full numbers in tables

export function usd(value: number | null | undefined, compact = false): string {
  if (value == null || !Number.isFinite(value)) return "–"
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: compact && Math.abs(value) >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: compact && Math.abs(value) >= 10_000 ? 1 : Math.abs(value) < 100 ? 2 : 0,
  }).format(value)
}

// Dollars to the cent, for a headline figure whose cents are drawn muted
export function usdCents(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "–"
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)
}

export function num(value: number | null | undefined, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return "–"
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value)
}

export function compact(value: number): string {
  return new Intl.NumberFormat("en-US", { notation: Math.abs(value) >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value)
}

export function pct(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return "–"
  return `${(value * 100).toFixed(digits)}%`
}

// A wallet as "7xKp…9QaZ". An admin's email stays whole: it is who made the change.
export function shortAddress(address: string | null | undefined): string {
  if (!address) return "–"
  if (address.includes("@")) return address
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address
}

export function ago(at: string | number | null | undefined): string {
  if (at == null) return "never"
  const ms = Date.now() - (typeof at === "number" ? at : Date.parse(at))
  if (!Number.isFinite(ms)) return "–"
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.round(h / 24)} days ago`
}

export function duration(ms: number | null | undefined): string {
  if (ms == null) return "–"
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  return `${Math.round(m / 60)} h`
}

export function dateTime(at: string | number | null | undefined): string {
  if (at == null) return "–"
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return "–"
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC"
}

// The exact moment, to the second: "18 Dec 2026, 03:41:12 UTC"
export function exactTime(at: string | number | null | undefined): string {
  if (at == null) return "–"
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return "–"
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "UTC" })
  return `${date}, ${time} UTC`
}

export function shortDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`)
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
}

// The last n days, oldest first, as YYYY-MM-DD in UTC
export function lastDays(n: number): string[] {
  const out: string[] = []
  const today = new Date()
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i))
    out.push(d.toISOString().slice(0, 10))
  }
  return out
}

export const solscanTx = (signature: string) => `https://solscan.io/tx/${signature}`
export const solscanAccount = (address: string) => `https://solscan.io/account/${address}`
