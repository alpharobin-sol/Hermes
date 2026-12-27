// A Late Geometric amphora painted with today's routes. The pot is a turned profile, the paint a drawing from the same
// engine as the plates, and the slip shines while the clay stays dull, as fired Attic gloss does.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import * as D from '../lib/dipylon.mjs'
import { loadRoutes, readLine, pct, kind } from '../lib/data.mjs'
const $ = s => document.querySelector(s), calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const data = await loadRoutes(), routes = data.routes.sort((a, b) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1)).slice(0, 13)
$('#read').textContent = readLine(data); await document.fonts.ready
const W = 4096, H = 2300, SLIP = '#24110b', CLAYC = '#d98f55'

// Profile, foot to lip: [radius, height]. Smoothed by a spline, then measured, so paint maps by true length up the wall.
const curve = new THREE.CatmullRomCurve3([[.0, 0], [.4, 0], [.42, .07], [.35, .14], [.46, .34], [.76, .86], [.96, 1.4], [.985, 1.72], [.86, 2.06], [.55, 2.32], [.43, 2.5], [.4, 2.78], [.43, 3.12], [.5, 3.36], [.56, 3.42], [.55, 3.47], [.49, 3.46]].map(p => new THREE.Vector3(p[0], p[1], 0)), false, 'centripetal', .5)
const pts = curve.getSpacedPoints(220).map(p => new THREE.Vector2(Math.max(.0001, p.x), p.y))
const at = y => pts.findIndex(p => p.y >= y && p.x > .1) / 220 // share of the wall's length at a height
const V = y => H * (1 - at(y))
/** A band between two heights, drawn squeezed by the pot's radius there so it looks even on the wall. */
const wrap = (fn, y0, y1) => { const top = V(y1), h = V(y0) - top, r = pts[Math.round(at((y0 + y1) / 2) * 220)].x / .985, w = W * r; return `<g transform="translate(0 ${top}) scale(${1 / r} 1)">${fn(w, h)}</g>` }
const line = (y, h = 9) => `<rect y="${V(y)}" width="${W}" height="${h}" fill="${SLIP}"/>`, solid = (y0, y1) => `<rect y="${V(y1)}" width="${W}" height="${V(y0) - V(y1)}" fill="${SLIP}"/>`
const cell = W / routes.length, floor = V(1.28), s = (floor - V(1.92)) / 132
const runners = routes.map((r, i) => `<g transform="translate(${(i + .38) * cell} ${floor}) scale(${s})">${D.figure(D.runPose(i % 2 ? .24 : .31), { hat: true, wings: true, hold: [null, h => D.shield([h[0] + 9, h[1] + 2], 21, r.safety?.score ?? 0, { label: r.safety?.score ?? '–', size: 19 })] })}</g><text x="${(i + .5) * cell}" y="${floor + 62}" text-anchor="middle" font-size="42" font-weight="600" fill="${SLIP}">${pct(r.apy)}</text>`).join('')
const paint = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, sans-serif" style="--fig:${SLIP};--clay:${CLAYC}"><rect width="${W}" height="${H}" fill="${CLAYC}"/>
${solid(0, .3)}${line(.35)}${line(.39)}${wrap((w, h) => D.zigzag(w, h), .42, .66)}${line(.7)}${wrap((w, h) => D.lozenges(w, h), .74, .84)}${line(.88)}${line(.92)}${wrap((w, h) => D.zigzag(w, h), .96, 1.06)}${line(1.1, 16)}
${runners}${line(1.97, 16)}${wrap((w, h) => D.circles(w, h), 2.0, 2.12)}${line(2.16)}${line(2.2)}${solid(2.24, 2.44)}${line(2.49)}${wrap((w, h) => D.meander(w, h), 2.53, 2.8)}${line(2.83)}${wrap((w, h) => D.lozenges(w, h), 2.86, 2.96)}${line(2.99)}${wrap((w, h) => D.zigzag(w, h), 3.03, 3.13)}${line(3.16)}${solid(3.2, 3.44)}</svg>`
$('#flat').innerHTML = paint // the unrolled wall, and the whole picture where WebGL isn't there

const list = $('#routes')
list.innerHTML = routes.map((r, i) => `<li><button data-i="${i}" aria-pressed="false"><span class="s num">${r.safety?.score ?? '–'}</span><span><b>${r.name}</b><small>${r.token} · ${kind(r)}</small></span><span class="num">${pct(r.apy)}</span></button></li>`).join('')
let renderer
try { renderer = new THREE.WebGLRenderer({ canvas: $('#pot'), antialias: true, alpha: true }) } catch { document.body.classList.add('no-gl') }
let face = () => {}
if (renderer) {
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(paint); await img.decode()
  const canvas = (w = W) => Object.assign(document.createElement('canvas'), { width: w, height: H * w / W })
  const a = canvas(), g = a.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0)
  // Roughness from the paint itself: dark slip reads glossy, clay reads matt. Speckle is the grain of the fired wall.
  const b = canvas(2048), k = b.getContext('2d', { willReadFrequently: true }); k.drawImage(a, 0, 0, b.width, b.height)
  const px = k.getImageData(0, 0, b.width, b.height), d = px.data; let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let i = 0; i < d.length; i += 4) { const v = (d[i] > 120 ? 205 : 88) + (rnd() - .5) * 38; d[i] = d[i + 1] = d[i + 2] = v }
  k.putImageData(px, 0, 0)
  g.globalAlpha = .05; for (let i = 0; i < 5200; i++) { g.fillStyle = rnd() > .5 ? '#fff0d8' : '#4a1d0c'; const q = 1 + rnd() * 5; g.fillRect(rnd() * W, rnd() * H, q * 2, q) }
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t }
  const map = tex(a, true), rough = tex(b), wall = new THREE.MeshStandardMaterial({ map, roughnessMap: rough, bumpMap: rough, bumpScale: .6, side: THREE.DoubleSide })
  const geo = new THREE.LatheGeometry(pts, 160)
  const pot = new THREE.Group(); pot.add(new THREE.Mesh(geo, wall))
  const slip = new THREE.MeshStandardMaterial({ color: SLIP, roughness: .36 })
  for (const side of [1, -1]) { const h = new THREE.CatmullRomCurve3([[.4, 3.04], [.62, 3.1], [.8, 2.92], [.8, 2.56], [.7, 2.2]].map(p => new THREE.Vector3(p[0] * side, p[1], 0))); const t = new THREE.Mesh(new THREE.TubeGeometry(h, 48, .055, 14), slip); t.scale.z = 1.5; pot.add(t) }
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(24, 1, .1, 50); scene.add(pot)
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .34
  // Three lights as for a museum plate: a warm key high left, a low fill, a cool rim behind to part the wall from the dark.
  const lamp = (c, i, x, y, z) => { const l = new THREE.DirectionalLight(c, i); l.position.set(x, y, z); scene.add(l) }
  lamp('#ffe2b8', 3.1, -3.4, 4.6, 4.2); lamp('#ffc890', .55, 4, 1, 3); lamp('#9fd6d8', 2.6, 3.4, 3.2, -4)
  const sh = canvas(256); sh.height = 256; const c = sh.getContext('2d'), gr = c.createRadialGradient(128, 128, 18, 128, 128, 128); gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(.4, 'rgba(0,0,0,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gr; c.fillRect(0, 0, 256, 256)
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sh), transparent: true, depthWrite: false })); pool.rotation.x = -Math.PI / 2; pool.position.y = -.002; scene.add(pool)
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12
  const angle = i => -((i + .5) / routes.length) * Math.PI * 2 // the turn that brings runner i to the front
  let rot = angle(0) + (calm ? 0 : 2.4), goal = angle(0), vel = 0, drag = null, frame = 0
  const near = t => rot + (((t - rot) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI
  const size = () => { const e = $('#stage'), w = e.clientWidth, h = e.clientHeight; renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(w, h, false); cam.aspect = w / h; const dist = Math.max(9.4, 5.6 / cam.aspect); cam.position.set(0, 2.35, dist); cam.lookAt(0, 1.72, 0); cam.updateProjectionMatrix(); wake() }
  const mark = () => { const i = ((Math.round(-rot / (2 * Math.PI) * routes.length - .5) % routes.length) + routes.length) % routes.length; list.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-pressed', i === j)); return i }
  // Draws only while something moves. At rest the page costs nothing.
  const tick = () => { frame = 0; if (!drag) { if (goal != null) { const gap = goal - rot; rot += gap * .1; if (Math.abs(gap) < .0008) { rot = goal; goal = null } } else { rot += vel; vel *= .94; if (Math.abs(vel) < .0004) { vel = 0; settle() } } } pot.rotation.y = rot; renderer.render(scene, cam); window.frames3d = (window.frames3d || 0) + 1; mark(); if (drag || goal != null || vel) wake() }
  const wake = () => { frame ||= requestAnimationFrame(tick) }
  const settle = () => { const t = near(angle(mark())); if (Math.abs(t - rot) > .001) goal = t }
  face = i => { goal = near(angle(i)); vel = 0; if (calm) { rot = goal; goal = null } wake() }
  const st = $('#stage')
  st.addEventListener('pointerdown', e => { drag = e.clientX; goal = null; vel = 0; st.setPointerCapture(e.pointerId) })
  st.addEventListener('pointermove', e => { if (drag == null) return; vel = (e.clientX - drag) * .0075; rot += vel; drag = e.clientX; wake() })
  for (const n of ['pointerup', 'pointercancel']) st.addEventListener(n, () => { drag = null; if (calm) vel = 0; wake() })
  st.addEventListener('keydown', e => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (s) { e.preventDefault(); face((mark() + s + routes.length) % routes.length) } })
  new ResizeObserver(size).observe(st); size(); window.pot = { face, at: () => mark() }
}
list.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { face(+b.dataset.i); list.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)) } })
