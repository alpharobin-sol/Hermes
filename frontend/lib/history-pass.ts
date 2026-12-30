import bs58 from "bs58"
import { getFullUrl } from "./api/yield-api"

// The pass that opens Portfolio's History for one wallet in this browser (backend/src/services/history-pass.ts),
// kept 7 days. It comes with no extra step where it can: from Sign In With Solana as the wallet connects, or from a
// Hermes transaction this browser built once it lands. Only a wallet with neither signs a short text for it.

const passKey = (address: string) => `hermes.history.${address}`
export const PASS_EVENT = "hermes:history-pass"

export function storedPass(address: string): string | null {
  try {
    const raw = localStorage.getItem(passKey(address))
    if (!raw) return null
    const { pass, expires } = JSON.parse(raw)
    return typeof pass === "string" && Date.parse(expires) > Date.now() ? pass : null
  } catch {
    return null
  }
}

export function forgetPass(address: string): void {
  try {
    localStorage.removeItem(passKey(address))
  } catch {}
}

function savePass(address: string, pass: string, expires: string): void {
  try {
    localStorage.setItem(passKey(address), JSON.stringify({ pass, expires }))
    window.dispatchEvent(new CustomEvent(PASS_EVENT, { detail: address }))
  } catch {}
}

/** Sends a signed text (Hermes's own or a Sign In With Solana message) for a pass; throws with Hermes's reason */
export async function passFromSignature(address: string, message: string, signature: Uint8Array): Promise<void> {
  const response = await fetch(getFullUrl(`/api/portfolio/${address}/history/pass`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, signature: bs58.encode(signature) }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !body?.pass) throw new Error(body?.error ?? "Hermes couldn't check the signature. Try again.")
  savePass(address, body.pass, body.expires)
}

/** The Sign In With Solana request the wallet shows as it connects */
export function signInInput() {
  return {
    domain: window.location.host,
    statement: "Sign in to Hermes. This only proves the wallet is yours: nothing moves and there's no fee.",
    issuedAt: new Date().toISOString(),
  }
}

const claiming = new Set<string>()

/** After a Hermes transaction this browser built is signed: once it lands as built, the wallet's pass comes with it */
export function claimAfterLanding(buildId: string, signature: string): void {
  if (claiming.has(buildId)) return
  claiming.add(buildId)
  void (async () => {
    for (const wait of [8_000, 20_000, 45_000, 90_000, 180_000]) {
      await new Promise((resolve) => setTimeout(resolve, wait))
      try {
        const response = await fetch(getFullUrl("/api/portfolio/history/claim"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: buildId, signature }),
        })
        if (response.status === 202) continue
        const body = await response.json().catch(() => ({}))
        if (response.ok && body?.pass) savePass(body.address, body.pass, body.expires)
        return
      } catch {}
    }
  })().finally(() => claiming.delete(buildId))
}

// While a connect-by-sign-in runs, the provider's autoConnect waits, so the wallet shows one approval, not two
let signingIn = false
export const holdAutoConnect = (hold: boolean) => {
  signingIn = hold
}
export const autoConnectAllowed = async () => !signingIn
