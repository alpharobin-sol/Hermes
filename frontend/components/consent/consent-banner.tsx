"use client"

import Link from "next/link"

import { setConsent, useConsent } from "@/lib/consent"
import { cn } from "@/lib/utils"

// Asked once per device, on every page until answered. Hermes sets no cookies, so the banner says what is true: your
// choices stay on this device, and visits are counted only if you accept. Both answers weigh the same, and neither is
// teal, so the page's own main button stays the only one.
export function ConsentBanner() {
  const consent = useConsent()
  if (consent !== null) return null

  return (
    <section
      aria-label="Cookies"
      className={cn(
        "plaque fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-40 shadow-[0_16px_48px_rgb(0_0_0/0.35)]",
        "sm:inset-x-auto sm:bottom-6 sm:left-6 sm:w-[400px]",
        "motion-safe:animate-[rise_400ms_ease-out_both]"
      )}
    >
      <div className="plaque-inner p-5">
        <p className="text-body text-foreground">
          Hermes sets no cookies. Your choices stay on this device. Accept to let Vercel Analytics count your visits,
          without cookies.{" "}
          <Link href="/docs/cookies" className="font-medium text-ink underline underline-offset-2">
            Cookie policy
          </Link>
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => setConsent(true)} className="btn-frame h-11 text-body">
            Accept all
          </button>
          <button type="button" onClick={() => setConsent(false)} className="btn-frame h-11 text-body">
            Deny all
          </button>
        </div>
      </div>
    </section>
  )
}

// Settings: change the answer any time, as easily as it was given
export function ConsentSetting() {
  const consent = useConsent()
  const on = consent?.analytics === true
  const options = [
    { value: true, label: "On" },
    { value: false, label: "Off" },
  ]
  return (
    <div className="flex items-center justify-between gap-4 p-5 md:px-6">
      <div>
        <div className="label-caps">Visit counts</div>
        <div className="mt-1 text-small text-muted-foreground">
          Hermes sets no cookies. With this on, Vercel Analytics counts your visits, without cookies.{" "}
          <Link href="/docs/cookies" className="font-medium text-ink underline underline-offset-2">
            Cookie policy
          </Link>
        </div>
      </div>
      <div role="radiogroup" aria-label="Visit counts" className="flex shrink-0 gap-0.5 rounded-[4px] border border-border p-[3px]">
        {options.map((option) => {
          const active = consent !== undefined && consent !== null && on === option.value
          return (
            <button
              key={option.label}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setConsent(option.value)}
              className={cn(
                "h-9 rounded-[2px] px-3.5 text-small font-medium transition-colors",
                active ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
