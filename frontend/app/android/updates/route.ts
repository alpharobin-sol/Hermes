import { randomBytes } from "node:crypto"

import { after } from "next/server"

import { getFullUrl } from "@/lib/api/yield-api"
import updates from "@/lib/android-updates.json"

/**
 * Over-the-air updates for Hermes for Android (owner's call, 14 Dec 2026), the Expo Updates protocol, version 1.
 *
 * The app (expo-updates, mobile/app.json) asks here on each launch with its runtime version, which is its app version
 * (1.0.3): an update reaches only phones whose APK has the same native code. The answer is the latest update published
 * for that runtime (lib/android-updates.json, written by mobile/scripts/publish-update.mjs and merged through a PR like
 * any change), nothing when there is none or the phone already runs it, or a directive to go back to the code the APK
 * shipped with. Each file the manifest names carries its SHA-256, which the app checks before it runs anything, so the
 * files can sit on GitHub's release storage while this manifest, on Hermes's own site, decides what runs.
 *
 * Each check also counts the install (24 Dec 2026, owner's ask): the random id the app made at its first open and its
 * version go to the API, which keeps a keyed hash (backend services/android-installs.ts). Nothing goes once Analytics is
 * off in the app's Settings, which the app says in its extra params. The phone's answer never waits on it.
 */

interface Asset {
  hash: string
  key: string
  contentType: string
  fileExtension: string
  url: string
}

interface Manifest {
  id: string
  createdAt: string
  runtimeVersion: string
  launchAsset: Asset
  assets: Asset[]
  metadata: Record<string, string>
  extra: Record<string, unknown>
}

interface Entry {
  manifest?: Manifest
  // Set to the time it was asked for: phones on an update go back to the code their APK shipped with
  rollBackToEmbedded?: string
}

const PUBLISHED = updates as unknown as Record<string, Entry>

export const dynamic = "force-dynamic"

const BASE_HEADERS = {
  "expo-protocol-version": "1",
  "expo-sfv-version": "0",
  "cache-control": "private, max-age=0",
  "x-robots-tag": "noindex",
}

// No update for this phone: protocol 1 lets a 204 say so
function nothing(): Response {
  return new Response(null, { status: 204, headers: BASE_HEADERS })
}

function multipart(parts: { name: string; body: string }[]): Response {
  const boundary = `hermes-${randomBytes(12).toString("hex")}`
  const body =
    parts
      .map(
        (part) =>
          `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${part.body}\r\n`
      )
      .join("") + `--${boundary}--\r\n`
  return new Response(body, {
    status: 200,
    headers: { ...BASE_HEADERS, "content-type": `multipart/mixed; boundary=${boundary}` },
  })
}

// The app's first open, or another one, passed to the API after the answer has gone out
function countOpen(headers: Headers, version: string): void {
  const id = headers.get("eas-client-id")
  if (!id || /(^|[\s,])analytics="off"/.test(headers.get("expo-extra-params") ?? "")) return
  after(async () => {
    try {
      await fetch(getFullUrl("/api/android/opens"), {
        method: "POST",
        headers: { "content-type": "application/json", "x-hermes-client": "site" },
        body: JSON.stringify({ id, version }),
        signal: AbortSignal.timeout(10_000),
      })
    } catch {
      // The next open counts it
    }
  })
}

export function GET(request: Request): Response {
  const headers = request.headers
  const url = new URL(request.url)
  const platform = headers.get("expo-platform") ?? url.searchParams.get("platform")
  const runtime = headers.get("expo-runtime-version") ?? url.searchParams.get("runtime-version")
  if (platform !== "android" || !runtime) {
    return Response.json(
      { error: "This address serves updates to the Hermes app for Android." },
      { status: 400, headers: BASE_HEADERS }
    )
  }

  countOpen(headers, runtime)

  const entry = Object.prototype.hasOwnProperty.call(PUBLISHED, runtime) ? PUBLISHED[runtime] : undefined
  if (!entry) return nothing()

  const current = headers.get("expo-current-update-id")
  const embedded = headers.get("expo-embedded-update-id")

  if (entry.rollBackToEmbedded) {
    // Already on the APK's own code: nothing to do
    if (current && embedded && current.toLowerCase() === embedded.toLowerCase()) return nothing()
    return multipart([
      {
        name: "directive",
        body: JSON.stringify({ type: "rollBackToEmbedded", parameters: { commitTime: entry.rollBackToEmbedded } }),
      },
    ])
  }

  const manifest = entry.manifest
  if (!manifest || manifest.runtimeVersion !== runtime) return nothing()
  if (current && current.toLowerCase() === manifest.id.toLowerCase()) return nothing()

  // Each file comes through hermesagg.xyz, gzipped where that helps (../assets/[key]/route.ts): GitHub sends them as they are
  const through = (asset: Asset): Asset => ({ ...asset, url: `${url.origin}/android/assets/${asset.key}` })
  const served = { ...manifest, launchAsset: through(manifest.launchAsset), assets: manifest.assets.map(through) }

  return multipart([
    { name: "manifest", body: JSON.stringify(served) },
    { name: "extensions", body: JSON.stringify({ assetRequestHeaders: {} }) },
  ])
}
