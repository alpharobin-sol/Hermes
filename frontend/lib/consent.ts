"use client"

import { useEffect, useState } from "react"

// The visitor's answer to the cookie banner, kept in a first-party cookie (hermes_consent), the way consent tools keep
// it. The one optional thing the answer turns on is Cloudflare Web Analytics, which counts visits without cookies of its
// own. The banner's other uses (your theme, wallet, Match answers, Getting started, alerts) are things you set
// yourself, kept in this browser's storage, which the cookie rules treat like cookies.
//
// The way consent tools do it (GDPR and ePrivacy, the ICO's and CNIL's guidance): nothing optional runs before an
// answer, refusing is as easy as accepting, the answer can be changed any time (Settings, and Cookie settings in each
// footer), and it is asked again after 12 months or when what Hermes collects changes (bump CONSENT_VERSION). A
// browser that sends Global Privacy Control is answered as a refusal without asking.
const COOKIE = "hermes_consent"
const EVENT = "hermes:consent"
const OPEN_EVENT = "hermes:consent-open"
// 2 (14 Dec 2026): Accept All also sends Hermes what you do in the app, with your wallet's address
export const CONSENT_VERSION = 4
const MAX_AGE_S = 365 * 24 * 60 * 60

type Source = "banner" | "settings" | "gpc"

export type Consent = {
  analytics: boolean
  at: string // when it was given, ISO; empty for Global Privacy Control
  version: number
  source: Source
}

function globalPrivacyControl(): boolean {
  try {
    return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true
  } catch {
    return false
  }
}

// The cookie's value: version.analytics.when.source, for example 1.1.1764900000000.banner
function readCookie(): Consent | null {
  try {
    const raw = document.cookie
      .split("; ")
      .find((part) => part.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1)
    if (!raw) return null
    const [version, analytics, when, source] = decodeURIComponent(raw).split(".")
    const at = Number(when)
    const fresh = Number.isFinite(at) && at > 0 && Date.now() - at < MAX_AGE_S * 1000
    if (Number(version) !== CONSENT_VERSION || (analytics !== "0" && analytics !== "1") || !fresh) return null
    return {
      analytics: analytics === "1",
      at: new Date(at).toISOString(),
      version: CONSENT_VERSION,
      source: source === "settings" ? "settings" : "banner",
    }
  } catch {
    return null
  }
}

export function readConsent(): Consent | null {
  const stored = readCookie()
  if (stored) return stored
  // No answer yet, an old one, or one from before the policy changed. The browser's own privacy signal counts as no.
  if (globalPrivacyControl()) return { analytics: false, at: "", version: CONSENT_VERSION, source: "gpc" }
  return null
}

export function setConsent(analytics: boolean, source: "banner" | "settings" = "banner") {
  const value = `${CONSENT_VERSION}.${analytics ? 1 : 0}.${Date.now()}.${source}`
  const secure = location.protocol === "https:" ? "; Secure" : ""
  document.cookie = `${COOKIE}=${value}; Path=/; Max-Age=${MAX_AGE_S}; SameSite=Lax${secure}`
  try {
    // An answer kept by an earlier preview of the banner
    localStorage.removeItem("hermes.consent")
  } catch {
    // Storage blocked
  }
  window.dispatchEvent(new Event(EVENT))
}

// Cookies fire no event across tabs, so a tab reads the answer again when it comes back into view
export function onConsentChange(callback: () => void) {
  const onVisible = () => {
    if (document.visibilityState === "visible") callback()
  }
  window.addEventListener(EVENT, callback)
  document.addEventListener("visibilitychange", onVisible)
  return () => {
    window.removeEventListener(EVENT, callback)
    document.removeEventListener("visibilitychange", onVisible)
  }
}

// Cookie settings in a footer: open the choices, answered or not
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
