"use client"

import { useEffect, useState } from "react"

// The visitor's answer to the cookie banner, kept on this device. Hermes sets no cookies. The one thing the answer
// turns on is Vercel Web Analytics, which counts visits without cookies and stores nothing on the device.
const KEY = "hermes.consent"
const EVENT = "hermes:consent"

export type Consent = { analytics: boolean; at: string }

export function readConsent(): Consent | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<Consent>
    return typeof value.analytics === "boolean" ? { analytics: value.analytics, at: String(value.at ?? "") } : null
  } catch {
    return null
  }
}

export function setConsent(analytics: boolean) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ analytics, at: new Date().toISOString() }))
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
