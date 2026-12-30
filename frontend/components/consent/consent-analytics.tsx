"use client"

import { useEffect } from "react"
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next"

import { noteFirstTouch, sendFirstTouch } from "@/lib/analytics"

import { readConsent, useConsent } from "@/lib/consent"

// Query keys worth counting. Everything else is dropped before a page view leaves the browser, so links that carry
// a token (Settings' email confirm and unsubscribe links) never reach Vercel, nor anything after a #.
const KEPT = new Set(["route", "sort", "token", "ref", "utm_source", "utm_medium", "utm_campaign"])

function clean(event: BeforeSendEvent): BeforeSendEvent | null {
  // A visitor who turns counting off in Settings stops it at once, even with the script already loaded
  if (!readConsent()?.analytics) return null
  try {
    const url = new URL(event.url)
    // A claim link's key sits after the #: never sent anywhere (the claim page clears it too)
    url.hash = ""
    for (const key of [...url.searchParams.keys()]) if (!KEPT.has(key)) url.searchParams.delete(key)
    return { ...event, url: url.toString() }
  } catch {
    return null
  }
}

// Vercel Web Analytics loads only once the visitor accepts
export function ConsentAnalytics() {
  const consent = useConsent()
  // The visit's first page, noted in memory on load and sent once analytics is allowed (lib/analytics.ts)
  useEffect(() => noteFirstTouch(), [])
  useEffect(() => {
    if (consent?.analytics) sendFirstTouch()
  }, [consent?.analytics])
  if (!consent?.analytics) return null
  return <Analytics beforeSend={clean} />
}
