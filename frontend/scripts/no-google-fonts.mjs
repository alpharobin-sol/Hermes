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
// Every installed copy: npm may nest another version under a package that pins it
// (@solana/wallet-adapter-react/node_modules/...)
function mwaCopies(dir = "node_modules", found = []) {
  if (!existsSync(dir)) return found
  const lib = join(dir, "@solana-mobile/wallet-standard-mobile/lib")
  if (existsSync(lib)) found.push(lib)
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue
    const pkg = join(dir, name)
    const scoped = name.startsWith("@") ? readdirSync(pkg).map((n) => join(pkg, n)) : [pkg]
    for (const p of scoped) {
      const nested = join(p, "node_modules")
      if (existsSync(nested)) mwaCopies(nested, found)
    }
  }
  return found
}
// The exact code in the package. If an update changes it, the check below fails the build.
// 0.6: a constant of <link> tags
const FONTS = /const fonts = `\s*<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">[\s\S]*?`;/
// 0.7: a stylesheet URL that loadFont() adds as a <link>. The URL goes, and loadFont() returns before adding anything.
const FONT_URL = /const FONT_STYLESHEET_URL = "https:\/\/fonts\.googleapis\.com[^"]*";/
const LOAD_FONT = /function loadFont\(\) \{/

function patchMwa() {
  for (const MWA of mwaCopies()) patchCopy(MWA)
}

function patchCopy(MWA) {
  for (const dir of readdirSync(MWA)) {
    const folder = join(MWA, dir)
    if (!statSync(folder).isDirectory()) continue
    for (const name of readdirSync(folder)) {
      if (!name.endsWith(".js")) continue
      const file = join(folder, name)
      const source = readFileSync(file, "utf8")
      if (!GOOGLE.test(source)) continue
      const patched = source
        .replace(FONTS, "const fonts = ``;")
        .replace(FONT_URL, 'const FONT_STYLESHEET_URL = "";')
        .replace(LOAD_FONT, "function loadFont() {\n\treturn;")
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
