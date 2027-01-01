"use client"

import { useEffect, useState } from "react"
import QRCode from "qrcode"
import { Check } from "lucide-react"

import { cn } from "@/lib/utils"
import { Wordmark } from "@/components/app/layout/wordmark"
import { adminFetch, type AdminSession, type Role } from "@/lib/admin/api"
import { inputClass, Notice } from "./ui"
import { useAdminSession } from "./session"

type Step =
  | { kind: "email" }
  | { kind: "email-code"; email: string; request: string }
  | { kind: "code"; email: string; ticket: string; enroll: { secret: string; uri: string } | null }

const STEPS = ["Your email", "Code from your email", "Code from your authenticator"] as const

// Three locks (owner's call, 6 Dec 2026: email, since a wallet's keys can be taken): a code sent to an admin's email,
// then a code from an authenticator app. The API also checks the IP allowlist and this page's origin.
export function SignIn() {
  const { signIn } = useAdminSession()
  const [step, setStep] = useState<Step>({ kind: "email" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [email, setEmail] = useState("")
  const [emailCode, setEmailCode] = useState("")
  const [code, setCode] = useState("")
  const [qr, setQr] = useState<string | null>(null)

  useEffect(() => {
    if (step.kind !== "code" || !step.enroll) return setQr(null)
    // Drawn in the browser from the API's answer: the secret never goes to a QR service
    QRCode.toDataURL(step.enroll.uri, { margin: 1, width: 220, color: { dark: "#2b140e", light: "#fcf5e6" } })
      .then(setQr)
      .catch(() => setQr(null))
  }, [step])

  const digits = (value: string) => value.replace(/\s/g, "")

  async function sendCode(raw: string) {
    // The API reads addresses in lowercase, so the steps show it that way too
    const address = raw.trim().toLowerCase()
    setBusy(true)
    setError(null)
    try {
      const { request } = await adminFetch<{ request: string }>("/auth/email", { method: "POST", body: { email: address } })
      setStep({ kind: "email-code", email: address, request })
      setEmailCode("")
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function submitEmailCode() {
    if (step.kind !== "email-code") return
    setBusy(true)
    setError(null)
    try {
      const result = await adminFetch<{ ticket: string; enroll: { secret: string; uri: string } | null }>("/auth/email/code", {
        method: "POST",
        body: { request: step.request, code: digits(emailCode) },
      })
      setStep({ kind: "code", email: step.email, ticket: result.ticket, enroll: result.enroll })
      setCode("")
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err)
      setError(text)
      setEmailCode("")
      if (/expired|ask for a new one/i.test(text)) setStep({ kind: "email" })
    } finally {
      setBusy(false)
    }
  }

  async function submitCode() {
    if (step.kind !== "code") return
    setBusy(true)
    setError(null)
    try {
      const result = await adminFetch<{ token: string; session: { id: string; email: string; role: Role; expiresAt: string } }>("/auth/code", {
        method: "POST",
        body: { ticket: step.ticket, code: digits(code) },
      })
      const session: AdminSession = { ...result.session, token: result.token }
      signIn(session)
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err)
      setError(text)
      if (/start again|expired/i.test(text)) setStep({ kind: "email" })
      setCode("")
    } finally {
      setBusy(false)
    }
  }

  const startOver = () => {
    setStep({ kind: "email" })
    setError(null)
  }

  const stage = step.kind === "email" ? 1 : step.kind === "email-code" ? 2 : 3

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[460px] flex-col justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-3">
        <Wordmark className="h-7" />
        <span className="label-caps">Admin</span>
      </div>
      {/* One card on the page's ground like the dashboard's, 8px of mat around the steps: the step in hand sits on a
          plate rounded 16, the card's 24 less the mat */}
      <section className="rounded-card border border-hairline bg-card p-2 dark:border-transparent">
        <div>
          <div className="px-4 pb-5 pt-6 text-center">
            <h1 className="font-display text-heading font-bold">Sign in to Hermes admin</h1>
            <p className="mt-1 text-small text-muted-foreground">A code sent to your email, then one from your authenticator app</p>
          </div>

          <ol className="flex flex-col gap-1">
            {STEPS.map((label, i) => {
              const n = i + 1
              const done = stage > n
              const active = stage === n
              return (
                <li key={label} className={cn("rounded-field px-4 py-4", active && "bg-plate", !active && !done && "opacity-60")}>
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-full border font-display text-title font-bold leading-none",
                        done ? "border-ink text-ink" : "border-gilt text-ornament"
                      )}
                    >
                      {done ? <Check className="size-3.5" aria-hidden="true" /> : ["I", "II", "III"][i]}
                    </span>
                    <span className="shrink-0 text-body font-semibold">{label}</span>
                    {n === 1 && step.kind !== "email" && (
                      <span className="ml-auto flex min-w-0 items-center gap-2 text-small text-muted-foreground">
                        <span className="truncate">{step.email}</span>
                        <button type="button" onClick={startOver} className="shrink-0 text-ink underline-offset-2 hover:underline">
                          Change
                        </button>
                      </span>
                    )}
                  </div>

                  {n === 1 && active && (
                    <form
                      className="mt-3"
                      onSubmit={(event) => {
                        event.preventDefault()
                        void sendCode(email)
                      }}
                    >
                      <label className="sr-only" htmlFor="admin-email">
                        Email
                      </label>
                      <input
                        id="admin-email"
                        type="email"
                        className={inputClass}
                        autoComplete="email"
                        autoFocus
                        placeholder="you@example.com"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                      />
                      <button type="submit" disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())} className="btn-teal mt-3 pill-44 w-full text-body">
                        {busy ? "Sending" : "Email me a code"}
                      </button>
                    </form>
                  )}

                  {n === 2 && active && step.kind === "email-code" && (
                    <form
                      className="mt-3"
                      onSubmit={(event) => {
                        event.preventDefault()
                        void submitEmailCode()
                      }}
                    >
                      <p className="text-small text-muted-foreground">
                        If {step.email} is an admin, a six-digit code is on its way. It works once, for 10 minutes, in this tab.
                      </p>
                      <label className="sr-only" htmlFor="admin-email-code">
                        Code from your email
                      </label>
                      <input
                        id="admin-email-code"
                        className={cn(inputClass, "mt-3 text-center text-lead font-semibold tracking-caps")}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        autoFocus
                        maxLength={8}
                        value={emailCode}
                        onChange={(event) => setEmailCode(event.target.value.replace(/[^\d\s]/g, ""))}
                      />
                      <button type="submit" disabled={busy || digits(emailCode).length < 6} className="btn-teal mt-3 pill-44 w-full text-body">
                        {busy ? "Checking" : "Continue"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void sendCode(step.email)}
                        className="mt-2 w-full text-center text-small text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      >
                        No email? Check spam, or send a new code (one a minute)
                      </button>
                    </form>
                  )}

                  {n === 3 && active && step.kind === "code" && (
                    <form
                      className="mt-3"
                      onSubmit={(event) => {
                        event.preventDefault()
                        void submitCode()
                      }}
                    >
                      {step.enroll && (
                        <div className="mb-4">
                          <p className="text-small text-muted-foreground">
                            First sign-in with this email. Scan this in an authenticator app (1Password, Google Authenticator, Authy), then enter the code it shows.
                          </p>
                          <div className="mt-3 flex flex-col items-center gap-3 rounded-field border border-hairline bg-plate p-4">
                            {qr ? <img src={qr} alt="QR code for your authenticator app" width={220} height={220} className="rounded-tile" /> : <div className="size-[220px]" />}
                            <div className="text-center">
                              <div className="label-caps">Or type this key</div>
                              <div className="mt-1 break-all text-small font-semibold tracking-caps">{step.enroll.secret.replace(/(.{4})/g, "$1 ").trim()}</div>
                            </div>
                          </div>
                        </div>
                      )}
                      <label className="label-caps" htmlFor="admin-code">
                        Code from your authenticator
                      </label>
                      <input
                        id="admin-code"
                        className={cn(inputClass, "mt-1.5 text-center text-lead font-semibold tracking-caps")}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        autoFocus
                        maxLength={8}
                        value={code}
                        onChange={(event) => setCode(event.target.value.replace(/[^\d\s]/g, ""))}
                      />
                      <button type="submit" disabled={busy || code.replace(/\s/g, "").length < 6} className="btn-teal mt-3 pill-44 w-full text-body">
                        {busy ? "Checking" : "Sign in"}
                      </button>
                    </form>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      </section>
      {error && <Notice tone="critical" className="mt-4">{error}</Notice>}
      <p className="mt-6 text-center text-small text-muted-foreground">
        Sessions last 8 hours, or an hour without use, and end when you close this tab. Hermes never asks for a seed phrase or private key.
      </p>
    </div>
  )
}
