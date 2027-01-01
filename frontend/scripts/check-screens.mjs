// Checks pages on every class of screen Hermes builds for (AGENTS.md, Rules: Screens), in both themes:
// a page that scrolls sideways, anything past the screen's edge, and nested corners that break outer r = inner r + gap
// (a rounded box sitting 6px or less inside a rounded box shares its centre: the outer corner is the inner one plus
// the gap; further in, each takes its own step on the radius scale). Run it against a running site:
//
//   npm run check:screens -- http://localhost:3000 / /app /docs
//   npm run check:screens -- http://localhost:3000 /admin --admin-token <token>   (a test admin session)
//   options: --only mobile,laptop  --widths 320,1440  --theme dark  --shots <dir> (a screenshot per page, screen and theme)
//
// Playwright comes from the machine (it isn't a dependency of the site): `npx playwright install chromium` if missing.

import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"

// The six classes, from the owner's breakpoint chart (15 Dec 2026), each with the real screens that fall in it,
// plus a phone in desktop mode (Chrome and Firefox lay the page out 980 wide, still a touch screen).
export const SCREENS = [
  { klass: "mobile", name: "320 iPhone SE (1st)", width: 320, height: 568, touch: true },
  { klass: "mobile", name: "375 iPhone SE", width: 375, height: 667, touch: true },
  { klass: "mobile", name: "390 iPhone 13", width: 390, height: 844, touch: true },
  { klass: "mobile", name: "430 iPhone Pro Max", width: 430, height: 932, touch: true },
  { klass: "mobile", name: "480 large phone", width: 480, height: 960, touch: true },
  { klass: "mobile-landscape", name: "667x375 iPhone SE landscape", width: 667, height: 375, touch: true },
  { klass: "mobile-landscape", name: "740x360 Galaxy landscape", width: 740, height: 360, touch: true },
  { klass: "mobile-landscape", name: "768 small tablet", width: 768, height: 1024, touch: true },
  { klass: "tablet", name: "810 iPad", width: 810, height: 1080, touch: true },
  { klass: "tablet", name: "834 iPad Pro 11", width: 834, height: 1194, touch: true },
  { klass: "tablet-landscape", name: "980 phone in desktop mode", width: 980, height: 1800, touch: true },
  { klass: "tablet-landscape", name: "1024x768 iPad landscape", width: 1024, height: 768, touch: true },
  { klass: "laptop", name: "1280 laptop", width: 1280, height: 800 },
  { klass: "laptop", name: "1366 laptop", width: 1366, height: 768 },
  { klass: "laptop", name: "1440 laptop", width: 1440, height: 900 },
  { klass: "desktop", name: "1536 desktop", width: 1536, height: 864 },
  { klass: "desktop", name: "1920 desktop", width: 1920, height: 1080 },
  { klass: "desktop", name: "2560 desktop", width: 2560, height: 1440 },
]

// Runs in the page: every pair of nested rounded shapes, every element past the edge
function audit() {
  const vw = window.innerWidth
  const px = (v) => parseFloat(v) || 0
  const alpha = (c) => {
    if (!c || c === "transparent") return 0
    const m = c.match(/rgba?\(([^)]+)\)/)
    if (!m) return 1
    const parts = m[1].split(/[ ,/]+/).filter(Boolean)
    return parts.length > 3 ? parseFloat(parts[3]) : 1
  }
  const hidden = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n)
      if (s.visibility === "hidden" || s.display === "none" || parseFloat(s.opacity) === 0) return true
      if (n.getAttribute("aria-hidden") === "true" && n.closest("[data-marquee]")) return true
    }
    return false
  }
  const label = (el) => {
    const cls = (typeof el.className === "string" ? el.className : "").split(/\s+/).filter(Boolean).slice(0, 6).join(".")
    const text = (el.innerText || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 40)
    return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${text ? ` "${text}"` : ""}`
  }
  // What a shape looks like: its fill, its border, its shadow
  const look = (el) => {
    const s = getComputedStyle(el)
    const borders = ["Top", "Right", "Bottom", "Left"].map((side) => px(s[`border${side}Width`]) > 0 && alpha(s[`border${side}Color`]) > 0)
    return {
      bg: alpha(s.backgroundColor) > 0 ? s.backgroundColor : s.backgroundImage !== "none" ? s.backgroundImage : null,
      border: borders.some(Boolean),
      sides: borders,
      shadow: s.boxShadow !== "none",
      clips: s.overflow !== "visible" || s.overflowX === "clip",
      img: el.tagName === "IMG" || el.tagName === "VIDEO" || el.tagName === "CANVAS",
      // Inside its border: a clipped child flush with this edge takes this box's own curve
      edge: Math.max(px(s.borderTopWidth), px(s.borderLeftWidth)),
    }
  }
  const radii = (el, rect) => {
    const s = getComputedStyle(el)
    const r = [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map((v) => px(v))
    const w = rect.width
    const h = rect.height
    // CSS scales every corner down when two on one side add up to more than the side
    const f = Math.min(1, w / (r[0] + r[1] || 1), w / (r[3] + r[2] || 1), h / (r[0] + r[3] || 1), h / (r[1] + r[2] || 1))
    return r.map((v) => v * f)
  }
  const shapes = []
  for (const el of document.body.querySelectorAll("*")) {
    if (el instanceof SVGElement || hidden(el)) continue
    const rect = el.getBoundingClientRect()
    if (rect.width < 4 || rect.height < 4) continue
    const l = look(el)
    const r = radii(el, rect)
    // A rounded box that clips is a shape too: what it holds shows in its curve
    const clipShape = l.clips && r.some((v) => v >= 2)
    if (!l.bg && !l.border && !l.shadow && !l.img && !clipShape) continue
    // A shape cut by clip-path (a sliding toggle's pill) draws its own curve, which the box's radius doesn't show
    if (getComputedStyle(el).clipPath !== "none") continue
    shapes.push({ el, rect, look: l, r })
  }
  const byEl = new Map(shapes.map((s) => [s.el, s]))
  const corners = []
  const NAMES = ["top left", "top right", "bottom right", "bottom left"]
  for (const inner of shapes) {
    let outer = null
    for (let n = inner.el.parentElement; n && n !== document.body; n = n.parentElement) {
      if (byEl.has(n)) {
        outer = byEl.get(n)
        break
      }
    }
    if (!outer) continue
    // An inner shape the eye can't tell from its box (the same fill, no edge) isn't a nested shape
    if (!inner.look.border && !inner.look.shadow && !inner.look.img && !inner.look.clips && inner.look.bg === outer.look.bg) continue
    const a = outer.rect
    const b = inner.rect
    const gaps = [
      [b.left - a.left, b.top - a.top],
      [a.right - b.right, b.top - a.top],
      [a.right - b.right, a.bottom - b.bottom],
      [b.left - a.left, a.bottom - b.bottom],
    ]
    for (let i = 0; i < 4; i++) {
      const [gx, gy] = gaps[i]
      if (gx < -0.5 || gy < -0.5 || gx > 6.5 || gy > 6.5 || Math.abs(gx - gy) > 2) continue
      // A corner only shows where the shape draws it: a fill, a shadow, a picture, a clip, or both of its borders
      // (a nav with a rule along its top has no bottom corners)
      const drawn = (sh) => sh.look.bg || sh.look.shadow || sh.look.img || sh.look.clips || (sh.look.sides[i] && sh.look.sides[(i + 3) % 4])
      if (!drawn(outer) || !drawn(inner)) continue
      const R = outer.r[i]
      const r = inner.r[i]
      // Two curves share a centre; a square box (a full-bleed band) has no curve to share
      if (R < 2) continue
      // A dot or a small badge on a control isn't a box in a box
      if (inner.rect.width < 12 && inner.rect.height < 12) continue
      const g = (gx + gy) / 2
      // Flush with the outer box's inside edge, and clipped: the outer box rounds the inner one itself
      if (g < outer.look.edge + 0.5 && outer.look.clips) continue
      const want = r + g
      if (Math.abs(R - want) <= Math.max(1.5, R * 0.06)) continue
      corners.push({
        outer: label(outer.el),
        inner: label(inner.el),
        corner: NAMES[i],
        outerR: Math.round(R * 10) / 10,
        innerR: Math.round(r * 10) / 10,
        gap: Math.round(g * 10) / 10,
        want: `outer ${Math.round(want * 10) / 10} or inner ${Math.max(0, Math.round((R - g) * 10) / 10)}`,
      })
    }
  }
  // Past the edge: a visible box outside the screen that no scrolling or clipping box holds
  const spill = []
  for (const el of document.body.querySelectorAll("*")) {
    if (el instanceof SVGElement && el.tagName.toLowerCase() !== "svg") continue
    const rect = el.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1 || (rect.right <= vw + 1 && rect.left >= -1)) continue
    if (hidden(el)) continue
    let held = false
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n)
      if (s.overflowX !== "visible" || s.position === "fixed") {
        held = true
        break
      }
    }
    if (held || getComputedStyle(el).position === "fixed") continue
    spill.push(`${label(el)} ${Math.round(rect.left)}..${Math.round(rect.right)}`)
  }
  return {
    overflow: Math.max(0, document.documentElement.scrollWidth - vw),
    corners,
    spill: spill.slice(0, 12),
  }
}

async function main() {
  const args = process.argv.slice(2)
  const opt = (name) => {
    const i = args.indexOf(`--${name}`)
    if (i < 0) return undefined
    const v = args[i + 1]
    args.splice(i, 2)
    return v
  }
  const token = opt("admin-token")
  const only = opt("only")?.split(",")
  const widths = opt("widths")?.split(",").map(Number)
  const themeOpt = opt("theme")
  const shots = opt("shots")
  const base = (args.shift() || "http://localhost:3000").replace(/\/$/, "")
  const paths = args.length ? args : ["/"]
  const themes = themeOpt ? [themeOpt] : ["dark", "light"]
  const screens = SCREENS.filter((s) => (!only || only.includes(s.klass)) && (!widths || widths.includes(s.width)))
  if (shots) mkdirSync(shots, { recursive: true })

  let chromium
  try {
    ;({ chromium } = createRequire(import.meta.url)("playwright"))
  } catch {
    console.error("Playwright isn't installed here: npx playwright install chromium, then npm i -D playwright (or run where it is)")
    process.exit(2)
  }
  const browser = await chromium.launch()
  const session = token && { id: "sess_check", email: "check@local", role: "owner", expiresAt: new Date(Date.now() + 3600e3).toISOString(), token }
  let problems = 0
  for (const path of paths) {
    for (const theme of themes) {
      for (const sc of screens) {
        const ctx = await browser.newContext({
          viewport: { width: sc.width, height: sc.height },
          hasTouch: !!sc.touch,
          isMobile: !!sc.touch && sc.width < 900,
          deviceScaleFactor: 1,
        })
        await ctx.addInitScript(
          ([t, s]) => {
            try {
              localStorage.setItem("theme", t)
              localStorage.setItem("hermes.onboarding", JSON.stringify({ done: [], hidden: true, welcomed: true }))
              document.cookie = `hermes_consent=4.0.${Date.now()}.banner; path=/`
              if (s) sessionStorage.setItem("hermes.admin.session", s)
            } catch {}
          },
          [theme, session ? JSON.stringify(session) : null]
        )
        const page = await ctx.newPage()
        const errors = []
        page.on("pageerror", (e) => errors.push(e.message))
        try {
          await page.goto(base + path, { waitUntil: "networkidle", timeout: 60_000 })
        } catch {
          await page.waitForTimeout(3000)
        }
        await page.waitForTimeout(600)
        const result = await page.evaluate(audit)
        if (shots) {
          const file = `${path.replace(/[^a-z0-9]+/gi, "_") || "home"}-${sc.width}x${sc.height}-${theme}.png`
          await page.screenshot({ path: join(shots, file) })
        }
        const bad = result.overflow > 0 || result.spill.length || result.corners.length || errors.length
        const tag = `${path} · ${sc.name} · ${theme === "dark" ? "dark" : "light"}`
        if (bad) {
          problems++
          console.log(`\n✗ ${tag}`)
          if (result.overflow > 0) console.log(`  scrolls sideways by ${result.overflow}px`)
          for (const s of result.spill) console.log(`  past the edge: ${s}`)
          for (const c of result.corners) console.log(`  corner (${c.corner}): ${c.outer} r${c.outerR} holds ${c.inner} r${c.innerR} ${c.gap}px in; want ${c.want}`)
          for (const e of errors) console.log(`  page error: ${e}`)
        } else {
          console.log(`✓ ${tag}`)
        }
        await ctx.close()
      }
    }
  }
  await browser.close()
  console.log(problems ? `\n${problems} page and screen pair(s) need a look.` : "\nEvery page fits every screen.")
  process.exit(problems ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
