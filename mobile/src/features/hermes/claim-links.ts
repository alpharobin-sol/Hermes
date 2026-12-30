import {
  createKeyPairFromPrivateKeyBytes,
  getAddressFromPublicKey,
  getBase58Encoder,
  getBase64Decoder,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getSignatureFromTransaction,
  getUtf8Decoder,
  getUtf8Encoder,
  partiallySignTransaction,
  type Base64EncodedWireTransaction,
  type Signature,
  type Transaction,
} from '@solana/kit'
import { createMMKV } from 'react-native-mmkv'

import { get, Hermes, HermesError, post } from './api'
import { errorText, isDeclined, rpc } from './solana'

// Claim links on the phone, the same links as the website's (frontend/lib/claim-links.ts, backend/src/services/
// claim-links.ts): a position gifted through a link that carries a one-time wallet's key after the `#`. The key stays on
// this phone and in the link; Hermes only ever sees the one-time wallet's public address, and builds unsigned
// transactions. A link made here opens on the website and the other way round, so every format below matches the site's.

// ——— The link's secret ———

// "g-" and the wallet's 32-byte seed in base64url. Links from before 19 Dec 2026 carry the seed in base58, no prefix.
const PREFIX = 'g-'
export const QUESTION_PREFIX = 'q-'

function toBase64Url(bytes: Uint8Array): string {
  return getBase64Decoder().decode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function bytesFromBase64Url(text: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null
  try {
    const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4)
    return new Uint8Array(getBase64Encoder().encode(padded))
  } catch {
    return null
  }
}

function seedOf(secret: string): Uint8Array<ArrayBuffer> | null {
  const text = secret.trim()
  try {
    if (text.startsWith(PREFIX)) {
      const rest = text.slice(PREFIX.length)
      if (!/^[A-Za-z0-9_-]{43}$/.test(rest)) return null
      return bytesFromBase64Url(rest)
    }
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return null
    return new Uint8Array(getBase58Encoder().encode(text))
  } catch {
    return null
  }
}

export function isPlainSecret(secret: string): boolean {
  const seed = seedOf(secret)
  return seed !== null && seed.length === 32
}

export interface LinkWallet {
  address: string
  keyPair: CryptoKeyPair
}

/** The one-time wallet a link's secret opens, or null for something that isn't one */
export async function walletFromSecret(secret: string): Promise<LinkWallet | null> {
  const seed = seedOf(secret)
  if (!seed || seed.length !== 32) return null
  try {
    const keyPair = await createKeyPairFromPrivateKeyBytes(seed)
    return { address: await getAddressFromPublicKey(keyPair.publicKey), keyPair }
  } catch {
    return null
  }
}

/** A new one-time wallet for a link, with its secret */
export async function newLinkWallet(): Promise<{ secret: string; wallet: LinkWallet }> {
  const seed = crypto.getRandomValues(new Uint8Array(32))
  const secret = PREFIX + toBase64Url(seed)
  const wallet = await walletFromSecret(secret)
  if (!wallet) throw new ClaimError('This phone could not make a link. Try again.')
  return { secret, wallet }
}

// ——— A question first ———

// Answers match without case, spaces or punctuation, and a number counts to two significant figures ($11,029 = 11k)
let notLetterOrDigit: RegExp
try {
  notLetterOrDigit = new RegExp('[^\\p{L}\\p{N}]', 'gu')
} catch {
  notLetterOrDigit = /[^a-z0-9\u00c0-\u024f]/g
}

export function normalizeAnswer(answer: string): string {
  const text = answer
    .trim()
    .toLowerCase()
    .replace(/[$,\s]/g, '')
  const number = text.match(/^(-?\d+(?:\.\d+)?)(k|m|b)?$/)
  if (number) {
    const value = Number(number[1]) * (number[2] === 'k' ? 1e3 : number[2] === 'm' ? 1e6 : number[2] === 'b' ? 1e9 : 1)
    return Number.isFinite(value) && value !== 0 ? `#${Number(value.toPrecision(2))}` : '#0'
  }
  return text.replace(notLetterOrDigit, '')
}

const ROUNDS = 210_000

async function answerKey(answer: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(getUtf8Encoder().encode(normalizeAnswer(answer))),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

// The compact form: one base64url run of [2] [salt, 8 bytes] [the seed sealed with AES-GCM, a 96-bit tag] [the
// question, UTF-8]. A fresh key per link seals one message, so the nonce is fixed at zero; the question is the sealed
// message's associated data, so it can't be moved onto another link.
const COMPACT = 2
const SALT_BYTES = 8
const SEALED_BYTES = 32 + 12
const NONCE = new Uint8Array(12)

const utf8 = (text: string) => new Uint8Array(getUtf8Encoder().encode(text))

/** The question link's secret: the plain secret locked with the answer */
export async function lockSecret(secret: string, question: string, answer: string): Promise<string> {
  const seed = seedOf(secret)
  if (!seed || seed.length !== 32) throw new ClaimError('That isn’t a link’s secret.')
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const key = await answerKey(answer, salt)
  const asked = utf8(question)
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: NONCE, additionalData: asked, tagLength: 96 }, key, seed),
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

// UTF-8 that reads back the same bytes it came from: anything else isn't a question
function strictUtf8(bytes: Uint8Array): string | null {
  const text = getUtf8Decoder().decode(bytes)
  const again = utf8(text)
  return again.length === bytes.length && again.every((b, i) => b === bytes[i]) ? text : null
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
      const question = strictUtf8(asked)
      if (!question || !question.trim()) return null
      return {
        question: question.slice(0, 200),
        unlock: async (answer) => {
          try {
            const key = await answerKey(answer, salt)
            const seed = new Uint8Array(
              await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: NONCE, additionalData: asked, tagLength: 96 },
                key,
                sealed,
              ),
            )
            return seed.length === 32 ? PREFIX + toBase64Url(seed) : null
          } catch {
            return null
          }
        },
      }
    }
    // The first form, a JSON body: links made on 19 Dec 2026 before the compact form still open
    const body = JSON.parse(getUtf8Decoder().decode(raw))
    if (!body || body.v !== 1 || typeof body.q !== 'string' || !body.q.trim()) return null
    const salt = bytesFromBase64Url(body.s)
    const iv = bytesFromBase64Url(body.i)
    const sealed = bytesFromBase64Url(body.c)
    if (!salt || !iv || !sealed) return null
    return {
      question: body.q.slice(0, 200),
      unlock: async (answer) => {
        try {
          const key = await answerKey(answer, salt)
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, sealed)
          const secret = getUtf8Decoder().decode(new Uint8Array(plain))
          return isPlainSecret(secret) ? secret : null
        } catch {
          return null
        }
      },
    }
  } catch {
    return null
  }
}

// ——— The link ———

// Written short, as the website writes them: hermesagg.xyz/c#... opens the claim page on any phone or computer
export function claimUrl(secret: string): string {
  return `https://hermesagg.xyz/c#${secret}`
}

/** The secret in whatever was pasted: the whole link, or the part after the # alone */
export function secretFromText(text: string): string | null {
  const trimmed = text.trim()
  const hash = trimmed.lastIndexOf('#')
  let part = hash >= 0 ? trimmed.slice(hash + 1) : trimmed
  try {
    part = decodeURIComponent(part)
  } catch {
    // Left as it was
  }
  part = part.trim()
  if (!part) return null
  if (part.startsWith(QUESTION_PREFIX)) return readLocked(part) ? part : null
  return isPlainSecret(part) ? part : null
}

// ——— The links this phone made ———

// Kept on this phone only (`hermes.gifts`, key included), so it can copy a link again or take back one nobody has
// claimed. Never sent anywhere. The app keeps no backup, so uninstalling deletes them.
export interface SentLink {
  link: string // the one-time wallet's public address
  secret: string
  routeId: string
  name: string
  symbol: string
  amount: string
  createdAt: number
  signature: string | null
  question?: string
  url?: string // the whole link to copy, when it isn't claimUrl(secret): a question link's
  settledAt?: number // claimed or taken back, as last read
}

const storage = createMMKV({ id: 'hermes' })
const STORE = 'hermes.gifts'
const listeners = new Set<() => void>()

export function sentLinks(): SentLink[] {
  try {
    const parsed = JSON.parse(storage.getString(STORE) ?? '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function save(links: SentLink[]) {
  storage.set(STORE, JSON.stringify(links.slice(0, 100)))
  for (const listener of listeners) listener()
}

export function onSentLinks(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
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

// ——— Hermes's API (backend/src/api/claim.ts): only the link wallet's public address is ever sent ———

export interface ClaimTerms {
  capUsd: number | null
  routes: { routeId: string; symbol: string; mint: string }[]
}

export interface GiftBuild {
  transaction: string
  routeId: string
  symbol: string
  amount: string
  value: string
  valueToken: string
  usd: number | null
  fundingSol: string
  lastValidBlockHeight: number
  usageId: string | null
}

export interface LinkHolding {
  routeId: string
  routeName: string
  symbol: string
  amount: string
  value: string
  valueToken: string
  usd: number | null
  apy: number | null
}

export interface LinkContents {
  status: 'ready' | 'empty' | 'unknown'
  sponsored?: boolean // the sender covered the claim's fee
  holdings: LinkHolding[]
}

export interface ClaimBuild {
  transaction: string
  routeId: string
  symbol: string
  amount: string
  value: string
  valueToken: string
  reclaim: boolean
  lastValidBlockHeight: number
  usageId: string | null
}

export const Claims = {
  terms: () => get<ClaimTerms>('/api/claim/terms', (json) => json.data),
  gift: (body: { sender: string; link: string; routeId: string; amount?: string; all?: boolean; sponsor?: boolean }) =>
    post<GiftBuild>('/api/claim/gift', body),
  contents: (link: string) => get<LinkContents>(`/api/claim/${link}`, (json) => json.data),
  build: (body: { link: string; recipient: string; reclaim?: boolean }) => post<ClaimBuild>('/api/claim/build', body),
}

// ——— What to show when it stops ———

/** A message written for the person, safe to show as it is */
export class ClaimError extends Error {}

/**
 * What to show when a claim, a gift or a take-back stops: what happened, whether anything moved, and what to do. A
 * technical error (a library's, the network's) never reaches the screen.
 */
export function claimErrorText(err: unknown, nothingMoved: string): string {
  if (isDeclined(err)) return `You declined in your wallet. ${nothingMoved}`
  const text = err instanceof Error ? err.message : String(err)
  if (err instanceof ClaimError) return text
  // Hermes's own refusals are written for people; a failure on its side ("Failed to build claim") is not
  if (err instanceof HermesError) {
    return /^Failed to |^Hermes answered 5/.test(text)
      ? `Hermes couldn’t get this ready just now. ${nothingMoved} Try again in a minute.`
      : text
  }
  console.warn('Claim link:', err)
  if (/network|fetch|timed? ?out/i.test(text))
    return `Hermes couldn’t be reached. Check your connection and try again. ${nothingMoved}`
  if (/blockhash/i.test(text)) return `That took too long and expired. ${nothingMoved} Try again.`
  return `Something went wrong before anything was sent. ${nothingMoved} Try again.`
}

// ——— Sending a claim ———

type SignOnly = (transaction: Transaction) => Promise<Transaction>

/**
 * Sends a claim: the claimer's wallet signs first as the fee payer (it may add its own checks to the message), then
 * the link wallet signs for its tokens over that same message, then Hermes sends it and follows it to the chain. The
 * wallet only signs here, since the link's signature must go on after it. How it ended is reported to Hermes with the
 * reason (never the wallet, the link or the signature), as every other send is.
 */
export async function sendFromLink(
  transaction: Transaction,
  link: LinkWallet,
  signTransaction: SignOnly,
  build: { usageId: string | null; routeId: string },
): Promise<{ signature: string; failed: boolean }> {
  const ended = (result: string, reason: string | null = null) =>
    Hermes.reportSend(build.usageId, { kind: 'claim', routeId: build.routeId, step: 'end', result, reason, via: 'rpc' })
  // A sponsored link pays its own claim: only the link wallet signs, so the claimer's wallet has nothing to approve
  const signers = Object.keys(transaction.signatures)
  const linkOnly = signers.length === 1 && signers[0] === link.address
  let complete: Awaited<ReturnType<typeof partiallySignTransaction>>
  try {
    const signed = linkOnly ? transaction : await signTransaction(transaction)
    complete = await partiallySignTransaction([link.keyPair], signed)
  } catch (error) {
    const declined = isDeclined(error)
    ended(declined ? 'declined' : 'sign-failed', declined ? null : errorText(error))
    throw error
  }
  const wire = getBase64EncodedWireTransaction(complete) as Base64EncodedWireTransaction
  // The network's test run first, so a claim that would fail never goes out
  const test = await rpc
    .simulateTransaction(wire, { encoding: 'base64', commitment: 'confirmed' })
    .send()
    .catch((error: unknown) => {
      ended('send-failed', errorText(error))
      throw error
    })
  if (test.value.err) {
    const logs = test.value.logs ?? []
    const refusal = JSON.stringify(test.value.err, (_, v) => (typeof v === 'bigint' ? String(v) : v))
    const short = refusal.includes('InsufficientFunds') || logs.some((l) => /insufficient lamports/i.test(l))
    ended('refused', short ? `insufficient lamports ${refusal}` : refusal)
    throw new ClaimError(
      short
        ? 'Your wallet needs a little SOL for the network fee. Add about 0.001 SOL, then claim again. Nothing has moved.'
        : 'The claim failed the network’s test run. Nothing has moved. Try again shortly.',
    )
  }
  const signature: string = getSignatureFromTransaction(complete)
  const send = () =>
    rpc
      .sendTransaction(wire, { encoding: 'base64', skipPreflight: true, maxRetries: 0n })
      .send()
      .catch(() => undefined)
  await send()
  const started = Date.now()
  while (Date.now() - started < 90_000) {
    await new Promise((resolve) => setTimeout(resolve, 1_500))
    const status = await rpc
      .getSignatureStatuses([signature as Signature])
      .send()
      .then((r) => r.value[0])
      .catch(() => null)
    if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) {
      ended(status.err != null ? 'failed' : 'landed')
      return { signature, failed: status.err != null }
    }
    // Not seen yet: the same bytes again, as Hermes does with every transaction it sends
    void send()
  }
  ended('not-landed')
  throw new ClaimError(
    `Hermes didn’t see the claim land in time. Check it on Solscan before trying again: ${signature}`,
  )
}
