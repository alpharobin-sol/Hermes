// Keeps the design system and the site in step. design-system/tokens.json is the record of every token:
//   node scripts/tokens.mjs          checks that tokens.css is what tokens.json makes, that app/globals.css carries
//                                    the same colours, shadows, corners and type, and that every transition runs
//                                    on a motion token (150, 200 or 250ms, all under 300)
//   node scripts/tokens.mjs --write  rewrites the generated part of design-system/tokens.css from tokens.json, and
//                                    copies the tokens to the brand kit, the logo SVGs to frontend/public/brand and
//                                    Tala's files to frontend/public/brand/mascot
// Change a value in globals.css first, then in tokens.json, then run --write (AGENTS.md, Brand).
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), "..")
const DS = join(FRONTEND, "..", "design-system")
const tokens = JSON.parse(readFileSync(join(DS, "tokens.json"), "utf8"))
const globals = readFileSync(join(FRONTEND, "app", "globals.css"), "utf8")
const START = "/* tokens:start: generated from tokens.json by frontend/scripts/tokens.mjs --write. Edit tokens.json, not this. */"
const END = "/* tokens:end */"

// A themed value is { light, dark }. "{ink}" points at another token.
const themed = (v) => v && typeof v === "object"
const css = (v) => String(v).replace(/^\{([\w-]+)\}$/, "var(--$1)")
const px = (v) => (String(v).endsWith("rem") ? `${parseFloat(v) * 16}px` : String(v))
const norm = (v) => css(v).replace(/\s+/g, " ").replace(/\s*\/\*.*?\*\/\s*/g, "").trim().toLowerCase()

function generate() {
  const out = [START]
  const theme = (id) => {
    const lines = []
    for (const t of tokens.color.tokens) lines.push(`  --${t.name}: ${css(themed(t.value) ? t.value[id] : t.value)};`)
    for (const t of tokens.shadow.tokens) if (themed(t.value)) lines.push(`  --${t.name}: ${t.value[id]};`)
    return lines
  }
  out.push(':root, [data-theme="dark"] {', ...theme("dark"), "}")
  out.push('[data-theme="light"] {', ...theme("light"), "}")
  out.push(":root {")
  for (const t of tokens.spacing.tokens) out.push(`  --${t.name}: ${t.value};`)
  for (const t of tokens.radius.tokens) if (/^\d/.test(t.value)) out.push(`  --${t.name}: ${t.value};`)
  for (const t of tokens.shadow.tokens) if (!themed(t.value)) out.push(`  --${t.name}: ${t.value};`)
  for (const t of tokens.motion.tokens) out.push(`  --${t.name}: ${t.value};`)
  out.push(`  --font-display: ${tokens.type.families.display};`, `  --font-sans: ${tokens.type.families.sans};`, "}")
  out.push(":root {")
  for (const s of tokens.type.scale) {
    out.push(`  --text-${s.name}: ${s.fontSize};`, `  --text-${s.name}--line-height: ${s.lineHeight};`, `  --text-${s.name}--letter-spacing: ${s.letterSpacing};`)
  }
  out.push("}")
  for (const s of tokens.type.scale) {
    out.push(`.text-${s.name} {`, `  font-size: var(--text-${s.name});`, `  line-height: var(--text-${s.name}--line-height);`, `  letter-spacing: var(--text-${s.name}--letter-spacing);`, "}")
  }
  out.push(END)
  return out.join("\n")
}

const cssPath = join(DS, "tokens.css")
const current = readFileSync(cssPath, "utf8")
const at = current.indexOf(START)
const end = current.indexOf(END)

// The brand page (/brand) and its kit read a copy inside frontend, which Vercel builds on its own
const KIT = join(FRONTEND, "public", "brand", "kit")
const copies = [
  [join(DS, "tokens.json"), join(KIT, "hermes-tokens.json")],
  [cssPath, join(KIT, "hermes-tokens.css")],
]
// The logo's SVG masters live in design-system/assets/Logos; the site serves copies from public/brand
const LOGOS = join(DS, "assets", "Logos")
for (const name of readdirSync(LOGOS).filter((n) => n.endsWith(".svg"))) {
  copies.push([join(LOGOS, name), join(FRONTEND, "public", "brand", name)])
}
// Tala's renders, flat masters and states live in design-system/assets/Mascot; the brand page and its kit serve
// copies from public/brand/mascot
const MASCOT = join(DS, "assets", "Mascot")
for (const name of readdirSync(MASCOT).filter((n) => /\.(svg|png|jpg)$/.test(n))) {
  copies.push([join(MASCOT, name), join(FRONTEND, "public", "brand", "mascot", name)])
}

if (process.argv.includes("--write")) {
  const head = "/* Hermes design tokens, for the brand book and the component cards. The site's own values live in frontend/app/globals.css. */\n\n"
  const tail = at >= 0 ? current.slice(end + END.length) : `\n${current.slice(current.search(/^\.headline\b/m))}`
  writeFileSync(cssPath, `${at >= 0 ? current.slice(0, at) : head}${generate()}${tail}`)
  for (const [from, to] of copies) {
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to)
  }
  console.log("Wrote design-system/tokens.css from tokens.json, the brand kit's copies, the logo SVGs and Tala's files.")
  process.exit(0)
}

const problems = []
if (at < 0 || end < 0 || current.slice(at, end + END.length) !== generate()) {
  problems.push("design-system/tokens.css is out of step with tokens.json: run `npm run tokens` in frontend")
}
for (const [from, to] of copies) {
  if (!existsSync(to) || !readFileSync(to).equals(readFileSync(from))) {
    problems.push(`${to.slice(FRONTEND.length + 1)} is out of step with design-system: run \`npm run tokens\` in frontend`)
  }
}

// The site's values, block by block
const vars = (text) => Object.fromEntries([...text.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]))
const block = (re) => vars(globals.match(re)?.[1] ?? "")
const aurora = block(/(?:^|\n):root\s*\{([^}]*)\}/)
const night = block(/\n\.dark\s*\{([^}]*)\}/)
const theme = Object.assign({}, ...[...globals.matchAll(/@theme(?: inline)?\s*\{([^}]*)\}/g)].map((m) => vars(m[1])))
// "{ink}" in tokens.json points at another token: compare what it resolves to
const resolve = (v, id) => {
  const ref = String(v).match(/^\{([\w-]+)\}$/)
  if (!ref) return v
  const t = tokens.color.tokens.find((t) => t.name === ref[1])
  return resolve(themed(t.value) ? t.value[id] : t.value, id)
}
const siteValue = (v, site) => {
  const ref = String(v).match(/^var\(--([\w-]+)\)$/)
  return ref && site[ref[1]] ? siteValue(site[ref[1]], site) : v
}

const same = (a, b) => norm(a) === norm(b)
const named = new Set()
for (const t of tokens.color.tokens) {
  named.add(t.name)
  for (const [id, site] of [["light", aurora], ["dark", night]]) {
    const want = resolve(themed(t.value) ? t.value[id] : t.value, id)
    if (!(t.name in site)) problems.push(`colour ${t.name}: in tokens.json, missing from globals.css (${id === "dark" ? ".dark" : ":root"})`)
    else if (!same(want, siteValue(site[t.name], site))) problems.push(`colour ${t.name} (${id}): tokens.json ${want}, globals.css ${site[t.name]}`)
  }
}
for (const t of tokens.shadow.tokens) {
  if (themed(t.value)) {
    // A card's own shadow is themed: globals.css keeps it as --card-shadow and maps shadow-card to it
    named.add("card-shadow")
    for (const [id, site] of [["light", aurora], ["dark", night]]) {
      if (!same(t.value[id], site["card-shadow"] ?? "")) problems.push(`${t.name} (${id}): tokens.json ${t.value[id]}, globals.css ${site["card-shadow"]}`)
    }
  } else if (!same(t.value, theme[t.name] ?? "")) {
    problems.push(`${t.name}: tokens.json ${t.value}, globals.css ${theme[t.name] ?? "missing"}`)
  }
}
for (const site of [aurora, night]) {
  for (const k of Object.keys(site)) if (!named.has(k)) problems.push(`globals.css --${k} has no token in tokens.json`)
}
for (const k of Object.keys(theme).filter((k) => k.startsWith("shadow-") && k !== "shadow-card")) {
  if (!tokens.shadow.tokens.some((t) => t.name === k)) problems.push(`globals.css --${k} has no token in tokens.json`)
}
for (const t of tokens.radius.tokens.filter((t) => t.name.startsWith("radius-"))) {
  if (px(theme[t.name] ?? "") !== t.value) problems.push(`${t.name}: tokens.json ${t.value}, globals.css ${theme[t.name] ?? "missing"}`)
}
for (const k of Object.keys(theme).filter((k) => k.startsWith("radius-") && !k.endsWith("*"))) {
  if (!tokens.radius.tokens.some((t) => t.name === k)) problems.push(`globals.css --${k} has no token in tokens.json`)
}
for (const s of tokens.type.scale) {
  for (const [key, suffix] of [["fontSize", ""], ["lineHeight", "--line-height"], ["letterSpacing", "--letter-spacing"]]) {
    const site = theme[`text-${s.name}${suffix}`]
    if (px(site ?? "") !== s[key]) problems.push(`text-${s.name}${suffix}: tokens.json ${s[key]}, globals.css ${site ?? "missing"}`)
  }
}

// Motion: every duration is a motion token, and every animation that someone waits on stays under 300ms
const durations = new Set(tokens.motion.tokens.filter((t) => t.value.endsWith("ms")).map((t) => parseInt(t.value)))
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!["node_modules", ".next"].includes(entry.name)) walk(full)
      continue
    }
    if (!/\.(tsx|ts|css)$/.test(entry.name)) continue
    readFileSync(full, "utf8").split("\n").forEach((line, i) => {
      if (line.includes("motion-ok")) return
      for (const m of line.matchAll(/(?<![\w-])duration-(\d+)(?![\w-])/g)) {
        if (!durations.has(Number(m[1]))) problems.push(`${full.slice(FRONTEND.length + 1)}:${i + 1}  duration-${m[1]}: use a motion token (duration-150, -200 or -250)`)
      }
      for (const m of line.matchAll(/(?:transition|animation)-duration:\s*(\d+)ms/g)) {
        if (Number(m[1]) >= 300) problems.push(`${full.slice(FRONTEND.length + 1)}:${i + 1}  ${m[0]}: every UI animation runs under 300ms`)
      }
    })
  }
}
for (const root of ["app", "components", "lib"]) walk(join(FRONTEND, root))

// A shadow comes from the five elevation tokens; a ring (0 0 0 Npx) draws a line and may stay
for (const root of ["app", "components"]) {
  ;(function scan(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!["node_modules", ".next"].includes(entry.name)) scan(full)
        continue
      }
      if (!/\.tsx?$/.test(entry.name) || /(opengraph|twitter)-image\.tsx$/.test(entry.name)) continue
      readFileSync(full, "utf8").split("\n").forEach((line, i) => {
        for (const m of line.matchAll(/(?<![\w-])shadow-\[([^\]]+)\]/g)) {
          if (!m[1].startsWith("0_0_0_")) problems.push(`${full.slice(FRONTEND.length + 1)}:${i + 1}  ${m[0]}: use shadow-card, -raised, -plaque, -menu, -dialog or -sheet`)
        }
      })
    }
  })(join(FRONTEND, root))
}

if (problems.length) {
  console.error(problems.join("\n"))
  console.error(`\n${problems.length} token problem(s).`)
  process.exit(1)
}
console.log("Tokens: tokens.css, tokens.json and globals.css agree, the logo SVGs and Tala's files match the design system, every shadow is a token and every transition runs on one.")
