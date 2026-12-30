// Measures live sites: type, colour, shape, layout, motion, accessibility hints, weight.
// node inspect-site.mjs <shots dir> <out.json> name=url [name=url ...]
import { createRequire } from 'module'
import fs from 'fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const [shots, out, ...sites] = process.argv.slice(2)
fs.mkdirSync(shots, { recursive: true })
const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined })
const measure = () => {
  const vis = e => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && +s.opacity > 0.05 }
  const tally = m => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 10)
  const all = [...document.querySelectorAll('body *')].filter(vis)
  const sizes = {}, fams = {}, weights = {}, cols = {}, bgs = {}, radii = {}, dur = {}, ease = {}, maxw = {}
  let shadows = 0, blurs = 0, grads = 0
  for (const e of all) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect()
    const chars = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('').length
    if (chars) { const add = (m, k) => m[k] = (m[k] || 0) + chars
      add(sizes, parseFloat(s.fontSize)); add(fams, s.fontFamily.split(',')[0].replace(/["']/g, '')); add(weights, s.fontWeight); add(cols, s.color)
      if (e.tagName === 'P' && chars > 80) { const k = Math.round(r.width / 20) * 20; maxw[k] = (maxw[k] || 0) + 1 } }
    if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') bgs[s.backgroundColor] = Math.round((bgs[s.backgroundColor] || 0) + r.width * r.height / 1000)
    if (s.borderTopLeftRadius !== '0px') radii[s.borderTopLeftRadius] = (radii[s.borderTopLeftRadius] || 0) + 1
    if (s.boxShadow !== 'none') shadows++
    if (s.backdropFilter && s.backdropFilter !== 'none') blurs++
    if (s.backgroundImage.includes('gradient')) grads++
    if (s.transitionDuration !== '0s') { for (const d of s.transitionDuration.split(', ')) dur[d] = (dur[d] || 0) + 1; ease[s.transitionTimingFunction.slice(0, 60)] = (ease[s.transitionTimingFunction.slice(0, 60)] || 0) + 1 }
  }
  const h = [...document.querySelectorAll('h1,h2')].filter(vis).slice(0, 8).map(e => { const s = getComputedStyle(e); return { tag: e.tagName, text: e.innerText.replace(/\s+/g, ' ').slice(0, 90), size: s.fontSize, lh: s.lineHeight, ls: s.letterSpacing, w: s.fontWeight, fam: s.fontFamily.split(',')[0].replace(/["']/g, '') } })
  const imgs = [...document.images]
  return { title: document.title, description: document.querySelector('meta[name=description]')?.content?.slice(0, 200), elements: all.length, pageHeight: document.documentElement.scrollHeight, sideways: document.documentElement.scrollWidth > innerWidth + 1,
    headings: h, sizes: tally(sizes), sizeCount: Object.keys(sizes).length, families: tally(fams), weights: tally(weights), colors: tally(cols), backgrounds: tally(bgs), radii: tally(radii), shadows, blurs, gradients: grads, transitions: tally(dur), easings: tally(ease).slice(0, 5), paragraphWidths: tally(maxw).slice(0, 4),
    canvas: document.querySelectorAll('canvas').length, video: document.querySelectorAll('video').length, svg: document.querySelectorAll('svg').length, images: imgs.length, missingAlt: imgs.filter(i => !i.hasAttribute('alt')).length, h1: document.querySelectorAll('h1').length, lang: document.documentElement.lang, landmarks: ['header', 'nav', 'main', 'footer'].filter(t => document.querySelector(t)), skipLink: !!([...document.querySelectorAll('a[href^="#"]')].slice(0, 4).find(a => /skip/i.test(a.textContent))),
    running: document.getAnimations().filter(a => a.playState === 'running').length }
}
const results = {}
const one = async arg => {
  const i = arg.indexOf('='), name = arg.slice(0, i), url = arg.slice(i + 1), rec = { url, readAt: new Date().toISOString() }
  try {
    for (const [view, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
      const ctx = await browser.newContext({ viewport: { width, height }, isMobile: view === 'mobile', hasTouch: view === 'mobile' })
      const page = await ctx.newPage(); let bytes = 0, requests = 0
      page.on('response', r => { requests++; r.request().sizes().then(s => bytes += s.responseBodySize).catch(() => {}) })
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 }); await page.waitForTimeout(4500)
      await page.screenshot({ path: `${shots}/${name}-${view}.jpg`, type: 'jpeg', quality: 70 })
      const m = await page.evaluate(measure)
      if (view === 'desktop') { Object.assign(rec, m, { status: res.status(), requests, kb: Math.round(bytes / 1024) })
        await page.mouse.wheel(0, 1100); await page.waitForTimeout(900); await page.screenshot({ path: `${shots}/${name}-scroll.jpg`, type: 'jpeg', quality: 60 })
        await page.emulateMedia({ reducedMotion: 'reduce' }); await page.waitForTimeout(300)
        rec.runningReduced = await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length)
      } else rec.mobile = { sideways: m.sideways, headings: m.headings.slice(0, 2), pageHeight: m.pageHeight, sizes: m.sizes.slice(0, 5) }
      await ctx.close()
    }
  } catch (e) { rec.error = String(e.message).split('\n')[0] }
  results[name] = rec
}
const queue = [...sites]
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await one(queue.shift()) }))
await browser.close()
fs.writeFileSync(out, JSON.stringify(results, null, 1))
for (const [n, r] of Object.entries(results)) console.log(n, r.error || `${r.status} ${r.title} | sizes ${r.sizeCount} | ${r.families.slice(0, 3).map(f => f[0])} | ${r.headings[0]?.size}/${r.headings[0]?.lh} ${r.headings[0]?.ls} w${r.headings[0]?.w} | ${r.kb}KB`)
