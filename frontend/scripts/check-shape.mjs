// Keeps the shapes whole: fails on a corner off the scale, or a pill sized by hand.
// The corner steps and the pill rules live in app/globals.css (@theme and .pill). Share images draw their own shapes.
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const ROOTS = ["app", "components", "lib"]
const SKIP_DIRS = new Set(["node_modules", ".next"])
// wallet-adapter.css is the wallet library's own stylesheet, copied only to drop its Google Fonts import: its corners are the library's
const SKIP_FILES = /(opengraph|twitter)-image\.tsx$|globals\.css$|wallet-adapter\.css$/
// An arch is the one curve outside the scale: a top corner of 64px or more, like the fresco's frame
const ARCH = /^rounded-t-\[(\d+)px\]$/
const STEPS = "rounded-tile, -row, -field, -inset, -card, -panel or -full"

const RULES = [
  [/(?<![\w-])rounded(-[trblse]{1,2})?-\[[^\]]+\]/g, `a corner off the scale: use ${STEPS}`, (m) => {
    const arch = m.match(ARCH)
    return !arch || Number(arch[1]) < 64
  }],
  [/(?<![\w-])rounded(-[trblse]{1,2})?-(xs|sm|md|lg|xl|[2-4]xl)(?![\w-])/g, `a Tailwind default corner: use ${STEPS}`],
  [/border-radius:\s*\d/g, "a raw border-radius: use a corner step"],
  [/borderRadius:/g, "a corner set in a style: use a corner step"],
]

// A pill takes its height and padding from its size class
const PILL = /(?<![\w-])(pill|btn-primary|btn-frame|btn-soft|eyebrow-pill)(?![\w-])/
const PILL_SIZE = /(?<![\w-])(?:[a-z0-9]+:)*(h-\S+|px-\S+|pl-\S+|pr-\S+|ps-\S+|pe-\S+|size-\S+)/g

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
      if (line.includes("shape-ok")) return
      for (const [re, why, keep = () => true] of RULES) {
        for (const m of line.matchAll(re)) if (keep(m[0])) problems.push(`${full}:${i + 1}  ${m[0]}  ${why}`)
      }
      for (const literal of line.matchAll(/"([^"]*)"|`([^`]*)`/g)) {
        const classes = literal[1] ?? literal[2]
        // A bare corner counts only in a class string, so the word in a comment passes
        for (const m of classes.matchAll(/(?<![\w-])rounded(?![\w-])/g)) problems.push(`${full}:${i + 1}  ${m[0]}  a bare corner: use ${STEPS}`)
        if (!PILL.test(classes)) continue
        for (const m of classes.matchAll(PILL_SIZE)) {
          problems.push(`${full}:${i + 1}  ${m[0]}  a pill sized by hand: use a size class (pill-20 to pill-52)`)
        }
      }
    })
  }
}
ROOTS.forEach(walk)

if (problems.length) {
  console.error(problems.join("\n"))
  console.error(`\n${problems.length} shape value(s) off the scale.`)
  process.exit(1)
}
console.log("Shapes: every corner is on the scale and every pill takes its size from its class.")
