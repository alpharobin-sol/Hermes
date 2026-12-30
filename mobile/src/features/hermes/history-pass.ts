import { getBase58Decoder } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useCallback } from 'react'
import { createMMKV } from 'react-native-mmkv'

import { HERMES_API } from './api'

// The pass that opens Portfolio's History for one wallet on this phone (backend/src/services/history-pass.ts), kept
// 7 days. It comes with no extra step where it can: from Sign In With Solana as the wallet connects (the same one
// approval), or from a Hermes transaction made on this phone once it lands. Only a wallet with neither signs a short
// text for it.

const storage = createMMKV({ id: 'hermes' })
const passKey = (address: string) => `history.pass.${address}`
const listeners = new Set<(address: string) => void>()

export function storedPass(address: string): string | null {
  try {
    const raw = storage.getString(passKey(address))
    if (!raw) return null
    const { pass, expires } = JSON.parse(raw)
    return typeof pass === 'string' && Date.parse(expires) > Date.now() ? pass : null
  } catch {
    return null
  }
}

export function forgetPass(address: string): void {
  storage.remove(passKey(address))
}

export function onPass(listener: (address: string) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function savePass(address: string, pass: string, expires: string): void {
  storage.set(passKey(address), JSON.stringify({ pass, expires }))
  for (const listener of listeners) listener(address)
}

/** Sends a signed text (Hermes's own or a Sign In With Solana message) for a pass; throws with Hermes's reason */
export async function passFromSignature(address: string, message: string, signature: Uint8Array): Promise<void> {
  const res = await fetch(`${HERMES_API}/api/portfolio/${address}/history/pass`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ message, signature: getBase58Decoder().decode(signature) }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.pass) throw new Error(json?.error ?? "Hermes couldn't check the signature. Try again.")
  savePass(address, json.pass, json.expires)
}

const claiming = new Set<string>()

/** After a Hermes transaction built on this phone is signed: once it lands as built, the wallet's pass comes with it */
export function claimAfterLanding(buildId: string, signature: string): void {
  if (claiming.has(buildId)) return
  claiming.add(buildId)
  void (async () => {
    for (const wait of [8_000, 20_000, 45_000, 90_000, 180_000]) {
      await new Promise((resolve) => setTimeout(resolve, wait))
      try {
        const res = await fetch(`${HERMES_API}/api/portfolio/history/claim`, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ id: buildId, signature }),
        })
        if (res.status === 202) continue
        const json = await res.json().catch(() => ({}))
        if (res.ok && json?.pass) savePass(json.address, json.pass, json.expires)
        return
      } catch {}
    }
  })().finally(() => claiming.delete(buildId))
}

const declined = (error: unknown) =>
  /reject|declin|denied|cancel/i.test(error instanceof Error ? error.message : String(error))

/**
 * Connect by signing in (Sign In With Solana through Mobile Wallet Adapter): one approval in the wallet, and the
 * signature opens History with no extra step. A wallet that can't sign in connects the usual way.
 */
export function useHermesConnect() {
  const { connect, signIn } = useMobileWallet()
  return useCallback(async () => {
    try {
      const output = await signIn({
        domain: 'hermesagg.xyz',
        statement: "Sign in to Hermes. This only proves the wallet is yours: nothing moves and there's no fee.",
        issuedAt: new Date().toISOString(),
      })
      void passFromSignature(
        output.account.address,
        new TextDecoder().decode(output.signedMessage),
        output.signature,
      ).catch(() => undefined)
      return output.account
    } catch (error) {
      if (declined(error)) throw error
      return connect()
    }
  }, [connect, signIn])
}
