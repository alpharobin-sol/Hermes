"use client"

import { useEffect, useState } from "react"
import { useWallet } from "@solana/wallet-adapter-react"
import { PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js"
import QRCode from "qrcode"
import { Buffer } from "buffer"
import { Check } from "lucide-react"

import { cn } from "@/lib/utils"
import { Wordmark } from "@/components/app/layout/wordmark"
import { adminFetch, type AdminSession, type Role } from "@/lib/admin/api"
import { shortAddress } from "@/lib/admin/format"
import { inputClass, Notice } from "./ui"
import { useAdminSession } from "./session"

const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr")

const toBase64 = (bytes: Uint8Array) => {
  let text = ""
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}

type Step = { kind: "sign" } | { kind: "code"; ticket: string; enroll: { secret: string; uri: string } | null }

// Three locks: an admin wallet signs a one-time message (or, for a Ledger, a memo transaction that is never sent),
// then a code from an authenticator app. The API also checks the IP allowlist and this page's origin.
export function SignIn() {
  const { wallets, wallet, publicKey, connected, connecting, select, connect, disconnect, signMessage, signTransaction } = useWallet()
  const { signIn } = useAdminSession()
  const [step, setStep] = useState<Step>({ kind: "sign" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [qr, setQr] = useState<string | null>(null)

  const address = publicKey?.toBase58() ?? null

  useEffect(() => {
    setStep({ kind: "sign" })
    setError(null)
    setCode("")
  }, [address])

  useEffect(() => {
    if (step.kind !== "code" || !step.enroll) return setQr(null)
    // Drawn in the browser from the API's answer: the secret never goes to a QR service
    QRCode.toDataURL(step.enroll.uri, { margin: 1, width: 220, color: { dark: "#2b140e", light: "#fcf5e6" } })
      .then(setQr)
      .catch(() => setQr(null))
  }, [step])

  const pick = (name: string) => {
    setError(null)
    if (wallet?.adapter.name === name) connect().catch((err) => setError(err?.message || "The wallet didn't connect"))
    else select(name as never)
  }

  async function signWith(mode: "message" | "memo") {
    if (!address) return
    setBusy(true)
    setError(null)
    try {
      const { nonce, message, blockhash } = await adminFetch<{ nonce: string; message: string; blockhash: string | null }>("/auth/nonce", {
        method: "POST",
        body: { wallet: address },
      })
      let body: Record<string, string>
      if (mode === "message") {
        if (!signMessage) throw new Error("This wallet can't sign messages. Use the memo transaction below.")
        const signature = await signMessage(new TextEncoder().encode(message))
        body = { wallet: address, nonce, signature: toBase64(signature) }
      } else {
        if (!signTransaction) throw new Error("This wallet can't sign transactions here")
        if (!blockhash) throw new Error("The API couldn't read a recent blockhash. Try again.")
        const tx = new Transaction({ feePayer: publicKey!, recentBlockhash: blockhash })
        tx.add(new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(message, "utf8") }))
        const signed = await signTransaction(tx)
        body = { wallet: address, nonce, transaction: toBase64(signed.serialize({ requireAllSignatures: true, verifySignatures: false })) }
      }
      const result = await adminFetch<{ ticket: string; enroll: { secret: string; uri: string } | null }>("/auth/verify", { method: "POST", body })
      setStep({ kind: "code", ticket: result.ticket, enroll: result.enroll })
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err)
      setError(/reject|declin|denied|cancel/i.test(text) ? "You declined in your wallet. Nothing was signed." : text)
    } finally {
      setBusy(false)
    }
  }

  async function submitCode() {
    if (step.kind !== "code") return
    setBusy(true)
    setError(null)
    try {
      const result = await adminFetch<{ token: string; session: { id: string; wallet: string; role: Role; expiresAt: string } }>("/auth/code", {
        method: "POST",
        body: { ticket: step.ticket, code: code.replace(/\s/g, "") },
      })
      const session: AdminSession = { ...result.session, token: result.token }
      signIn(session)
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err)
      setError(text)
      if (/start again|expired/i.test(text)) setStep({ kind: "sign" })
      setCode("")
    } finally {
      setBusy(false)
    }
  }

  const stage = !connected ? 1 : step.kind === "sign" ? 2 : 3

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[460px] flex-col justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-3">
        <Wordmark className="h-7" />
        <span className="label-caps">Admin</span>
      </div>
      <section className="plaque arch [--arch:56px]">
        <div className="plaque-inner">
          <div className="border-b border-hairline px-5 pb-4 pt-8 text-center md:px-6">
            <h1 className="font-display text-heading font-bold">Sign in to Hermes admin</h1>
            <p className="mt-1 text-small text-muted-foreground">An admin wallet, then a code from your authenticator app</p>
          </div>

          <ol className="flex flex-col">
            {(["Connect an admin wallet", "Sign in with it", "Enter your code"] as const).map((label, i) => {
              const n = i + 1
              const done = stage > n
              const active = stage === n
              return (
                <li key={label} className={cn("border-b border-hairline px-5 py-4 last:border-b-0 md:px-6", !active && !done && "opacity-60")}>
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-full border font-display text-title font-bold leading-none",
                        done ? "border-ink text-ink" : "border-gilt text-ornament"
                      )}
                    >
                      {done ? <Check className="size-3.5" aria-hidden="true" /> : ["I", "II", "III"][i]}
                    </span>
                    <span className="text-body font-semibold">{label}</span>
                    {n === 1 && connected && address && (
                      <span className="ml-auto flex items-center gap-2 text-small text-muted-foreground">
                        {shortAddress(address)}
                        <button type="button" onClick={() => disconnect()} className="text-ink underline-offset-2 hover:underline">
                          Change
                        </button>
                      </span>
                    )}
                  </div>

                  {n === 1 && active && (
                    <div className="mt-3 flex flex-col gap-2">
                      {wallets.map((w) => (
                        <button
                          key={w.adapter.name}
                          type="button"
                          onClick={() => pick(w.adapter.name)}
                          disabled={connecting}
                          className="btn-frame pill-44 w-full justify-start text-body"
                        >
                          {w.adapter.icon && <img src={w.adapter.icon} alt="" className="pill-icon" />}
                          <span>{w.adapter.name}</span>
                          {w.readyState === "Installed" && <span className="ml-auto text-small font-medium text-muted-foreground">Installed</span>}
                        </button>
                      ))}
                    </div>
                  )}

                  {n === 2 && active && (
                    <div className="mt-3">
                      <button type="button" disabled={busy} onClick={() => signWith("message")} className="btn-teal pill-44 w-full text-body">
                        {busy ? "Waiting for your wallet" : "Sign the message"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => signWith("memo")}
                        className="mt-2 w-full text-center text-small text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      >
                        A Ledger can't sign messages: sign a memo transaction instead (never sent)
                      </button>
                    </div>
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
                            First sign-in for this wallet. Scan this in an authenticator app (1Password, Google Authenticator, Authy), then enter the code it shows.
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
                        Six-digit code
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
        Signing in sends no transaction and costs nothing. Sessions last 8 hours, or an hour without use, and end when you close this tab.
      </p>
    </div>
  )
}
