"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import Link from "next/link"
import { Check, Copy, KeyRound, Loader2 } from "lucide-react"

import { getFullUrl } from "@/lib/api/yield-api"
import { copyText } from "@/components/site/token-address"
import { LINK } from "@/components/docs/docs-ui"

// Get a public API key on the Docs page (backend/src/api/keys.ts): the app's name, its website and an email, a 6-digit
// code by email, then the key once. Hermes keeps only a hash of the key, so it can't show it again.

type Step =
  | { name: "form" }
  | { name: "code"; request: string; email: string; sentAt: number }
  | { name: "done"; key: string; app: string; perMinute: number }

const FIELD =
  "h-12 w-full rounded-row border border-input bg-background px-3.5 text-lead text-foreground outline-none placeholder:text-muted-foreground focus:border-ink"
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(getFullUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new Error("Hermes didn't answer. Check your connection and try again.")
  }
  const answer = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: string } | null
  if (!res.ok || !answer?.success) throw new Error(answer?.error || `Something failed on Hermes (${res.status}). Try again shortly.`)
  return answer.data as T
}

export function GetApiKey({ api }: { api: string }) {
  const [open, setOpen] = useState<boolean | null>(null)
  const [step, setStep] = useState<Step>({ name: "form" })
  const [app, setApp] = useState("")
  const [website, setWebsite] = useState("")
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const codeRef = useRef<HTMLInputElement>(null)

  // Whether keys can be made here right now. If the API doesn't answer, the form still shows and says so on send.
  useEffect(() => {
    fetch(getFullUrl("/api/keys"), { signal: AbortSignal.timeout(10_000) })
      .then((res) => res.json())
      .then((answer) => setOpen(answer?.data?.open !== false))
      .catch(() => setOpen(true))
  }, [])

  // A new code can go to the same address a minute after the last
  useEffect(() => {
    if (step.name !== "code") return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [step.name])

  useEffect(() => {
    if (step.name === "code") codeRef.current?.focus()
  }, [step])

  const formReady = app.trim().length >= 2 && EMAIL_SHAPE.test(email.trim())

  async function requestCode(event?: FormEvent) {
    event?.preventDefault()
    if (busy || !formReady) return
    setBusy(true)
    setError(null)
    try {
      const { request } = await post<{ request: string }>("/api/keys/request", {
        app: app.trim(),
        website: website.trim() || undefined,
        email: email.trim(),
      })
      setCode("")
      const sentAt = Date.now()
      setNow(sentAt)
      setStep({ name: "code", request, email: email.trim(), sentAt })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Something failed. Try again.")
    } finally {
      setBusy(false)
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault()
    if (busy || step.name !== "code" || !/^\d{6}$/.test(code.trim())) return
    setBusy(true)
    setError(null)
    try {
      const made = await post<{ key: string; name: string; perMinute: number }>("/api/keys/confirm", {
        request: step.request,
        code: code.trim(),
      })
      setStep({ name: "done", key: made.key, app: made.name, perMinute: made.perMinute })
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "Something failed. Try again."
      setError(message)
      // An expired request or too many tries can't be used again
      if (/expired|Too many wrong|already has/.test(message)) setStep({ name: "form" })
    } finally {
      setBusy(false)
    }
  }

  async function copyKey(value: string) {
    if (await copyText(value)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }
  }

  const restart = () => {
    setStep({ name: "form" })
    setError(null)
    setCode("")
    setCopied(false)
  }

  if (open === false) {
    return (
      <div className="rounded-field bg-card p-4 text-body sm:p-5">
        Keys can&apos;t be made here right now. Write to{" "}
        <a href="mailto:team@hermesagg.xyz" className={LINK}>
          team@hermesagg.xyz
        </a>{" "}
        for one.
      </div>
    )
  }

  return (
    <div className="rounded-field bg-card p-4 sm:p-5">
      {step.name === "form" && (
        <form onSubmit={requestCode} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="label-caps">App or team</span>
              <input
                value={app}
                onChange={(event) => setApp(event.target.value)}
                maxLength={60}
                autoComplete="organization"
                placeholder="Acme Wallet"
                className={FIELD}
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="label-caps">
                Website <span className="font-normal normal-case tracking-normal text-muted-foreground">(optional)</span>
              </span>
              <input
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
                maxLength={300}
                inputMode="url"
                autoComplete="url"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="acme.xyz"
                className={FIELD}
              />
            </label>
          </div>
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="label-caps">Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={254}
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="you@acme.xyz"
              className={FIELD}
            />
          </label>
          {error && (
            <p role="alert" className="text-small text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-small text-muted-foreground">
              Hermes emails you a 6-digit code. By getting a key you agree to the{" "}
              <Link href="/docs/terms" className={LINK}>
                Terms
              </Link>
              .
            </p>
            <button type="submit" disabled={!formReady || busy} className="btn-teal pill-44 shrink-0">
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <KeyRound className="size-4" aria-hidden />}
              <span>Email me a code</span>
            </button>
          </div>
        </form>
      )}

      {step.name === "code" && (
        <form onSubmit={confirm} className="flex flex-col gap-4" noValidate>
          <p className="text-body">
            A code is on its way to <span className="font-semibold break-all">{step.email}</span>. It works once, for 10
            minutes. Check spam if it isn&apos;t there in a minute.
          </p>
          <label className="flex flex-col gap-1.5">
            <span className="label-caps">Code</span>
            <input
              ref={codeRef}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              className={`${FIELD} tracking-widest tabular-nums sm:max-w-60`}
            />
          </label>
          {error && (
            <p role="alert" className="text-small text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={restart} className="btn-soft pill-36">
                Use another email
              </button>
              <button
                type="button"
                onClick={() => void requestCode()}
                disabled={busy || now - step.sentAt < 60_000}
                className="btn-soft pill-36"
              >
                {now - step.sentAt < 60_000 ? `New code in ${Math.ceil((60_000 - (now - step.sentAt)) / 1000)}s` : "Send a new code"}
              </button>
            </div>
            <button type="submit" disabled={busy || code.length !== 6} className="btn-teal pill-44 shrink-0">
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <KeyRound className="size-4" aria-hidden />}
              <span>Get my key</span>
            </button>
          </div>
        </form>
      )}

      {step.name === "done" && (
        <div className="flex flex-col gap-4">
          <p className="text-body">
            Your key for <span className="font-semibold">{step.app}</span>, with {step.perMinute.toLocaleString("en-US")}{" "}
            requests a minute and webhooks. Copy it now: Hermes keeps only a hash, so this page can&apos;t show it again.
          </p>
          <div className="flex items-center gap-2 rounded-row bg-background py-2 pr-2 pl-3.5">
            <code className="min-w-0 flex-1 font-mono text-small break-all text-foreground">{step.key}</code>
            <button
              type="button"
              onClick={() => void copyKey(step.key)}
              aria-label={copied ? "Key copied" : "Copy key"}
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-foreground transition-colors duration-150 hover:bg-hairline"
            >
              {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
            </button>
          </div>
          <span role="status" className="sr-only">
            {copied ? "Key copied" : ""}
          </span>
          <figure className="m-0 overflow-hidden rounded-row bg-background">
            <figcaption className="label-caps px-4 pt-3 text-muted-foreground">Try it</figcaption>
            <pre className="m-0 overflow-x-auto px-4 py-3 font-mono text-small text-foreground">
              <code>{`curl -H "x-api-key: ${step.key}" \\\n  "${api}/v1/routes?token=SOL&topRated=true"`}</code>
            </pre>
          </figure>
          <p className="text-small text-muted-foreground">
            Lost it? Get a new one here with the same email, up to 3 that work at once. To have one revoked, write to{" "}
            <a href="mailto:team@hermesagg.xyz" className={LINK}>
              team@hermesagg.xyz
            </a>
            .
          </p>
          <div>
            <button type="button" onClick={restart} className="btn-soft pill-36">
              Get another key
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
