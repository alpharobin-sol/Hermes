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

// A link with a question (owner's ask, 19 Dec 2026): the link's secret is locked with the answer, so the page can't
// open the link wallet until the visitor answers right. "/app/claim#q-..." carries the question in the clear and the
// secret encrypted with AES-GCM under a key drawn from the answer (PBKDF2-SHA256, 210,000 rounds, its own salt). It is
// a game for the person it's sent to, not a lock against someone who has the link: anyone with it can keep guessing.
export const QUESTION_PREFIX = "q-"
const ROUNDS = 210_000

/** Answers match without case, spaces or punctuation; a number counts to two significant figures ($11,029 = 11k) */
export function normalizeAnswer(answer: string): string {
  const text = answer.trim().toLowerCase().replace(/[$,\s]/g, "")
  const number = text.match(/^(-?\d+(?:\.\d+)?)(k|m|b)?$/)
  if (number) {
    const value = Number(number[1]) * (number[2] === "k" ? 1e3 : number[2] === "m" ? 1e6 : number[2] === "b" ? 1e9 : 1)
    return Number.isFinite(value) && value !== 0 ? `#${Number(value.toPrecision(2))}` : "#0"
  }
  return text.replace(/[^\p{L}\p{N}]/gu, "")
}

async function answerKey(answer: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(normalizeAnswer(answer)), "PBKDF2", false, ["deriveKey"])
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: ROUNDS }, base, { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ])
}

// The compact form (since 19 Dec 2026, a third the length of the first): one base64url run of
//   [2] [salt, 8 bytes] [the 32-byte seed sealed with AES-GCM, a 96-bit tag] [the question, UTF-8]
// The key is drawn afresh from a random salt for each link and seals one message only, so the nonce can be fixed at
// zero. The question is the sealed message's associated data, so it can't be swapped onto another link's lock.
const COMPACT = 2
const SALT_BYTES = 8
const SEALED_BYTES = 32 + 12
const NONCE = new Uint8Array(12)

/** The question link's secret: the plain secret locked with the answer */
export async function lockSecret(secret: string, question: string, answer: string): Promise<string> {
  const wallet = walletFromSecret(secret)
  if (!wallet) throw new Error("That isn't a link's secret.")
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const key = await answerKey(answer, salt)
  const asked = new TextEncoder().encode(question)
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: NONCE as BufferSource, additionalData: asked as BufferSource, tagLength: 96 },
      key,
      wallet.secretKey.slice(0, 32) as BufferSource
    )
  )
  const out = new Uint8Array(1 + SALT_BYTES + sealed.length + asked.length)
  out[0] = COMPACT
  out.set(salt, 1)
  out.set(sealed, 1 + SALT_BYTES)
  out.set(asked, 1 + SALT_BYTES + sealed.length)
  return QUESTION_PREFIX + toBase64Url(out)
}

export interface LockedLink {
  question: string
  /** The plain secret for a right answer, null for a wrong one */
  unlock: (answer: string) => Promise<string | null>
}

/** A question link's question and its lock, or null for something that isn't one */
export function readLocked(text: string): LockedLink | null {
  if (!text.startsWith(QUESTION_PREFIX)) return null
  try {
    const raw = bytesFromBase64Url(text.slice(QUESTION_PREFIX.length))
    if (!raw) return null
    if (raw[0] === COMPACT) {
      if (raw.length <= 1 + SALT_BYTES + SEALED_BYTES) return null
      const salt = raw.slice(1, 1 + SALT_BYTES)
      const sealed = raw.slice(1 + SALT_BYTES, 1 + SALT_BYTES + SEALED_BYTES)
      const asked = raw.slice(1 + SALT_BYTES + SEALED_BYTES)
      const question = new TextDecoder("utf-8", { fatal: true }).decode(asked)
      if (!question.trim()) return null
      return {
        question: question.slice(0, 200),
        unlock: async (answer) => {
          try {
            const key = await answerKey(answer, salt)
            const seed = new Uint8Array(
              await crypto.subtle.decrypt(
                { name: "AES-GCM", iv: NONCE as BufferSource, additionalData: asked as BufferSource, tagLength: 96 },
                key,
                sealed as BufferSource
              )
            )
            return seed.length === 32 ? PREFIX + toBase64Url(seed) : null
          } catch {
            return null
          }
        },
      }
    }
    // The first form, a JSON body: links made on 19 Dec before the compact form still open
    const body = JSON.parse(new TextDecoder().decode(raw))
    if (!body || body.v !== 1 || typeof body.q !== "string" || !body.q.trim()) return null
    const salt = bytesFromBase64Url(body.s)
    const iv = bytesFromBase64Url(body.i)
    const sealed = bytesFromBase64Url(body.c)
    if (!salt || !iv || !sealed) return null
    return {
      question: body.q.slice(0, 200),
      unlock: async (answer) => {
        try {
          const key = await answerKey(answer, salt)
          const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, sealed as BufferSource)
          const secret = new TextDecoder().decode(plain)
          return walletFromSecret(secret) ? secret : null
        } catch {
          return null
        }
      },
    }
  } catch {
    return null
  }
}

function bytesFromBase64Url(text: unknown): Uint8Array | null {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]+$/.test(text)) return null
  try {
    const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4)
    const binary = atob(padded)
    return Uint8Array.from(binary, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

// Links are written short: hermesagg.xyz/c#... The root domain sends a browser on to www, and /c to /app/claim
// (next.config.mjs); a browser keeps the part after the # through both
export const SHORT_PATH = "/c"

export function claimUrl(secret: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin.replace("://www.", "://") : "https://hermesagg.xyz"
  return `${origin}${SHORT_PATH}#${secret}`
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
  question?: string // a link with a question
  url?: string // the whole link to copy, when it isn't claimUrl(secret): a question link's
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

/** A message written for the person, safe to show as it is. Anything else is a technical error, shown in plain words. */
export class ClaimError extends Error {}

/**
 * What to show when a claim, a gift or a take-back stops: what happened, whether anything moved, and what to do. A
 * technical error (a library's, the network's) never reaches the screen; it goes to the console for whoever debugs it.
 */
export function claimErrorText(err: unknown, nothingMoved: string): string {
  if (err instanceof ClaimError) return err.message
  const text = err instanceof Error ? err.message : String(err)
  if (/declin|reject|denied|cancel/i.test(text) || (err as { code?: unknown })?.code === 4001) return `You declined in your wallet. ${nothingMoved}`
  console.error("Claim link:", err)
  if (/failed to fetch|network|load failed|timed? ?out/i.test(text)) return `Hermes couldn't be reached. Check your connection and try again. ${nothingMoved}`
  if (/blockhash/i.test(text)) return `That took too long and expired. ${nothingMoved} Try again.`
  return `Something went wrong before anything was sent. ${nothingMoved} Try again.`
}

/**
 * Sends a claim: the claimer's wallet signs first as the fee payer (it may add its own checks to the message), then
 * the link wallet signs for its tokens over that same message, then Hermes sends it and follows it to the chain. A
 * sponsored link pays its own fee, so the link wallet alone signs.
 */
export async function sendFromLink(
  connection: import("@solana/web3.js").Connection,
  transaction: import("@solana/web3.js").VersionedTransaction,
  wallet: Keypair,
  signTransaction: ((tx: import("@solana/web3.js").VersionedTransaction) => Promise<import("@solana/web3.js").VersionedTransaction>) | undefined,
  signal?: AbortSignal
): Promise<{ signature: string; failed: boolean } | null> {
  // A sponsored link pays its own claim: only the link wallet signs, so the claimer's wallet has nothing to approve
  const linkOnly =
    transaction.message.header.numRequiredSignatures === 1 && transaction.message.staticAccountKeys[0].equals(wallet.publicKey)
  if (!linkOnly && !signTransaction) throw new ClaimError("This wallet can't sign a claim here. Try Phantom or Solflare.")
  const signed = linkOnly ? transaction : await signTransaction!(transaction)
  if (signal?.aborted) return null
  signed.sign([wallet])
  const raw = signed.serialize()
  // The network's test run first, so a claim that would fail never goes out
  const test = await connection.simulateTransaction(signed, { commitment: "confirmed" })
  if (test.value.err) {
    const short = JSON.stringify(test.value.err).includes("InsufficientFunds") || (test.value.logs ?? []).some((l) => /insufficient lamports/i.test(l))
    throw new ClaimError(
      short
        ? "Your wallet needs a little SOL for the network fee. Add about 0.001 SOL, then claim again. Nothing has moved."
        : "The claim failed the network's test run. Nothing has moved. Try again shortly."
    )
  }
  const signature = bs58Signature(signed)
  await connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 })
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
  throw new ClaimError(`Hermes didn't see the claim land in time. Check it on Solscan before trying again: ${signature}`)
}

// The transaction's id: its fee payer's signature, 64 bytes in base58 (not an address, so not a PublicKey)
function bs58Signature(tx: import("@solana/web3.js").VersionedTransaction): string {
  return base58(tx.signatures[0])
}

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

function base58(bytes: Uint8Array): string {
  const digits: number[] = []
  for (const byte of bytes) {
    let carry = byte
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8
      digits[i] = carry % 58
      carry = (carry / 58) | 0
    }
    while (carry > 0) {
      digits.push(carry % 58)
      carry = (carry / 58) | 0
    }
  }
  let out = ""
  for (const byte of bytes) {
    if (byte !== 0) break
    out += "1"
  }
  for (let i = digits.length - 1; i >= 0; i--) out += ALPHABET[digits[i]]
  return out
}
