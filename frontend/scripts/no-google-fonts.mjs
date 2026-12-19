// Keeps Hermes from loading fonts from Google's servers, which would send each visitor's IP to Google (GDPR).
//
// Hermes's own fonts come from next/font, which serves them from hermesagg.xyz. One package brings its own:
// @solana-mobile/wallet-standard-mobile adds <link> tags for Inter Tight on fonts.googleapis.com when its Mobile
// Wallet Adapter screen is drawn. This script blanks that string in the installed package (run after every install,
// so Vercel's builds get it too), and the screen falls back to the fonts in its own CSS.
//
//   node scripts/no-google-fonts.mjs          patch node_modules
//   node scripts/no-google-fonts.mjs --check  also fail if a built page under .next still names Google's font hosts

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const GOOGLE = /fonts\.(googleapis|gstatic)\.com/
const MWA = "node_modules/@solana-mobile/wallet-standard-mobile/lib"
// The exact constant in the package (0.6.0). If an update changes it, the check below fails the build.
const FONTS = /const fonts = `\s*<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">[\s\S]*?`;/

function patchMwa() {
  if (!existsSync(MWA)) return
  for (const dir of readdirSync(MWA)) {
    const folder = join(MWA, dir)
    if (!statSync(folder).isDirectory()) continue
    for (const name of readdirSync(folder)) {
      if (!name.endsWith(".js")) continue
      const file = join(folder, name)
      const source = readFileSync(file, "utf8")
      if (!GOOGLE.test(source)) continue
      const patched = source.replace(FONTS, "const fonts = ``;")
      if (GOOGLE.test(patched)) {
        console.error(`no-google-fonts: ${file} still names Google's font hosts. The package changed: update FONTS.`)
        process.exit(1)
      }
      writeFileSync(file, patched)
      console.log(`no-google-fonts: removed Google Fonts from ${file}`)
    }
  }
}

function walk(dir, found) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (name === "cache") continue
    if (statSync(path).isDirectory()) walk(path, found)
    else if (/\.(js|css|html|rsc)$/.test(name) && GOOGLE.test(readFileSync(path, "utf8"))) found.push(path)
  }
}

patchMwa()

if (process.argv.includes("--check")) {
  const found = []
  for (const dir of [".next/static", ".next/server"]) if (existsSync(dir)) walk(dir, found)
  if (found.length) {
    console.error("no-google-fonts: the build loads fonts from Google's servers:")
    for (const path of found) console.error(`  ${path}`)
    process.exit(1)
  }
  console.log("no-google-fonts: the build names no Google font host")
}
