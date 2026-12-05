"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { X } from "lucide-react"

import { onConsentOpen, openConsentChoices, setConsent, useConsent } from "@/lib/consent"
import { cn } from "@/lib/utils"

const TEXT_LINK = "font-medium text-ink underline underline-offset-2"

// Asked once per device, on every page until answered, and again after 12 months or when what Hermes collects changes.
// Hermes sets no cookies, so the banner says what is true: your choices stay on this device, and visits are counted
// only if you accept. Accept and Deny weigh the same, and neither is teal, so the page's own main button stays the only
// one. Manage choices lists each kind of storage, the optional one off until you turn it on. Cookie settings in each
// footer opens the choices again, answered or not.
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

  const answered = consent !== null && consent !== undefined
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
      aria-label={view === "manage" ? "Cookie choices" : "Cookies"}
      onKeyDown={(event) => {
        if (event.key === "Escape" && answered) close()
      }}
      className={cn(
        "plaque fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-40 shadow-[0_16px_48px_rgb(0_0_0/0.35)] outline-none",
        "sm:inset-x-auto sm:bottom-6 sm:left-6 sm:w-[400px]",
        "motion-safe:animate-[rise_400ms_ease-out_both]"
      )}
    >
      <div className="plaque-inner max-h-[calc(100dvh-32px)] overflow-y-auto p-5">
        {view === "summary" ? (
          <>
            <p className="text-body text-foreground">
              Hermes sets no cookies. Your choices stay on this device. Accept to let Vercel Analytics count your visits,
              without cookies.{" "}
              <Link href="/docs/cookies" className={TEXT_LINK}>
                Cookie policy
              </Link>
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => answer(true)} className="btn-frame h-11 text-body">
                Accept all
              </button>
              <button type="button" onClick={() => answer(false)} className="btn-frame h-11 text-body">
                Deny all
              </button>
            </div>
            <button
              type="button"
              onClick={() => setView("manage")}
              className={cn("mx-auto mt-3 flex h-9 items-center text-small", TEXT_LINK)}
            >
              Manage choices
            </button>
          </>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4">
              <h2 className="font-display text-title font-bold">Your choices</h2>
              {answered && (
                <button
                  type="button"
                  onClick={close}
                  aria-label="Close"
                  className="-mr-2 -mt-2 grid size-9 shrink-0 place-items-center rounded-[4px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <p className="mt-1 text-small text-muted-foreground">
              Hermes sets no cookies. Pick what may run on this device, and change it any time.{" "}
              <Link href="/docs/cookies" className={TEXT_LINK}>
                Cookie policy
              </Link>
            </p>
            <ul className="m-0 mt-4 list-none divide-y divide-hairline border-y border-hairline p-0">
              <li className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="text-body font-semibold text-foreground">Strictly necessary</p>
                  <p className="mt-0.5 text-small text-muted-foreground">
                    Your theme, your wallet&apos;s name, Match answers, Getting started and alerts, kept on this device so
                    Hermes works.
                  </p>
                </div>
                <span className="shrink-0 pt-0.5 text-small text-muted-foreground">Always on</span>
              </li>
              <li className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p id="consent-visits" className="text-body font-semibold text-foreground">
                    Visit counts
                  </p>
                  <p className="mt-0.5 text-small text-muted-foreground">
                    Vercel Analytics counts your visits, without cookies.
                  </p>
                </div>
                <ConsentSwitch checked={draft} onChange={setDraft} labelledBy="consent-visits" />
              </li>
            </ul>
            {consent?.source === "gpc" && (
              <p className="mt-3 text-small text-muted-foreground">
                Your browser sends Global Privacy Control, so visit counts stay off unless you turn them on here.
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => answer(draft)} className="btn-frame h-11 text-body">
                Save choices
              </button>
              <button type="button" onClick={() => answer(true)} className="btn-frame h-11 text-body">
                Accept all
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
          checked ? "border-foreground bg-foreground" : "border-frame bg-background"
        )}
      >
        <span
          className={cn(
            "absolute left-0.5 top-1/2 size-4 -translate-y-1/2 rounded-full transition-[translate,background-color]",
            checked ? "translate-x-4 bg-card" : "bg-frame"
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
    <div className="flex items-center justify-between gap-4 p-5 md:px-6">
      <div>
        <div className="label-caps">Visit counts</div>
        <div className="mt-1 text-small text-muted-foreground">
          Hermes sets no cookies. With this on, Vercel Analytics counts your visits, without cookies.
          {consent?.source === "gpc" && " Your browser sends Global Privacy Control, so it starts off."}{" "}
          <Link href="/docs/cookies" className={TEXT_LINK}>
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
              onClick={() => setConsent(option.value, "settings")}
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
