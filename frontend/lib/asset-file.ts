import { readFile } from "node:fs/promises"
import { join } from "node:path"

// Reads a file the share images draw with (fonts, images, the wordmark), given from the frontend's root.
// Under Node it is on disk. On Cloudflare there is no disk: the build copies these files into public/_files
// (scripts/server-files.mjs) and they are read from the Worker's static assets.
const WORKERS = "cloudflare:workers"

type Assets = { fetch(input: string): Promise<Response> }

export async function readAsset(path: string): Promise<Buffer> {
  try {
    // Scoped to the two folders, so Next's file tracing doesn't pull in the whole project
    return path.startsWith("public/")
      ? await readFile(join(process.cwd(), "public", path.slice("public/".length)))
      : await readFile(join(process.cwd(), "assets", path.replace(/^assets\//, "")))
  } catch (diskError) {
    let assets: Assets | undefined
    try {
      const mod = (await import(/* @vite-ignore */ /* webpackIgnore: true */ WORKERS)) as { env?: { ASSETS?: Assets } }
      assets = mod.env?.ASSETS
    } catch {}
    if (!assets) throw diskError
    const served = path.startsWith("public/") ? path.slice("public".length) : `/_files/${path}`
    const res = await assets.fetch(`https://assets.local${served}`)
    if (!res.ok) throw new Error(`Missing asset ${path}`)
    return Buffer.from(await res.arrayBuffer())
  }
}
