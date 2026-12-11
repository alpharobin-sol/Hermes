// lib/mainnet.ts

// Hermes mainnet goes live on Monday 14 December 2026 at 14:00 UTC (owner's call, 11 Dec 2026). /mainnet counts down
// to it, /mainnet/hermes-mainnet.ics puts it in a calendar and the share image says it. Change the time here and every
// one of them follows.
export const MAINNET_AT = "2026-12-14T14:00:00Z"
export const MAINNET_MS = Date.parse(MAINNET_AT)

const at = new Date(MAINNET_AT)
// "Monday 14 December" and "14:00 UTC", in UTC
export const MAINNET_DAY = at.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
export const MAINNET_TIME = `${at.toISOString().slice(11, 16)} UTC`
export const MAINNET_YEAR = at.getUTCFullYear()

export const isMainnetLive = (now = Date.now()) => now >= MAINNET_MS

export const MAINNET_PATH = "/mainnet"
export const MAINNET_ICS = "/mainnet/hermes-mainnet.ics"
export const MAINNET_EVENT = "Hermes mainnet goes live"
export const MAINNET_NOTE = "Live Solana yields side by side, each route with a Safety Score. You sign every deposit in your own wallet."

export const X_URL = "https://x.com/Hermes_agg"
export const TELEGRAM_URL = "https://t.me/+I2pSaIdIykgwMDQ0"

// Calendar times: 20261214T140000Z, and half an hour for the event
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
export const MAINNET_START = stamp(MAINNET_MS)
export const MAINNET_END = stamp(MAINNET_MS + 30 * 60_000)

export function googleCalendarUrl(site: string): string {
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: MAINNET_EVENT,
    dates: `${MAINNET_START}/${MAINNET_END}`,
    details: `${MAINNET_NOTE}\n\n${site}${MAINNET_PATH}`,
    location: `${site}/app`,
  })
  return `https://calendar.google.com/calendar/render?${q.toString()}`
}

export function shareUrl(site: string): string {
  const q = new URLSearchParams({
    text: `Hermes mainnet goes live on ${MAINNET_DAY} at ${MAINNET_TIME}.`,
    url: `${site}${MAINNET_PATH}`,
  })
  return `https://x.com/intent/post?${q.toString()}`
}
