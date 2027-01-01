import { getFullUrl } from "./yield-api"
import { claimAfterLanding } from "../history-pass"

// How a signed transaction went out: Jito alone, Jito then the RPC too after 20 seconds, the RPC, or the wallet's own
// send. Kept by signature for the report, so Hermes can measure how its swaps land (Engine IV).
export type SentVia = "jito" | "jito-rpc" | "rpc" | "wallet"
const sentVia = new Map<string, SentVia>()

export function noteSent(signature: string, via: SentVia): void {
  sentVia.set(signature, via)
  if (sentVia.size > 50) sentVia.delete(sentVia.keys().next().value as string)
}

// How a signature went out, if this browser sent it or saw the wallet answer
export function viaOf(signature: string | null | undefined): SentVia | null {
  return (signature && sentVia.get(signature)) || null
}

// How long a signed transaction took from going out to this browser seeing it land, by signature. Reported with the
// signature, so Hermes sets its swaps' fees from how they land (Engine IV). Nothing about the wallet.
const landedIn = new Map<string, number>()

export function noteLanded(signature: string, ms: number): void {
  if (!Number.isFinite(ms) || ms < 0) return
  landedIn.set(signature, Math.round(ms))
  if (landedIn.size > 50) landedIn.delete(landedIn.keys().next().value as string)
}

function post(body: unknown): void {
  void fetch(getFullUrl("/api/usage/report"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => undefined)
}

// Tells Hermes that a transaction it built was signed: the build's id, the signature, how it was sent and, once it
// landed, how long that took, nothing about the wallet. The API checks the chain and adds it to counts per day and
// route for the admin, and measures what its swap filled at and how it landed. It never holds up or fails a send.
export function reportUsage(id: string | null | undefined, signature: string | null | undefined): void {
  if (!id || !signature) return
  // Once it lands as built, it opens Portfolio's History for the wallet here with no extra signature
  claimAfterLanding(id, signature)
  const landedMs = landedIn.get(signature)
  post({
    id,
    signature,
    ...(sentVia.has(signature) ? { via: sentVia.get(signature) } : {}),
    ...(landedMs !== undefined && landedMs <= 600_000 ? { landedMs } : {}),
  })
}

// The network's test run refused a build before it was sent: for slippage, Hermes counts it against the swap's pair
// and size, so it stops tightening slippage where swaps get refused (Engine IV)
export function reportRefusal(id: string | null | undefined, refused: "slippage" | "other"): void {
  if (!id) return
  post({ id, refused })
}

// ---------------------------------------------------------------------------------------------------------------
// How each send went (Engine IV, 11 Dec 2026): every step reported with the reason the wallet, the network or Jito
// gave, so Hermes can trace a failure and learn how to send (backend/src/services/send-outcomes.ts). The wallet app's
// name and the kind of screen go with it. Never the wallet's address or the signature.

export type SendKind = "deposit" | "pay" | "split" | "withdraw" | "move"
// Where a report belongs: the flow, the route and the wallet app (its adapter's name)
export interface SendReport {
  kind: SendKind
  routeId: string
  wallet?: string | null
}
export type SendStep = "jito" | "wallet-send" | "end"
export type Device = "phone" | "phone-desktop" | "tablet" | "tablet-desktop" | "computer" | "unknown"

/**
 * The kind of screen: a touch screen with no fine pointer is a phone (its short side under 600px) or a tablet, and in
 * desktop mode when the page is laid out wider than the screen (Chrome on Android lays it out about 980px wide). The
 * screen's width is read for the way it is held: Safari on iPhone gives the portrait width in landscape too.
 */
export function deviceClass(): Device {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "unknown"
  try {
    const touch = navigator.maxTouchPoints > 0 && window.matchMedia("(pointer: coarse)").matches
    if (!touch || window.matchMedia("(any-pointer: fine)").matches) return "computer"
    const short = Math.min(screen.width, screen.height)
    const long = Math.max(screen.width, screen.height)
    const across = window.matchMedia("(orientation: landscape)").matches ? long : short
    const desktop = window.innerWidth > across * 1.15
    const kind = short < 600 ? "phone" : "tablet"
    return desktop ? `${kind}-desktop` : kind
  } catch {
    return "unknown"
  }
}

export function reportStep(
  report: SendReport | null | undefined,
  usageId: string | null | undefined,
  step: SendStep,
  result: string,
  details: { reason?: string | null; via?: SentVia | null } = {}
): void {
  if (!report) return
  post({
    ...(usageId ? { id: usageId } : {}),
    outcome: {
      kind: report.kind,
      routeId: report.routeId,
      step,
      result,
      reason: details.reason ? details.reason.slice(0, 600) : null,
      via: details.via ?? null,
      wallet: report.wallet ? report.wallet.slice(0, 80) : null,
      device: deviceClass(),
    },
  })
}
