"use client"

import { useEffect, useRef } from "react"

import { track, type Kind } from "@/lib/analytics"

// The statuses a dialog reaches only once the wallet has signed and something went out
const SIGNED = new Set([
  "confirming",
  "finishing",
  "step2-ready",
  "step2-signing",
  "step2-confirming",
  "step2-error",
  "next-ready",
  "next-signing",
  "next-confirming",
  "next-error",
  "success",
  "unconfirmed",
  "sending",
  "done",
  "partial",
])

/**
 * In-app events for a transaction dialog (lib/analytics.ts, after Accept All): a quote asked for when it opens, and the
 * quote left behind when it closes before the wallet signed anything. What happens after signing is the API's own
 * record of the transaction, so nothing more is sent from here.
 */
export function useQuoteTracking(open: boolean, kind: Kind, route: string | undefined, status: string): void {
  const signed = useRef(false)
  const routeRef = useRef(route)

  useEffect(() => {
    routeRef.current = route
  }, [route])

  useEffect(() => {
    if (SIGNED.has(status)) signed.current = true
  }, [status])

  useEffect(() => {
    if (!open) return
    signed.current = false
    const opened = routeRef.current
    track("quote_requested", { kind, route: opened })
    return () => {
      if (!signed.current) track("quote_rejected", { kind, route: opened })
    }
  }, [open, kind])
}
