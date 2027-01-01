import updates from "@/lib/android-updates.json"

/**
 * The files of an Android update, served compressed (owner's report, 1 Jan 2027: the app was slow after an update).
 * The files sit on GitHub's release storage, which sends them as they are: the app's code is 7.9 MB there and 3.3 MB
 * gzipped. The manifest (../../updates/route.ts) points the app here; this reads the file from GitHub and sends it
 * gzipped to a phone that accepts it. The app's downloader unpacks it and checks the SHA-256 the manifest names, so a
 * file changed on the way is never run. Only files a published manifest names are served.
 */

interface Asset {
  key: string
  url: string
  contentType: string
  fileExtension?: string
}

interface Entry {
  manifest?: { launchAsset: Asset; assets: Asset[] }
}

function find(key: string): Asset | null {
  for (const entry of Object.values(updates as unknown as Record<string, Entry>)) {
    const manifest = entry.manifest
    if (!manifest) continue
    for (const asset of [manifest.launchAsset, ...manifest.assets]) if (asset.key === key) return asset
  }
  return null
}

// Images and fonts are compressed already; code and JSON shrink by more than half
function compressible(asset: Asset): boolean {
  return /javascript|json|text|svg/.test(asset.contentType) || asset.fileExtension === ".bundle"
}

export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }): Promise<Response> {
  const { key } = await params
  const asset = /^[a-f0-9]{16,64}$/.test(key) ? find(key) : null
  if (!asset) return new Response("Not found", { status: 404 })

  const upstream = await fetch(asset.url, { redirect: "follow" })
  if (!upstream.ok || !upstream.body) return new Response("Update file unavailable", { status: 502 })

  const headers: Record<string, string> = {
    "content-type": asset.contentType,
    // A key names one file for good
    "cache-control": "public, max-age=31536000, immutable",
    "x-robots-tag": "noindex",
  }
  const gzip = compressible(asset) && /\bgzip\b/.test(request.headers.get("accept-encoding") ?? "")
  if (!gzip) return new Response(upstream.body, { status: 200, headers })
  // On Cloudflare's runtime a response labelled gzip is compressed on the way out (its default encodeBody: "automatic"),
  // so the body stays as read. Elsewhere it is compressed here.
  const onWorkers = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers"
  const body = onWorkers ? upstream.body : upstream.body.pipeThrough(new CompressionStream("gzip"))
  return new Response(body, {
    status: 200,
    headers: { ...headers, "content-encoding": "gzip", vary: "accept-encoding" },
  })
}
