import type { VersionedTransaction } from "@solana/web3.js"

// Jito's block engine, for swaps Hermes sends itself (Engine II, 7 Dec 2026).
//
// Every swap the API builds carries a small Jito tip and Jito's DontFront marker (backend/src/services/jito.ts). Sent
// here as a bundle of one (bundleOnly), the swap lands only through Jito's auction, where the marker keeps anyone from
// bundling a trade in front of it, and a swap that would fail doesn't land at all. Jito allows each address one call
// a second per region, so a region that answers 429 hands over to the next. Jito's API answers browsers directly
// (CORS open), so the signed swap goes from the browser to Jito with nothing in between.

// The DontFront marker the API puts in every swap. The same address as DONT_FRONT in the API.
export const DONT_FRONT = "jitodontfront1111111111Hermes11111111111111"

const ENGINES = process.env.NEXT_PUBLIC_JITO_BLOCK_ENGINE_URL
  ? [process.env.NEXT_PUBLIC_JITO_BLOCK_ENGINE_URL]
  : [
      "https://mainnet.block-engine.jito.wtf",
      "https://ny.mainnet.block-engine.jito.wtf",
      "https://slc.mainnet.block-engine.jito.wtf",
      "https://amsterdam.mainnet.block-engine.jito.wtf",
      "https://frankfurt.mainnet.block-engine.jito.wtf",
      "https://london.mainnet.block-engine.jito.wtf",
      "https://dublin.mainnet.block-engine.jito.wtf",
      "https://tokyo.mainnet.block-engine.jito.wtf",
      "https://singapore.mainnet.block-engine.jito.wtf",
    ]

const TIMEOUT_MS = 5_000
// The region that answered last: the next call starts there
let current = 0

// Whether a transaction carries the marker, so it goes to Jito
export function isJitoProtected(transaction: VersionedTransaction): boolean {
  return transaction.message.staticAccountKeys.some((key) => key.toBase58() === DONT_FRONT)
}

function base64(bytes: Uint8Array): string {
  let text = ""
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}

/**
 * Send a signed transaction to Jito's block engine as a bundle of one. Resolves with its signature, or throws once
 * every region refused, failed or didn't answer.
 */
// Jito read the transaction and said no (a 4xx other than 429), as opposed to not answering
export class JitoRefusal extends Error {}

export async function sendToJito(raw: Uint8Array): Promise<string> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [base64(raw), { encoding: "base64" }] })
  let last: unknown = null
  for (let tried = 0; tried < ENGINES.length; tried++) {
    const engine = ENGINES[(current + tried) % ENGINES.length]
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const response = await fetch(`${engine}/api/v1/transactions?bundleOnly=true`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: controller.signal,
      })
      const answer = await response.json().catch(() => null)
      if (response.ok && typeof answer?.result === "string") {
        current = (current + tried) % ENGINES.length
        return answer.result
      }
      const message = answer?.error?.message ?? `Jito answered ${response.status}`
      // A busy region hands over to the next. Anything else Jito refuses, every region refuses alike.
      if (response.status !== 429 && response.status < 500) {
        last = new JitoRefusal(message)
        break
      }
      last = new Error(message)
    } catch (err) {
      last = err
    } finally {
      clearTimeout(timer)
    }
  }
  throw last ?? new Error("Jito couldn't be reached")
}
