"use client"

import { useEffect } from "react"

import { noteFirstTouch, sendFirstTouch } from "@/lib/analytics"

import { useConsent } from "@/lib/consent"

// Cloudflare Web Analytics' site token, public by design: it is in every counted page.
const TOKEN = process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN
const BEACON = "https://static.cloudflareinsights.com/beacon.min.js"

// Query keys worth counting. A page whose address carries any other key, or anything after a # (a claim link's key),
// is not counted at all, so links that carry a token (Settings' email confirm and unsubscribe links) never reach Cloudflare.
const KEPT = new Set(["route", "sort", "token", "ref", "utm_source", "utm_medium", "utm_campaign"])

function safeToCount(): boolean {
  if (window.location.hash) return false
  for (const key of new URLSearchParams(window.location.search).keys()) if (!KEPT.has(key)) return false
  return true
}

// Loads only once the visitor accepts. Turning it off stops counting from the next page load.
export function ConsentAnalytics() {
  const consent = useConsent()
  // The visit's first page, noted in memory on load and sent once analytics is allowed (lib/analytics.ts)
  useEffect(() => noteFirstTouch(), [])
  useEffect(() => {
    if (consent?.analytics) sendFirstTouch()
  }, [consent?.analytics])
  useEffect(() => {
    if (!consent?.analytics || !TOKEN || !safeToCount()) return
    if (document.querySelector(`script[src="${BEACON}"]`)) return
    const script = document.createElement("script")
    script.defer = true
    script.src = BEACON
    script.setAttribute("data-cf-beacon", JSON.stringify({ token: TOKEN, spa: true }))
    document.body.appendChild(script)
  }, [consent?.analytics])
  return null
}
