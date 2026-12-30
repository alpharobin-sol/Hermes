// Audits the portfolio pages: axe, sideways scroll, small targets, keyboard, reduced motion, idle cost, weight.
// AXE=<axe.min.js> node audit.mjs [shots dir]
import { createRequire } from 'module'
import fs from 'fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const axe = fs.readFileSync(process.env.AXE, 'utf8'), shots = process.argv[2]
const base = new URL('../portfolio/', import.meta.url).href
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'], proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined })
const SIZES = [[320, 568], [390, 844], [667, 375], [820, 1180], [980, 1400], [1280, 720], [1440, 900], [1920, 1080]]
const jobs = []
for (const page of ['the-race', 'amphora', 'illustration', 'icons']) for (const [w, h] of SIZES) for (const theme of page === 'the-race' ? ['aurora', 'night'] : ['']) jobs.push({ page, w, h, theme })
const out = []
const run = async j => {
  const c = await b.newContext({ viewport: { width: j.w, height: j.h }, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []
  p.on('pageerror', e => errors.push(e.message)); await p.goto(base + j.page + '/index.html'); await p.waitForTimeout(j.page === 'amphora' ? 6000 : 2500)
  if (j.theme) { await p.click(`[data-look=${j.theme}]`); await p.waitForTimeout(300) }
  const m = await p.evaluate(() => ({ sideways: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('a,button,summary')].filter(e => !e.classList.contains('skip') && !e.closest('p')).map(e => [e.textContent.trim().slice(0, 20), e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.height < 24 || r.width < 24)).map(([t, r]) => `${t} ${r.width | 0}x${r.height | 0}`) }))
  if ([390, 1440].includes(j.w)) { await p.evaluate(axe); m.axe = await p.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] })).violations.map(v => `${v.impact} ${v.id} x${v.nodes.length}: ${v.nodes[0].target} ${(v.nodes[0].any[0] || v.nodes[0].all[0] || {}).message || ''}`)) }
  if (shots) await p.screenshot({ path: `${shots}/${j.page}-${j.w}${j.theme}.png`, fullPage: j.page !== 'amphora' })
  out.push({ ...j, ...m, errors }); await c.close()
}
await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length) await run(jobs.shift()) }))
// Behaviour, with motion on.
const p = await b.newPage({ viewport: { width: 1440, height: 900 } }), t = {}
await p.goto(base + 'the-race/index.html'); await p.waitForSelector('.lane'); await p.waitForTimeout(250)
const x = () => p.$$eval('.mover', l => l.map(m => +m.style.transform.match(/[\d.]+/)[0])); const early = await x(); await p.waitForTimeout(2200); const end = await x(); await p.waitForTimeout(500)
t.runs = early.every((v, i) => v < end[i]); t.stops = JSON.stringify(end) === JSON.stringify(await x())
const apy = await p.$$eval('.lane .apy', l => l.map(e => parseFloat(e.textContent))); t.positionMatchesApy = end.every((v, i) => Math.abs(v / end[0] - apy[i] / apy[0]) < .003)
await p.keyboard.press('Tab'); t.firstStop = await p.evaluate(() => document.activeElement.textContent)
await p.focus('.lane:nth-child(1)'); await p.locator('.lane').nth(3).focus(); await p.keyboard.press('Enter'); t.enterPicks = await p.textContent('#detail h2')
await p.click('[data-order=apy]'); const sorted = await p.$$eval('.lane .apy', l => l.map(e => parseFloat(e.textContent))); t.sorts = sorted.every((v, i) => !i || v <= sorted[i - 1])
await p.close()
const off = await b.newContext({ viewport: { width: 1440, height: 900 } }), q = await off.newPage(); await q.route('https://api.hermesagg.xyz/**', r => r.abort()); await q.goto(base + 'the-race/index.html'); await q.waitForSelector('.lane'); t.offline = await q.textContent('#read'); await off.close()
const a = await b.newPage({ viewport: { width: 1000, height: 700 } }); await a.goto(base + 'amphora/index.html'); await a.waitForFunction(() => window.pot, null, { timeout: 30000 }); let was = -1; for (let i = 0; i < 24; i++) { const n = await a.evaluate(() => window.frames3d); if (n === was) break; was = n; await a.waitForTimeout(1000) }
const f0 = await a.evaluate(() => frames3d); await a.waitForTimeout(1500); t.idleFrames = await a.evaluate(() => frames3d) - f0
await a.focus('#stage'); await a.keyboard.press('ArrowRight'); await a.waitForTimeout(6000); t.arrowTurns = await a.$eval('#routes [aria-pressed=true] b', e => e.textContent) + ' (route 2 of ' + await a.$$eval('#routes li', l => l.length) + ')'
await b.close()
const bad = out.filter(o => o.sideways > 0 || o.small.length || o.errors.length || o.axe?.length)
for (const o of bad) console.log(o.page, o.w, o.theme, 'sideways', o.sideways, 'small', o.small, 'axe', o.axe, o.errors)
console.log(`${out.length} page and screen pairs, ${bad.length} with findings`); console.log(t)
