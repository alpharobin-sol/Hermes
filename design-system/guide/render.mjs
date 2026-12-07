// Prints the brand guidelines (guide.html) to a 16:9 PDF and the three announcement cards (social.html) to JPEGs, into
// frontend/assets, where the brand kit picks them up (lib/brand-kit.json, scripts/brand-kit.mjs).
//
//   PLAYWRIGHT_CORE=/abs/path/to/playwright-core node design-system/guide/render.mjs
//
// Uses playwright-core with Chromium already installed, and the frontend's sharp. Neither is a dependency of Hermes:
// this is a design tool, run by hand when the guide or a card changes.
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const FRONTEND = join(HERE, "..", "..", "frontend")
const require = createRequire(join(FRONTEND, "package.json"))
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core")
const sharp = require("sharp")

// The cards: ground, eyebrow, headline (a "|" greys what follows) and one line under it. No figures on a card.
const CARDS = [
  { v: "oxblood", tag: "A new look", title: "Hermes has a new look.", sub: "The same judgement on Solana yield, drawn cleaner." },
  { v: "ink", tag: "Compare", title: "Compare before|you deposit.", sub: "Every Solana route, scored and costed before you sign." },
  { v: "parchment", tag: "Your funds", title: "You sign.|Hermes holds nothing.", sub: "Your wallet approves every step, and funds go straight to the protocol." },
]

const SOCIAL = join(FRONTEND, "assets", "images", "kit", "social")
const GUIDE = join(FRONTEND, "assets", "kit")
mkdirSync(SOCIAL, { recursive: true })
mkdirSync(GUIDE, { recursive: true })

const browser = await chromium.launch()
try {
  // Drawn at twice the size, then brought down, so the characters in the views stay sharp
  const card = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 })
  for (const { v, tag, title, sub } of CARDS) {
    const url = new URL(pathToFileURL(join(HERE, "social.html")))
    url.search = new URLSearchParams({ v, tag, title, sub }).toString()
    await card.goto(url.href)
    await card.evaluate(() => document.fonts.ready)
    const png = await card.screenshot({ type: "png" })
    const out = join(SOCIAL, `hermes-announce-${v}.jpg`)
    await sharp(png).resize(1600, 900).jpeg({ quality: 90, mozjpeg: true }).toFile(out)
    console.log(out)
  }

  const guide = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  await guide.goto(pathToFileURL(join(HERE, "guide.html")).href)
  await guide.evaluate(() => document.fonts.ready)
  await guide.waitForLoadState("networkidle")
  const pdf = join(GUIDE, "hermes-brand-guidelines.pdf")
  await guide.pdf({ path: pdf, width: "1600px", height: "900px", printBackground: true, preferCSSPageSize: true })
  console.log(pdf)

  // A look at every page, for review (not part of the kit)
  if (process.env.GUIDE_SHOTS) {
    mkdirSync(process.env.GUIDE_SHOTS, { recursive: true })
    const pages = await guide.locator(".page").count()
    for (let i = 0; i < pages; i++) {
      await guide.locator(".page").nth(i).screenshot({ path: join(process.env.GUIDE_SHOTS, `page-${String(i + 1).padStart(2, "0")}.png`) })
    }
  }
} finally {
  await browser.close()
}
