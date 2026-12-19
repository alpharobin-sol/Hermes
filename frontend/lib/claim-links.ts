// Claim links (backend/src/services/claim-links.ts): a position gifted through a link.
//
// The link carries a one-time wallet's key after the `#`, which a browser never sends to a server, so Hermes only ever
// sees the wallet's public address. The key is a 32-byte seed (secretOf).
// The sender's browser keeps the links it made, so it can copy them again or take back one nobody has claimed: in this
// browser only (`hermes.gifts`), never on a server.

import { Keypair, PublicKey } from "@solana/web3.js"

export const CLAIM_PATH = "/app/claim"
const STORE = "hermes.gifts"

/** A new one-time wallet for a link */
export function newLinkWallet(): Keypair {
  const seed = new Uint8Array(32)
  crypto.getRandomValues(seed)
  return Keypair.fromSeed(seed)
}

// The link's secret is the wallet's seed in base64url after "g-" ("/app/claim#g-..."). It reads as a code, never as a
// Solana address, so nobody takes it for the sender's wallet. Links made before 19 Dec 2026 carry the seed in base58
// with no prefix; they still open.
const PREFIX = "g-"

function toBase64Url(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(text)) return null
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=")
    return Uint8Array.from(binary, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

/** The link's secret: the wallet's seed */
export function secretOf(wallet: Keypair): string {
  return PREFIX + toBase64Url(wallet.secretKey.slice(0, 32))
}

/** The one-time wallet a link's secret opens, or null for something that isn't one */
export function walletFromSecret(secret: string): Keypair | null {
  const text = secret.trim()
  try {
    const seed = text.startsWith(PREFIX) ? fromBase64Url(text.slice(PREFIX.length)) : new PublicKey(text).toBytes()
    return seed && seed.length === 32 ? Keypair.fromSeed(seed) : null
  } catch {
    return null
  }
}

export function claimUrl(secret: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://www.hermesagg.xyz"
  return `${origin}${CLAIM_PATH}#${secret}`
}

export interface SentLink {
  link: string // the one-time wallet's public address
  secret: string
  routeId: string
  name: string // the route's name, e.g. Jito
  symbol: string // what it holds, e.g. JitoSOL
  amount: string
  createdAt: number
  signature: string | null
  settledAt?: number // claimed or taken back, as last read
}

export function sentLinks(): SentLink[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE) ?? "[]")
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function save(links: SentLink[]) {
  try {
    localStorage.setItem(STORE, JSON.stringify(links.slice(0, 100)))
    window.dispatchEvent(new Event("hermes-gifts"))
  } catch {
    // Storage full or blocked: the link still works, it just can't be listed here
  }
}

export function rememberLink(link: SentLink) {
  save([link, ...sentLinks().filter((l) => l.link !== link.link)])
}

export function updateLink(address: string, patch: Partial<SentLink>) {
  save(sentLinks().map((l) => (l.link === address ? { ...l, ...patch } : l)))
}

export function forgetLink(address: string) {
  save(sentLinks().filter((l) => l.link !== address))
}

/**
 * Sign a claim with the link's own key and send it, again each round until it lands or its blockhash runs out. The
 * link wallet pays the fee, so no wallet app is needed to sign. Resolves with the signature and whether it failed.
 */
export async function sendFromLink(
  connection: import("@solana/web3.js").Connection,
  transaction: import("@solana/web3.js").VersionedTransaction,
  wallet: Keypair,
  signal?: AbortSignal
): Promise<{ signature: string; failed: boolean } | null> {
  transaction.sign([wallet])
  const raw = transaction.serialize()
  // The network's test run first, so a claim that would fail never goes out
  const test = await connection.simulateTransaction(transaction, { commitment: "confirmed" })
  if (test.value.err) throw new Error("The claim failed the network's test run. Nothing has moved. Try again shortly.")
  const signature = await connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 })
  const started = Date.now()
  while (Date.now() - started < 90_000) {
    if (signal?.aborted) return null
    await new Promise((resolve) => setTimeout(resolve, 1_500))
    const { value } = await connection.getSignatureStatuses([signature]).catch(() => ({ value: [null] }))
    const status = value[0]
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
      return { signature, failed: status.err != null }
    }
    // Not seen yet: send the same bytes again, as Hermes does with every transaction it sends
    connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {})
  }
  throw new Error(`Hermes didn't see the claim land in time. Check it on Solscan before trying again: ${signature}`)
}
