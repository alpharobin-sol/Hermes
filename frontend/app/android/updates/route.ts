import { randomBytes } from "node:crypto"

import updates from "@/lib/android-updates.json"

/**
 * Over-the-air updates for Hermes for Android (owner's call, 14 Dec 2026), the Expo Updates protocol, version 1.
 *
 * The app (expo-updates, mobile/app.json) asks here on each launch with its runtime version, which is its app version
 * (1.0.3): an update reaches only phones whose APK has the same native code. The answer is the latest update published
 * for that runtime (lib/android-updates.json, written by mobile/scripts/publish-update.mjs and merged through a PR like
 * any change), nothing when there is none or the phone already runs it, or a directive to go back to the code the APK
 * shipped with. Each file the manifest names carries its SHA-256, which the app checks before it runs anything, so the
 * files can sit on GitHub's release storage while this manifest, on Hermes's own site, decides what runs. Nothing about
 * the phone is kept.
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

  return multipart([
    { name: "manifest", body: JSON.stringify(manifest) },
    { name: "extensions", body: JSON.stringify({ assetRequestHeaders: {} }) },
  ])
}
