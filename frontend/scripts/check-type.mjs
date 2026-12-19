// Keeps the type scale whole: fails when a component sets a text size, line height or letter spacing outside it.
// The scale lives in app/globals.css (@theme). Share images (opengraph-image, twitter-image) draw their own type.
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const ROOTS = ["app", "components", "lib"]
const SKIP_DIRS = new Set(["node_modules", ".next"])
// wallet-adapter.css is the wallet library's own stylesheet, copied only to drop its Google Fonts import: its sizes are the library's
const SKIP_FILES = /(opengraph|twitter)-image\.tsx$|wallet-adapter\.css$/
const RULES = [
  [/(?<![\w-])text-\[\d+(\.\d+)?(px|rem|em)\]/g, "a text size off the scale: use text-micro, -small, -body, -lead, -title, -heading, -display-sm, -display, -display-lg or -hero"],
  [/(?<![\w-])text-(xs|sm|base|lg|xl|[2-9]xl)(?![\w-])/g, "a Tailwind default size: use the Hermes scale"],
  [/(?<![\w-])leading-\[[^\]]+\]/g, "an arbitrary line height: each scale step carries its own"],
  [/(?<![\w-])tracking-\[[^\]]+\]/g, "an arbitrary letter spacing: use a label class or a scale step"],
  [/font-size:\s*\d/g, "a raw font-size: use a scale step"],
]

const problems = []
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(full)
      continue
    }
    if (!/\.(tsx|ts|css)$/.test(entry.name) || SKIP_FILES.test(entry.name)) continue
    const lines = readFileSync(full, "utf8").split("\n")
    lines.forEach((line, i) => {
      if (line.includes("type-scale-ok")) return
      for (const [re, why] of RULES) {
        for (const m of line.matchAll(re)) problems.push(`${full}:${i + 1}  ${m[0]}  ${why}`)
      }
    })
  }
}
ROOTS.forEach(walk)

if (problems.length) {
  console.error(problems.join("\n"))
  console.error(`\n${problems.length} type value(s) off the scale.`)
  process.exit(1)
}
console.log("Type scale: every size, line height and letter spacing is on the scale.")
