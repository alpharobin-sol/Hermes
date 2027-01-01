// Copies the files the share images read from assets/ into public/_files, so the Cloudflare build can serve them
// to its own server code (lib/asset-file.ts). Next on Node reads them from disk and needs none of this.
import { cpSync, rmSync } from "node:fs"
rmSync("public/_files", { recursive: true, force: true })
cpSync("assets", "public/_files/assets", { recursive: true })
