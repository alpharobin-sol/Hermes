// Private beta gate (owner's call, 8 Dec 2026): until launch, /app and its pages open only with an access code.
// Remove before launch: this file, proxy.ts and app/access, with the API's side (backend/src/services/access.ts,
// api/access.ts). APP_ACCESS_GATE=off on Vercel turns it off without new code (Vercel applies an env change on the
// next deploy).
//
// One browser per code (11 Dec 2026, after a code opened the app twice): the first browser to enter a code claims it
// through the API, which records the claim in its database and answers with a pass signed by its own Ed25519 key.
// The cookie holds that pass, never the code. Each request to /app checks the pass's signature with the API's public
// key (fetched once and kept), its age, and that its code's hash is still in the list below, so removing a hash
// still shuts that code out on the next deploy. A code already claimed is refused, so passing it on no longer opens
// the app in a second browser.
//
// The repo is public, so it holds only a SHA-256 of each code. A code is 12 characters from 31 (about 59 bits), too
// many to guess from these hashes. APP_ACCESS_CODES adds codes without a commit (comma-separated, never in the repo):
// set it on Vercel and on Render alike, since the API checks codes too. Keep this list in step with the API's.

export const ACCESS_COOKIE = "hermes_access"
export const ACCESS_MAX_AGE = 60 * 60 * 24 * 30

// No 0, 1, I, L or O, so a code read aloud or off a phone can't be mistyped between look-alikes
const CODE = /^[2-9ABCDEFGHJKMNPQRSTUVWXYZ]{12}$/

const CODE_HASHES = new Set([
  "ef3e096fa907511490f37ce9a1c487570b6185c6d2403402c02fe5691ef66cd2",
  "a829d51fbd6c074fe3f62372d8a93148cfb10c3d0f25b54238b4de85a6de1f7c",
  "d690e6714a246f8ae2ced038caf812d82d555d301f2b53f1e6f4e07644439833",
  "845f4d40f9eaa1f87298adec6b4763323a18115ed1dfd1d4dad411662c0be895",
  "9d46a82eaa32fc4d0e8c1cf5132e649bb2e72bf0cc9f458c4af4e09a67bedbe1",
  "d320dca4dbb627024b71eb9facc3e37489970f826bc885b6a13b34cc6f698346",
  "a9f9fc404efb5c0bbe70fdf7436dc7110a2a7614f9c1cb43054a4d5a8ddad9d7",
  "614b2aeabef5d0508cd60afabf41829dbc44efe0d684a85d9527075cae73817d",
  "09c323206960a3dd6e754b2c9f794655d3fd8f711a0de54f7eb3072a8cd9077c",
  "159905ba8dc815148cdd8945197ef2496bf0ef69d4577d87c02589ae0b7d1aa3",
  "65371180df53ba31e5693da47d291b8694165e9dd0fcb0b4c848cc1d381dc37e",
  "d2a46c22bdb23f041dc7828bccab355ae3834c893ec9ad606fce5b9786989c23",
  "a32a3950bbfa6d0b89a4459f7a7f790f1c6edf85a09785e084d8528b9038bcef",
  "7300621fc6cb9d5efb07d327e2f9b8310a486d0d02e4ad756fbeb24195e4bc14",
  "7192e74d2f41fbb101b89959d5a376d6d1185ff65d8f434da78bbb76a8a1bf45",
  "9d50a2c5ea82c6c8938ceaf7ea0095b802329b5e1f61db02d3afaaca0d51e498",
  "14f1ea03b766b40bf1603af4e5cf1c51ab2b70e21d7768c95960dae0151c73b5",
  "0a0bbb4fdbc30378534eb2511637527e1790835ba036293fc4986b24664b608f",
  "428deea17ad82522aee76048aa769f9e87c371f679ae9db14a7e08d579762092",
  "0da68de48e9c5d29cbe7dc74ce7c48a32153c1c968ede424b547c34b51cb6285",
])

export function gateOn(): boolean {
  return process.env.APP_ACCESS_GATE?.trim().toLowerCase() !== "off"
}

// "hermes-aaaa bbbb cccc" and "HERMES-AAAA-BBBB-CCCC" both read as AAAABBBBCCCC (an example, not a code)
export function normalizeCode(input: string): string | null {
  let code = input.toUpperCase().replace(/[^A-Z0-9]/g, "")
  if (code.length === 18 && code.startsWith("HERMES")) code = code.slice(6)
  return CODE.test(code) ? code : null
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

function codesFromEnv(): Set<string> {
  const codes = (process.env.APP_ACCESS_CODES ?? "").split(",").map(normalizeCode)
  return new Set(codes.filter((code): code is string => code !== null))
}

export async function codeWorks(input: string | null | undefined): Promise<boolean> {
  const code = input ? normalizeCode(input) : null
  if (!code) return false
  if (codesFromEnv().has(code)) return true
  return CODE_HASHES.has(await sha256Hex(`hermes-access:${code}`))
}

// Where to go once the code works: only a page of the app, so the form can't be used to send someone elsewhere
export function safeNext(next: string | null | undefined): string {
  if (!next || next.length > 2000 || next.includes("\\") || !/^\/app(?:[/?#]|$)/.test(next)) return "/app"
  return next
}

async function hashSet(): Promise<Set<string>> {
  const extra = await Promise.all([...codesFromEnv()].map((code) => sha256Hex(`hermes-access:${code}`)))
  return new Set([...CODE_HASHES, ...extra])
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3000"
const KEY_TTL_MS = 60 * 60 * 1000

let publicKey: { key: CryptoKey; at: number } | null = null

// The API's public key, fetched once and kept for an hour. A failed fetch keeps the last key.
async function passKey(): Promise<CryptoKey | null> {
  if (publicKey && Date.now() - publicKey.at < KEY_TTL_MS) return publicKey.key
  try {
    const response = await fetch(`${API_BASE_URL}/api/access/key`, { cache: "no-store", signal: AbortSignal.timeout(5000) })
    const body = (await response.json()) as { publicKey?: unknown }
    if (!response.ok || typeof body.publicKey !== "string") throw new Error(`key ${response.status}`)
    const key = await crypto.subtle.importKey("jwk", { kty: "OKP", crv: "Ed25519", x: body.publicKey }, { name: "Ed25519" }, false, ["verify"])
    publicKey = { key, at: Date.now() }
  } catch (error) {
    console.warn(`Access key unavailable: ${error instanceof Error ? error.message : error}`)
  }
  return publicKey?.key ?? null
}

// A pass from the API: v1.<payload>.<signature>, its payload { c: the code's hash, i: issued at, n: a random part }
export async function passWorks(pass: string | null | undefined): Promise<boolean> {
  if (!pass || pass.length > 400) return false
  const [version, payload, signature] = pass.split(".")
  if (version !== "v1" || !payload || !signature) return false
  let claim: { c?: unknown; i?: unknown }
  try {
    claim = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
  } catch {
    return false
  }
  if (typeof claim.c !== "string" || typeof claim.i !== "number") return false
  const age = Date.now() - claim.i
  if (age > ACCESS_MAX_AGE * 1000 || age < -5 * 60 * 1000) return false
  if (!(await hashSet()).has(claim.c)) return false
  const key = await passKey()
  if (!key) return false
  try {
    return await crypto.subtle.verify({ name: "Ed25519" }, key, Buffer.from(signature, "base64url"), new TextEncoder().encode(payload))
  } catch {
    return false
  }
}

export type ClaimAnswer = { pass: string } | { error: "invalid" | "used" | "unavailable" }

// Claim a code for this browser through the API. A code already claimed comes back "used".
export async function claimCode(code: string): Promise<ClaimAnswer> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/access/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    })
    const body = (await response.json().catch(() => ({}))) as { pass?: unknown; error?: unknown }
    if (response.ok && typeof body.pass === "string") return { pass: body.pass }
    if (response.status === 409) return { error: "used" }
    if (response.status === 400) return { error: "invalid" }
    return { error: "unavailable" }
  } catch {
    return { error: "unavailable" }
  }
}
