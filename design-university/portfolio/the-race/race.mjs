import * as D from '../lib/dipylon.mjs'
import { loadRoutes, readLine, pct, kind } from '../lib/data.mjs'
import { PLATES } from '../lib/plates.mjs'
const $ = s => document.querySelector(s), calm = matchMedia('(prefers-reduced-motion: reduce)')
const state = { token: 'SOL', order: 'safety', picked: null, run: 0 }
let data

const order = () => { const l = data.routes.filter(r => r.token === state.token); const s = r => r.safety?.score ?? -1; return l.sort(state.order === 'apy' ? (a, b) => b.apy - a.apy : (a, b) => s(b) - s(a) || b.apy - a.apy) }
const FINISH = .27 // the frame each runner stops on: full stretch, both feet off the ground
const runner = (r, phase, best) => D.figure(D.runPose(phase), { hat: true, wings: true, wingFill: best ? D.MARK : D.FIG, hold: [h => D.kerykeion(h, -58, 40), h => D.shield([h[0] + 12, h[1] + 3], 24, r.safety?.score ?? 0, { label: r.safety?.score ?? '–', size: 21 })] })

/** Lays the lanes, then runs everyone to their mark at a speed set by the APY: same start, same finish time. */
function race(animate) {
  const list = order(), best = Math.max(...list.map(r => r.apy)), axis = Math.ceil(best * 100 + .001), lanes = $('#lanes')
  if (!list.some(r => r.id === state.picked)) state.picked = list[0].id
  lanes.innerHTML = list.map(r => `<li><button class="lane" data-id="${r.id}" aria-pressed="${r.id === state.picked}" aria-label="${r.name}, ${kind(r)}. ${pct(r.apy)} APY${r.apy === best ? ', the best today' : ''}. Safety Score ${r.safety?.score ?? 'not scored yet'}${r.topRated ? ', top rated' : ''}.">
    <span class="who"><b>${r.name}</b><small>${kind(r)}${r.topRated ? ' · Top rated' : ''}</small></span>
    <span class="track"><i class="ground"></i><i class="ran"></i><span class="mover"><span class="apy num${r.apy === best ? ' best' : ''}">${pct(r.apy)}</span><svg viewBox="-44 -112 104 120" aria-hidden="true"></svg></span></span></button></li>`).join('')
  $('#axis').innerHTML = Array.from({ length: axis + 1 }, (_, i) => i % (axis > 8 ? 2 : 1) ? '' : `<span style="left:${i / axis * 100}%">${i}%</span>`).join('')
  const movers = [...lanes.querySelectorAll('.lane')].map((el, i) => { const track = el.querySelector('.track').clientWidth, m = el.querySelector('.mover'), ran = el.querySelector('.ran'), svg = m.querySelector('svg'); return { r: list[i], m, ran, w: track, svg, x: list[i].apy * 100 / axis * track, step: svg.clientHeight * .95 } })
  const draw = (q, k) => { const x = q.x * k, phase = FINISH + (x - q.x) / q.step; q.ran.style.transform = `scaleX(${(x / q.w).toFixed(4)})`; q.m.style.transform = `translateX(${x.toFixed(1)}px)`; q.svg.innerHTML = runner(q.r, ((phase % 1) + 1) % 1, q.r.apy === best) }
  const id = ++state.run
  if (!animate || calm.matches) movers.forEach(q => draw(q, 1))
  else { const T = 1700, t0 = performance.now(); const tick = t => { if (id !== state.run) return; const u = Math.min(1, (t - t0) / T), k = u < .7 ? u * 1.18 : 1 - (1 - u) ** 2 * 1.933; movers.forEach(q => draw(q, Math.min(1, k))); if (u < 1) requestAnimationFrame(tick) }; movers.forEach(q => draw(q, 0)); requestAnimationFrame(tick) }
  detail()
  $('#table').innerHTML = `<caption class="sr">${state.token} routes today</caption><thead><tr><th scope="col">Route</th><th scope="col">Type</th><th scope="col">APY</th><th scope="col">Safety</th></tr></thead><tbody>${list.map(r => `<tr><th scope="row">${r.name}</th><td>${kind(r)}</td><td class="num">${pct(r.apy)}</td><td class="num">${r.safety?.score ?? 'Not scored'}</td></tr>`).join('')}</tbody>`
}

function detail() {
  const r = data.routes.find(x => x.id === state.picked), s = r.safety
  document.querySelectorAll('.lane').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === r.id))
  $('#detail').innerHTML = `<div class="d-head"><h2>Why ${r.name} scores ${s?.score ?? 'nothing yet'}</h2><p class="muted">${pct(r.apy)} APY over ${r.apyWindow}${r.reward ? `, ${pct(r.reward.apy)} of it a reward until ${new Date(r.reward.endsAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : ''}. <a href="${r.links.page}">Open its route page</a></p></div>
  <dl>${(s?.parts || []).map(p => `<div><dt>${p.label}<span class="num">${p.points}<small> of ${p.max}</small></span></dt><dd><i style="--v:${p.points / p.max}"></i>${p.detail}</dd></div>`).join('')}</dl>${s?.deductions.filter(x => x.points).map(x => `<p class="off"><b class="num">−${Math.abs(x.points)}</b> ${x.label}. ${x.detail}</p>`).join('') || ''}`
}

const press = (group, key) => document.querySelectorAll(`[data-${group}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[group] === key))
const theme = t => { document.documentElement.dataset.theme = t; press('look', t) }
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !data) return
  if (b.dataset.id) { state.picked = b.dataset.id; detail() }
  if (b.dataset.token) { state.token = b.dataset.token; press('token', state.token); race(true) }
  if (b.dataset.order) { state.order = b.dataset.order; press('order', state.order); race(false) }
  if (b.dataset.look) theme(b.dataset.look)
})
let w = innerWidth; addEventListener('resize', () => { if (innerWidth !== w && data) { w = innerWidth; race(false) } })
// Scenes for the three steps, taken from the plates' own drawings with their bands left off.
const T = (x, y, s, g, flip) => `<g transform="translate(${x} ${y}) scale(${flip ? -s : s} ${s})">${g}</g>`, H = { hat: true, wings: true }, staff = h => D.kerykeion(h, 0, 62)
$('#s1').innerHTML = [[78, .27, 60], [190, .33, 80], [302, .27, 93]].map(([x, p, v]) => T(x, 192, 1.36, D.figure(D.runPose(p), { ...H, hold: [null, h => D.shield(h, 13, v)] }))).join('')
$('#s2').innerHTML = T(160, 196, 1.62, D.figure(D.POSES.weigh, { ...H, hold: [staff, h => D.scales([h[0] + 9, h[1] + 1], 9, 23, D.wing(-6, -5, 9, -30), D.shield([0, -10], 9.5, 100))] }))
$('#s3').innerHTML = T(132, 196, 1.62, D.figure(D.POSES.present, { ...H, hold: [staff, h => D.letter([h[0] + 7, h[1] - 1], -10, 1.15)] })) + T(282, 196, 1.62, D.figure({ ...D.POSES.present, arms: [[-20, 16], [78, 22]] }), true)
const band = () => document.querySelectorAll('[data-band]').forEach(el => { const w = el.clientWidth, h = el.clientHeight; el.innerHTML = `<svg width="${w}" height="${h}" aria-hidden="true">${D[el.dataset.band](w, h)}</svg>` })
band(); addEventListener('resize', band)
data = await loadRoutes(); $('#read').textContent = readLine(data)
await document.fonts.ready; race(true)
