// Dipylon: a drawing engine in the Geometric style of Attic vase painting (8th century BC). Every figure is built
// from a triangle torso, tapered limbs and a profile head, so one function draws any pose and any running frame.
// Units: a standing figure is about 100 tall, its feet at y = 0, y pointing down. Colours come from CSS variables:
// --fig (the slip), --clay (the ground, used for incised lines), --mark (one accent, only where it carries meaning).

const R = Math.PI / 180
const f = n => +n.toFixed(2)
const add = (p, a, l) => [p[0] + Math.sin(a * R) * l, p[1] + Math.cos(a * R) * l] // 0 = straight down, + = forward
const FIG = 'var(--fig)', CLAY = 'var(--clay)', MARK = 'var(--mark)'

/** A tapered limb: width at each end and a bulge in between, like a brush pressed down and lifted. */
export function limb(p, q, w0, wm, w1, fill = FIG, at = 0.35) {
  const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l
  const m = [p[0] + dx * at, p[1] + dy * at], pt = (c, w) => `${f(c[0] + nx * w)} ${f(c[1] + ny * w)}`
  return `<path fill="${fill}" d="M${pt(p, w0)}Q${pt(m, wm)} ${pt(q, w1)}A${f(w1)} ${f(w1)} 0 0 0 ${pt(q, -w1)}Q${pt(m, -wm)} ${pt(p, -w0)}A${f(w0)} ${f(w0)} 0 0 0 ${pt(p, w0)}Z"/>`
}

/** Three feathers, long to short: the Hermes sandal and hat wing. Drawn fresh, never the logo resized. */
export function wing(x, y, size, angle, fill = FIG) {
  const feather = (len, w, a) => `<path transform="rotate(${a})" d="M0 0C${f(len * .25)} ${-w} ${f(len * .75)} ${-w} ${len} ${f(-w * .25)}C${f(len * .8)} ${f(w * .75)} ${f(len * .3)} ${f(w * .8)} 0 0Z"/>`
  return `<g fill="${fill}" transform="translate(${f(x)} ${f(y)}) rotate(${f(angle)}) scale(${f(size / 10)})">${feather(15, 2.5, 0)}${feather(12, 2.3, 24)}${feather(8.5, 2, 48)}</g>`
}

/** The herald's staff: a rod under a ring and an open crescent, the early Greek form with no snakes modelled. */
export function kerykeion(p, angle, len = 46, fill = FIG) {
  return `<g transform="translate(${f(p[0])} ${f(p[1])}) rotate(${f(angle)})" fill="none" stroke="${fill}" stroke-width="1.7" stroke-linecap="round"><path d="M0 ${f(len * .42)}V${f(-len * .58)}"/><circle cx="0" cy="${f(-len * .58 - 4.4)}" r="4.2"/><path d="M-4 ${f(-len * .58 - 15)}A4.6 4.6 0 1 0 4 ${f(-len * .58 - 15)}"/></g>`
}

/** A folded letter with its seal. */
export function letter(p, angle = 0, s = 1, seal = CLAY) {
  return `<g transform="translate(${f(p[0])} ${f(p[1])}) rotate(${angle}) scale(${s})"><path fill="${FIG}" d="M-8 -5.5H8V5.5H-8Z"/><path d="M-7 -4.6L0 1.2L7 -4.6" fill="none" stroke="${CLAY}" stroke-width="1"/><circle cy="1.6" r="1.8" fill="${seal}"/></g>`
}

/** A round shield whose ring is a gauge: the arc is value / 100 of the circle, from the top, clockwise. */
export function shield(p, r, value, { fill = FIG, ring = CLAY, solid = true, label, size = 11.5 } = {}) {
  const c = 2 * Math.PI * (r - 2.6)
  return `<g transform="translate(${f(p[0])} ${f(p[1])})"><circle r="${r}" fill="${fill}"/><circle r="${r - 2.6}" fill="none" stroke="${ring}" stroke-width="1.8" opacity=".28"/><circle r="${r - 2.6}" fill="none" stroke="${ring}" stroke-width="2.4" stroke-dasharray="${f(c * value / 100)} ${f(c)}" transform="rotate(-90)"/>${label != null ? `<text y="${f(size * .36)}" text-anchor="middle" font-size="${size}" font-weight="600" fill="${ring}" style="font-variant-numeric:tabular-nums">${label}</text>` : solid ? `<circle r="${f(r * .28)}" fill="${ring}"/>` : ''}</g>`
}

const head = (n, tilt, o) => {
  // Profile facing right: a round skull, a wedge nose and a pointed beard, one reserved eye.
  const hat = o.hat ? `<path d="M-13 -3.2C-8 -6 8 -6.6 14.5 -3.8C10 -1.9 -7 -1 -13 -3.2Z"/><path d="M-6.4 -4.4C-5.6 -12.6 5 -13 6 -4.8Z"/>` : ''
  return `<g transform="translate(${f(n[0])} ${f(n[1])}) rotate(${f(tilt)})"><g fill="${FIG}"><path d="M-2 3.5L-1.8 -2H2L2.4 3.5Z"/><circle cx="0" cy="-5" r="5"/><path d="M3.2 -8L8 -4.4L4.4 -2.8Z"/><path d="M1 -1.6L6.6 2.8L-1.4 .2Z"/><g transform="translate(0 -4.4)">${hat}</g></g>${o.hat ? wing(-3.5, -11.5, 9, -150, o.wingFill || FIG) : ''}<circle cx="1.9" cy="-5.4" r="1.35" fill="${CLAY}"/></g>`
}

const leg = (hip, thigh, flex, o) => {
  const knee = add(hip, thigh, 23), shin = thigh - flex, ankle = add(knee, shin, 23), toe = add(ankle, shin + (o.foot ?? 82), 9.5)
  return limb(hip, knee, 3.1, 7.4, 2.1) + limb(knee, ankle, 2.1, 5, 1.25) + limb(add(ankle, shin + 82, -2), toe, 1.7, 2, .6) + (o.wings ? wing(ankle[0] - .6, ankle[1] - 1, 8.5, 180 - shin * .7, o.wingFill || FIG) : '')
}

const arm = (sh, upper, bend) => {
  const el = add(sh, upper, 16), hand = add(el, upper + bend, 16)
  return { svg: limb(sh, el, 2.4, 3.1, 1.5) + limb(el, hand, 1.5, 2.3, 1), hand }
}

/** pose: lean, bob, legs [[thigh, flex], [thigh, flex]], arms [[upper, bend], [upper, bend]]; hold: a drawing per hand. */
export function figure(pose, o = {}) {
  const lean = pose.lean || 0, hip = [0, -47 + (pose.bob || 0)], chest = add(hip, 180 - lean, 33), perp = [Math.cos(lean * R), Math.sin(lean * R)]
  const sh = s => [chest[0] + perp[0] * s, chest[1] + perp[1] * s], [L, Rr] = [sh(-11.5), sh(11.5)]
  const back = arm(L, ...pose.arms[0]), front = arm(Rr, ...pose.arms[1])
  const torso = `<path fill="${FIG}" d="M${f(L[0] - 2)} ${f(L[1] - 1.4)}Q${f(chest[0])} ${f(chest[1] - 3)} ${f(Rr[0] + 2)} ${f(Rr[1] - 1.4)}L${f(hip[0] + 3.2)} ${f(hip[1] + 1)}H${f(hip[0] - 3.2)}Z"/>`
  const incise = o.plain ? '' : `<path d="M${f(L[0] + 5)} ${f(L[1] + 4)}L${f(hip[0])} ${f(hip[1] - 5)}L${f(Rr[0] - 5)} ${f(Rr[1] + 4)}" fill="none" stroke="${CLAY}" stroke-width=".9"/>`
  const held = (o.hold || []).map((h, i) => h ? h([back, front][i].hand) : '')
  return `<g>${leg(hip, ...pose.legs[1], o)}${back.svg}${held[0] || ''}${torso}${incise}${head(add(chest, 180 - lean, 5), lean * .6, o)}${leg(hip, ...pose.legs[0], o)}${front.svg}${held[1] || ''}</g>`
}

/** One frame of the run, phase 0 to 1. The knee folds as the thigh swings forward and opens to push off. */
export function runPose(phase, stride = 1) {
  const a = phase * 2 * Math.PI, one = x => [8 + 46 * stride * Math.sin(x), 12 + 92 * stride * Math.max(0, Math.cos(x - .55))]
  const s = Math.sin(a)
  return { lean: 9 * stride + 2, bob: -3.4 * stride * Math.abs(Math.cos(a)), legs: [one(a), one(a + Math.PI)], arms: [[-28 - 34 * s * stride, 78], [62, 24]] }
}
export const POSES = {
  stand: { lean: 0, legs: [[9, 6], [-9, 4]], arms: [[-46, 6], [36, 74]] },
  weigh: { lean: 0, legs: [[8, 5], [-9, 4]], arms: [[-34, -30], [100, 24]] },
  present: { lean: 4, legs: [[17, 8], [-14, 6]], arms: [[-40, -30], [68, 26]] },
  watch: { lean: 0, legs: [[8, 5], [-8, 4]], arms: [[-38, -46], [118, 40]] },
  drive: { lean: 13, legs: [[14, 14], [-8, 6]], arms: [[58, 26], [66, 18]] },
  carry: { lean: 2, legs: [[24, 14], [-20, 8]], arms: [[-168, -8], [170, 14]] },
}

/** A Geometric horse: tube body, high arched neck, trumpet muzzle, thin legs with marked hocks. */
export function horse(phase = 0, o = {}) {
  const a = phase * 2 * Math.PI, sw = (k, amp) => Math.sin(a + k) * amp
  const lg = (x, y, ang, back) => { const hock = add([x, y], ang + (back ? -10 : 5), 19), end = add(hock, ang * .5 + (back ? 13 : -4), 21); return limb([x, y], hock, 3.6, 5.4, 1.7) + limb(hock, end, 1.7, 2.2, 1) + `<path fill="${FIG}" d="M${f(end[0] - 1.8)} ${f(end[1] + 2)}L${f(end[0] - .6)} ${f(end[1] - 2)}H${f(end[0] + 1.4)}L${f(end[0] + 4)} ${f(end[1] + 2)}Z"/>` }
  const s = o.stride ?? .5
  return `<g>${lg(-24, -44, sw(0, 30) * s, true)}${lg(-19, -44, sw(Math.PI, 30) * s, true)}${lg(19, -44, sw(Math.PI * .5, 32) * s)}${lg(24, -44, sw(Math.PI * 1.5, 32) * s)}<path fill="${FIG}" d="M-30 -48C-30 -57 -20 -58 -8 -54C4 -51 12 -54 18 -61C22 -68 23 -78 30 -86L32 -92L34.6 -87C40 -85 46 -78 51 -73C53 -71 51 -68 48.4 -69C43 -71 39 -74 36.5 -74C35 -66 33 -54 28 -46C24 -38 12 -41 0 -43.5C-12 -45.5 -16 -37 -26 -39C-29 -42 -30 -45 -30 -48Z"/><path fill="none" stroke="${FIG}" stroke-width="2.6" stroke-linecap="round" d="M-29 -50C-36 -46 -37 -34 -36 -20"/><path d="M19 -64L14.5 -66M21 -70L16.5 -73M23.5 -76L19.4 -80M27 -82L23.6 -86" stroke="${FIG}" stroke-width="2.2" stroke-linecap="round"/><circle cx="36" cy="-81" r="1.5" fill="${CLAY}"/></g>`
}

export const wheel = (x, y, r, turn = 0) => `<g transform="translate(${x} ${y}) rotate(${turn})" fill="none" stroke="${FIG}"><circle r="${r}" stroke-width="3"/><path d="M0 ${-r}V${r}M${-r} 0H${r}" stroke-width="2.4"/><circle r="2.6" fill="${FIG}" stroke="none"/></g>`

/** The long ship of the Dipylon kraters: ram and eye at the bow, a stern that curls home. */
export function ship(o = {}) {
  const rowers = Array.from({ length: 6 }, (_, i) => { const x = -44 + i * 17; return `<path fill="${FIG}" d="M${x - 5} -31H${x + 5}L${x + 1} -18H${x - 1}Z"/><circle cx="${x + 1}" cy="-35.6" r="3.2" fill="${FIG}"/><path d="M${x + 3} -29L${x + 9} -22L${x - 6} 7" stroke="${FIG}" stroke-width="1.5" fill="none" stroke-linecap="round"/>` }).join('')
  return `<g>${rowers}<path fill="${FIG}" d="M-78 -46C-90 -52 -96 -38 -86 -34C-91 -42 -83 -45 -79 -38C-76 -30 -73 -19 -58 -18H60C70 -18 74 -26 75 -42C79 -36 80 -22 78 -15L98 -9L76 -5C70 0 58 0 50 0H-56C-76 0 -84 -22 -84 -34Z"/><path d="M-62 -9H52" stroke="${CLAY}" stroke-width="1.6" stroke-dasharray="1 5" stroke-linecap="round"/><circle cx="68" cy="-10" r="4.2" fill="${CLAY}"/><circle cx="68" cy="-10" r="1.8" fill="${FIG}"/>${o.mast === false ? '' : `<path d="M0 -18V-88M-34 -80H34" stroke="${FIG}" stroke-width="2.2"/><path fill="${FIG}" d="M-32 -79H32C27 -64 28 -54 33 -42C12 -36 -12 -36 -33 -42C-28 -54 -27 -64 -32 -79Z"/>${o.sail || ''}`}</g>`
}

/** A two-pan balance hung from a point. tilt in degrees. */
export function scales(p, tilt = 0, span = 28, a = '', b = '') {
  const e = s => [p[0] + Math.cos(tilt * R) * span * s, p[1] + 5 + Math.sin(tilt * R) * span * s], pan = (q, load) => `<path d="M${f(q[0])} ${f(q[1])}L${f(q[0] - 9)} ${f(q[1] + 23)}M${f(q[0])} ${f(q[1])}L${f(q[0] + 9)} ${f(q[1] + 23)}" stroke="${FIG}" stroke-width="1" fill="none"/><path fill="${FIG}" d="M${f(q[0] - 11)} ${f(q[1] + 23)}H${f(q[0] + 11)}C${f(q[0] + 8)} ${f(q[1] + 30)} ${f(q[0] - 8)} ${f(q[1] + 30)} ${f(q[0] - 11)} ${f(q[1] + 23)}Z"/><g transform="translate(${f(q[0])} ${f(q[1] + 22.4)})">${load}</g>`
  const [l, r] = [e(-1), e(1)]
  return `<g><path d="M${f(p[0])} ${f(p[1])}V${f(p[1] + 6)}M${f(l[0])} ${f(l[1])}L${f(r[0])} ${f(r[1])}" stroke="${FIG}" stroke-width="2.2" stroke-linecap="round"/><circle cx="${f(p[0])}" cy="${f(p[1] + 5)}" r="2.6" fill="${FIG}"/>${pan(l, a)}${pan(r, b)}</g>`
}

// Bands. Each returns a row that fills w exactly, by fitting a whole number of repeats.
const fit = (w, unit) => { const n = Math.max(1, Math.round(w / unit)); return [n, w / n] }
export function meander(w, h, x = 0, y = 0, col = FIG) {
  const s = h / 6, [n, u] = fit(w, s * 8), k = u / 8; let d = `M0 ${f(h - s / 2)}`
  for (let i = 0; i < n; i++) { const X = i * u, P = (a, b) => `L${f(X + a * k)} ${f(b * s)}`; d += P(.5, 5.5) + P(.5, .5) + P(6.5, .5) + P(6.5, 3.9) + P(3.3, 3.9) + P(3.3, 2.4) + P(4.4, 2.4) + 'M' + `${f(X + 6.5 * k)} ${f(3.9 * s)}` + P(6.5, 5.5) + P(8.5, 5.5) }
  return `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="${d}" fill="none" stroke="${col}" stroke-width="${f(s * .92)}" stroke-linejoin="miter"/></svg>`
}
export function zigzag(w, h, x = 0, y = 0, col = FIG) {
  const [n, u] = fit(w, h * 1.1); let d = `M0 ${h}`; for (let i = 0; i < n; i++) d += `L${f((i + .5) * u)} 0L${f((i + 1) * u)} ${h}`
  return `<path transform="translate(${x} ${y})" fill="${col}" d="${d}Z"/>`
}
export function lozenges(w, h, x = 0, y = 0, col = FIG, dot = CLAY) {
  const [n, u] = fit(w, h * 1.5); let s = ''
  for (let i = 0; i < n; i++) { const c = (i + .5) * u; s += `<path fill="${col}" d="M${f(c - u / 2)} ${h / 2}L${f(c)} 0L${f(c + u / 2)} ${h / 2}L${f(c)} ${h}Z"/><circle cx="${f(c)}" cy="${h / 2}" r="${f(h * .13)}" fill="${dot}"/>` }
  return `<g transform="translate(${x} ${y})">${s}</g>`
}
export function circles(w, h, x = 0, y = 0, col = FIG) {
  const [n, u] = fit(w, h * 1.5), r = h / 2; let s = ''
  for (let i = 0; i < n; i++) { const c = (i + .5) * u; s += `<circle cx="${f(c)}" cy="${r}" r="${f(r * .88)}"/><circle cx="${f(c)}" cy="${r}" r="${f(r * .52)}"/><circle cx="${f(c)}" cy="${r}" r="${f(r * .16)}" fill="${col}"/>${i < n - 1 ? `<path d="M${f(c + r * .5)} ${f(r * .28)}L${f(c + u - r * .5)} ${f(r * 1.72)}"/>` : ''}` }
  return `<g transform="translate(${x} ${y})" fill="none" stroke="${col}" stroke-width="${f(h * .075)}">${s}</g>`
}
export const rule = (w, h, x = 0, y = 0, col = FIG) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${col}"/>`
export const rosette = (x, y, r, col = FIG) => `<g fill="${col}" transform="translate(${x} ${y})"><circle r="${f(r * .3)}"/>${Array.from({ length: 8 }, (_, i) => `<circle cx="${f(Math.cos(i * Math.PI / 4) * r)}" cy="${f(Math.sin(i * Math.PI / 4) * r)}" r="${f(r * .2)}"/>`).join('')}</g>`
export { FIG, CLAY, MARK }
