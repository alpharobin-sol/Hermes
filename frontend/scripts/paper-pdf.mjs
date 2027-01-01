// Prints each research paper on the blog to public/research/<slug>.pdf, from the page itself, so the two never differ.
// Run it again when a paper's words change, with the site running:
//   PLAYWRIGHT_CORE=<path to playwright> node scripts/paper-pdf.mjs --url http://localhost:3001
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

const at = process.argv.indexOf("--url")
const site = at > 0 ? process.argv[at + 1] : "http://localhost:3000"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? "playwright")
const papers = [...readFileSync("lib/posts.ts", "utf8").matchAll(/slug: "([^"]+)",[\s\S]*?kind: "(\w+)"/g)].filter((m) => m[2] === "Research").map((m) => m[1])

const browser = await chromium.launch()
await Promise.all(
  papers.map(async (slug) => {
    // As wide as an A4 page inside its margins, so the charts are drawn at the size they print
    const context = await browser.newContext({ viewport: { width: 680, height: 900 }, colorScheme: "light", reducedMotion: "reduce" })
    await context.addInitScript(() => localStorage.setItem("theme", "light"))
    const page = await context.newPage()
    await page.goto(`${site}/blog/${slug}`, { waitUntil: "load", timeout: 90_000 })
    await page.addStyleTag({ content: "html, body { background: #fff !important } nextjs-portal { display: none !important }" })
    await page.waitForTimeout(1500)
    const title = await page.locator("h1").innerText()
    const small = "font: 8px sans-serif; color: #6b6a66; width: 100%; padding: 0 15mm; display: flex; justify-content: space-between"
    await page.pdf({
      path: `public/research/${slug}.pdf`,
      format: "A4",
      printBackground: true,
      margin: { top: "15mm", bottom: "18mm", left: "15mm", right: "15mm" },
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: `<div style="${small}"><span>Hermes. ${title}</span><span class="pageNumber"></span></div>`,
      tagged: true,
      outline: true,
    })
    console.log(slug)
  })
)
await browser.close()
