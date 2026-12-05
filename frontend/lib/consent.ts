"use client"

import { useEffect, useState } from "react"

// The visitor's answer to the cookie banner, kept on this device. Hermes sets no cookies. The one optional thing the
// answer turns on is Vercel Web Analytics, which counts visits without cookies and stores nothing on the device.
//
// The way consent tools do it (GDPR and ePrivacy, the ICO's and CNIL's guidance): nothing optional runs before an
// answer, refusing is as easy as accepting, the answer can be changed any time (Settings, and Cookie settings in each
// footer), and it is asked again after 12 months or when what Hermes collects changes (bump VERSION). A browser that
// sends Global Privacy Control is answered as a refusal without asking.
const KEY = "hermes.consent"
const EVENT = "hermes:consent"
const OPEN_EVENT = "hermes:consent-open"
export const CONSENT_VERSION = 1
const MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000

export type Consent = {
  analytics: boolean
  at: string // when it was given, ISO; empty for Global Privacy Control
  version: number
  source: "banner" | "settings" | "gpc"
}

function globalPrivacyControl(): boolean {
  try {
    return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true
  } catch {
    return false
  }
}

export function readConsent(): Consent | null {
  let stored: Consent | null = null
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const value = JSON.parse(raw) as Partial<Consent>
      const at = Date.parse(String(value.at ?? ""))
      const fresh = Number.isFinite(at) && Date.now() - at < MAX_AGE_MS
      if (typeof value.analytics === "boolean" && value.version === CONSENT_VERSION && fresh) {
        stored = {
          analytics: value.analytics,
          at: String(value.at),
          version: CONSENT_VERSION,
          source: value.source === "settings" ? "settings" : "banner",
        }
      }
    }
  } catch {
    stored = null
  }
  if (stored) return stored
  // No answer yet, an old one, or one from before the policy changed. The browser's own privacy signal counts as no.
  if (globalPrivacyControl()) return { analytics: false, at: "", version: CONSENT_VERSION, source: "gpc" }
  return null
}

export function setConsent(analytics: boolean, source: "banner" | "settings" = "banner") {
  try {
    localStorage.setItem(KEY, JSON.stringify({ analytics, at: new Date().toISOString(), version: CONSENT_VERSION, source }))
  } catch {
    // Storage blocked (a private window): the answer holds for this page only
  }
  window.dispatchEvent(new Event(EVENT))
}

export function onConsentChange(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) callback()
  }
  window.addEventListener(EVENT, callback)
  window.addEventListener("storage", onStorage)
  return () => {
    window.removeEventListener(EVENT, callback)
    window.removeEventListener("storage", onStorage)
  }
}

// Cookie settings in a footer: open the banner on its choices, answered or not
export function openConsentChoices() {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

export function onConsentOpen(callback: () => void) {
  window.addEventListener(OPEN_EVENT, callback)
  return () => window.removeEventListener(OPEN_EVENT, callback)
}

// undefined until read in the browser, null while the visitor hasn't answered
export function useConsent(): Consent | null | undefined {
  const [consent, setState] = useState<Consent | null | undefined>(undefined)
  useEffect(() => {
    const sync = () => setState(readConsent())
    sync()
    return onConsentChange(sync)
  }, [])
  return consent
}
