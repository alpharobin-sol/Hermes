"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { X } from "lucide-react"

import { onConsentOpen, openConsentChoices, setConsent, useConsent } from "@/lib/consent"
import { cn } from "@/lib/utils"

const TEXT_LINK = "font-medium text-teal underline underline-offset-2"
// Accept and Decline carry the same weight: one size, one style, side by side, so neither answer is the easy one
const CHOICE =
  "pill pill-40 flex-1 border border-gilt bg-card text-body font-semibold text-foreground transition-colors hover:border-foreground/40 hover:bg-secondary"

// Asked on every page until answered, and again after 12 months or when what Hermes collects changes. Decline is
// one tap, like Accept, and only analytics waits on the answer. "Choose what to allow" and Cookie settings in each
// footer open the choices: each kind of cookie, the optional one off until you turn it on.
export function ConsentBanner() {
  const consent = useConsent()
  const [view, setView] = useState<"summary" | "manage">("summary")
  const [reopened, setReopened] = useState(false)
  const [draft, setDraft] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)

  useEffect(
    () =>
      onConsentOpen(() => {
        returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        setDraft(false)
        setView("manage")
        setReopened(true)
      }),
    []
  )

  // The switch shows the answer in force when the choices open
  useEffect(() => {
    if (view === "manage") setDraft(consent?.analytics === true)
  }, [view, consent?.analytics])

  // Opened from a footer: focus the panel, and give focus back to the footer when it closes
  useEffect(() => {
    if (reopened) panel.current?.focus()
  }, [reopened])

  const open = consent === null || reopened
  if (consent === undefined || !open) return null

  const close = () => {
    setReopened(false)
    setView("summary")
    returnTo.current?.focus()
    returnTo.current = null
  }
  const answer = (analytics: boolean) => {
    setConsent(analytics, reopened ? "settings" : "banner")
    close()
  }

  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={view === "manage" ? "Cookie settings" : "Cookies"}
      onKeyDown={(event) => {
        if (event.key === "Escape" && reopened) close()
      }}
      className={cn(
        "plaque fixed inset-x-4 print:hidden bottom-[max(16px,env(safe-area-inset-bottom))] z-40 shadow-menu outline-none",
        "sm:inset-x-auto sm:bottom-6 sm:left-6 sm:w-[360px]",
        "motion-safe:animate-[rise_400ms_ease-out_both]"
      )}
    >
      <div className="plaque-inner max-h-[calc(100dvh-32px)] overflow-y-auto p-4">
        {view === "summary" ? (
          <>
            <p className="text-small text-foreground">
              Optional analytics count visits so we can see what helps. Necessary storage keeps your settings.{" "}
              <Link href="/docs/cookies" className={TEXT_LINK}>
                Cookie policy
              </Link>
            </p>
            <div className="mt-3.5 flex gap-2">
              <button type="button" onClick={() => answer(true)} className={CHOICE}>
                Accept
              </button>
              <button type="button" onClick={() => answer(false)} className={CHOICE}>
                Decline
              </button>
            </div>
            <button
              type="button"
              onClick={() => setView("manage")}
              className="mt-2.5 text-small font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Choose what to allow
            </button>
          </>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4">
              <h2 className="text-title font-semibold">Cookie settings</h2>
              {reopened && (
                <button
                  type="button"
                  onClick={close}
                  aria-label="Close"
                  className="-mr-2 -mt-2 grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <p className="mt-1 text-small text-muted-foreground">
              Pick which cookies Hermes may use on this device. You can change this any time.{" "}
              <Link href="/docs/cookies" className={TEXT_LINK}>
                Cookie Policy
              </Link>
            </p>
            <ul className="m-0 mt-4 list-none divide-y divide-hairline border-y border-hairline p-0">
              <li className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="text-body font-semibold text-foreground">Necessary</p>
                  <p className="mt-0.5 text-small text-muted-foreground">
                    Your cookie choice, theme, wallet, Match answers, Getting started and alerts, so Hermes works the way
                    you set it.
                  </p>
                </div>
                <span className="shrink-0 pt-0.5 text-small text-muted-foreground">Always on</span>
              </li>
              <li className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p id="consent-analytics" className="text-body font-semibold text-foreground">
                    Analytics
                  </p>
                  <p className="mt-0.5 text-small text-muted-foreground">
                    Counts visits so Hermes can see what helps.
                  </p>
                </div>
                <ConsentSwitch checked={draft} onChange={setDraft} labelledBy="consent-analytics" />
              </li>
            </ul>
            {consent?.source === "gpc" && (
              <p className="mt-3 text-small text-muted-foreground">
                Your browser sends Global Privacy Control, so analytics stay off unless you turn them on here.
              </p>
            )}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => answer(draft)} className={CHOICE}>
                Save choices
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

// A switch like the split's: the knob moves, nothing around it does
function ConsentSwitch({
  checked,
  onChange,
  labelledBy,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  labelledBy: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      onClick={() => onChange(!checked)}
      className="grid h-9 shrink-0 place-items-center"
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative block h-[22px] w-[38px] rounded-full border transition-colors",
          checked ? "border-transparent bg-teal-fill" : "border-transparent bg-muted-foreground/70 dark:bg-muted-foreground/50"
        )}
      >
        <span
          className={cn(
            "absolute left-0.5 top-1/2 size-4 -translate-y-1/2 rounded-full transition-[translate,background-color]",
            checked ? "translate-x-4 bg-hero-night" : "bg-white"
          )}
        />
      </span>
    </button>
  )
}

// Cookie settings, in each footer: opens the choices again
export function CookieSettingsButton({ className }: { className?: string }) {
  return (
    <button type="button" onClick={openConsentChoices} className={className}>
      Cookie settings
    </button>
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
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-5 md:px-6">
      <div className="min-w-0 flex-[1_1_9rem]">
        <div className="label-caps">Analytics</div>
        <div className="mt-1 text-small text-muted-foreground">
          Counts visits so Hermes can see what helps.
          {consent?.source === "gpc" && " Your browser sends Global Privacy Control, so it starts off."}{" "}
          <Link href="/docs/cookies" className={TEXT_LINK}>
            Cookie policy
          </Link>
        </div>
      </div>
      <div role="radiogroup" aria-label="Analytics" className="segmented pill-36 shrink-0">
        {options.map((option) => {
          const active = consent !== undefined && consent !== null && on === option.value
          return (
            <button
              key={option.label}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setConsent(option.value, "settings")}
              className={cn(
                "pill text-small font-medium transition-colors",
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
