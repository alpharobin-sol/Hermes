"use client"

import type React from "react"
import { useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { SEEKER_STORE_LINK } from "@/lib/seeker"

type Device = "android" | "ios" | "computer"

// Which kind of device reads the page. A phone in desktop mode reports a Linux desktop, so a touch screen on Linux
// (not a Chromebook) counts as Android, and an iPad reports a Mac with touch.
function detect(): Device {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  const ua = nav.userAgent
  if (/Android/i.test(ua) || nav.userAgentData?.platform === "Android") return "android"
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && nav.maxTouchPoints > 1)) return "ios"
  if (/Linux/i.test(ua) && !/CrOS/i.test(ua) && nav.maxTouchPoints > 0) return "android"
  return "computer"
}

const subscribe = () => () => {}

// The way into the dApp Store for this device (/seeker). Android: a button that opens Hermes's listing in the store,
// and a note if nothing opened. A computer: a code to scan with the Seeker, which opens this page there. iPhone: the
// app is Android only, so the web. Nothing before the page knows the device, so the server draws none of it.
export function SeekerGet({ qr, className }: { qr: React.ReactNode; className?: string }) {
  const device = useSyncExternalStore(subscribe, detect, () => null)
  const [missed, setMissed] = useState(false)

  // The store takes the screen when it opens. If the page is still in view 2.5 seconds after the tap, it didn't.
  const open = () => {
    setMissed(false)
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") setMissed(true)
    }, 2500)
    const left = () => {
      if (document.visibilityState === "hidden") window.clearTimeout(timer)
    }
    document.addEventListener("visibilitychange", left, { once: true })
  }

  if (device === "android") {
    return (
      <div className={className}>
        <a href={SEEKER_STORE_LINK} onClick={open} className="btn-primary pill-44 w-full whitespace-nowrap sm:w-auto">
          <span>Open in the dApp Store</span>
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </a>
        <p role="status" className={cn("mt-3 text-small text-muted-foreground", !missed && "sr-only")}>
          {missed ? (
            <>
              Nothing opened? The Solana dApp Store comes with Seeker and Saga phones. On this phone, use{" "}
              <Link href="/" className="font-semibold text-foreground underline underline-offset-2">
                Hermes on the web
              </Link>
              .
            </>
          ) : null}
        </p>
      </div>
    )
  }

  if (device === "computer") {
    return (
      <div className={cn("flex items-center gap-4 rounded-card border border-border bg-card p-4 sm:gap-5 sm:p-5", className)}>
        <div className="size-28 shrink-0 overflow-hidden rounded-tile [&_svg]:block [&_svg]:size-full" aria-hidden="true">
          {qr}
        </div>
        <div className="min-w-0">
          <p className="text-body font-semibold">On a computer?</p>
          <p className="mt-1 text-small text-muted-foreground">
            Scan this with your Seeker&apos;s camera. This page opens there, with a button into the dApp Store.
          </p>
        </div>
      </div>
    )
  }

  if (device === "ios") {
    return (
      <p className={cn("rounded-card border border-border bg-card p-4 text-small text-muted-foreground sm:p-5", className)}>
        Hermes for Android runs on Android phones. On an iPhone or iPad, use{" "}
        <Link href="/" className="font-semibold text-foreground underline underline-offset-2">
          Hermes on the web
        </Link>
        .
      </p>
    )
  }

  return null
}
