// Six plates for what Hermes does, each one scene between bands. 900 x 1100.
import * as D from './dipylon.mjs'
const T = (x, y, s, g, flip) => `<g transform="translate(${x} ${y}) scale(${flip ? -s : s} ${s})">${g}</g>`
const HERMES = { hat: true, wings: true }, W = 900, H = 1100
const staff = (l = 60) => h => D.kerykeion(h, 0, l)
/** Bands above and below: [draw, height, gap after]. They sit in a frame of two rules. */
const bands = (list, y, up) => { let out = ''; for (const [fn, h, gap = 12] of list) { if (up) y -= h; out += fn(W - 96, h, 48, y); y += up ? -gap : h + gap } return out }
const frame = `<rect x="24" y="24" width="${W - 48}" height="${H - 48}" fill="none" stroke="${D.FIG}" stroke-width="6"/><rect x="37" y="37" width="${W - 74}" height="${H - 74}" fill="none" stroke="${D.FIG}" stroke-width="1.6"/>`
const plate = (top, scene, bottom) => frame + bands(top, 56) + scene + bands(bottom, H - 56, true)
const thin = [D.rule, 3, 9], thick = [D.rule, 9, 10]

export const PLATES = [
  { id: 'start', title: 'The start', use: 'Compare: every route on one line', theme: 'aurora', art: () => plate([[D.meander, 62], thick, [D.zigzag, 26], thin],
    T(168, 512, 2.6, D.figure(D.runPose(.24), { ...HERMES, hold: [null, h => D.shield(h, 14, 62)] })) + T(412, 512, 2.6, D.figure(D.runPose(.32), { ...HERMES, hold: [null, h => D.shield(h, 14, 80)] })) + T(668, 512, 2.6, D.figure(D.runPose(.24), { ...HERMES, wingFill: D.MARK, hold: [null, h => D.shield(h, 14, 93)] }))
    + D.rule(804, 9, 48, 532) + D.circles(804, 62, 48, 556) + D.rule(804, 9, 48, 632)
    + [0, 1, 2, 3].map(i => T(165 + i * 190, 868, 1.85, D.horse(i * .25, { stride: .8 }))).join('') + D.rule(804, 9, 48, 876), [[D.lozenges, 40], thin, [D.zigzag, 26], thin]) },
  { id: 'weighing', title: 'The weighing', use: 'Safety Score: both sides of a route', theme: 'night', art: () => plate([[D.circles, 58], thick, thin],
    T(278, 832, 5, D.figure(D.POSES.weigh, { ...HERMES, hold: [staff(66), h => D.scales([h[0] + 9, h[1] + 1], 9, 23, D.wing(-6, -5, 9, -30), D.shield([0, -10], 9.5, 100))] }))
    + D.rosette(560, 268, 30) + D.rosette(722, 268, 30) + D.lozenges(150, 34, 566, 700) + D.rosette(640, 790, 22) + D.rule(804, 9, 48, 852), [[D.meander, 78], thin, [D.lozenges, 36], thin]) },
  { id: 'letter', title: 'The letter', use: 'Alerts: news that reaches you', theme: 'aurora', art: () => plate([[D.lozenges, 40], thin, [D.meander, 62], thick],
    T(276, 800, 4.8, D.figure(D.POSES.present, { ...HERMES, hold: [staff(66), h => D.letter([h[0] + 7, h[1] - 1], -10, 1.15, D.MARK)] })) + T(720, 800, 4.8, D.figure({ ...D.POSES.present, arms: [[-20, 16], [78, 22]] }), true)
    + D.rosette(505, 292, 22) + D.rosette(505, 640, 16) + D.rosette(505, 730, 16) + D.rule(804, 9, 48, 820), [[D.zigzag, 34], thin, [D.circles, 62], thin]) },
  { id: 'ship', title: 'The ship home', use: 'Withdraw: back to your wallet', theme: 'night', art: () => { const waves = (y, o) => `<g opacity="${o}">${D.circles(804, 56, 48, y)}</g>`
    return plate([[D.zigzag, 34], thin, [D.lozenges, 36], thick], T(440, 700, 3.9, D.ship({ sail: `<g transform="translate(-9 -57)" style="--fig:var(--clay)">${D.wing(0, 0, 15, -14, D.CLAY)}</g>` })) + waves(742, 1) + waves(806, .62) + waves(870, .3), [[D.meander, 62], thin]) } },
  { id: 'chariot', title: 'The turn', use: 'Reroute: from one road to another', theme: 'aurora', art: () => plate([[D.meander, 62], thin, [D.circles, 50], thick],
    T(568, 800, 4.9, D.horse(.36, { stride: 1 })) + T(238, 724, 4, D.figure(D.POSES.drive, HERMES)) + `<path d="M446 462L742 430M452 482L742 446" stroke="${D.FIG}" stroke-width="5" fill="none"/><path d="M132 730H352C392 730 404 606 372 566C350 540 316 560 330 588M352 730L470 604" fill="none" stroke="${D.FIG}" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>` + T(240, 730, 4.6, `<circle r="15" fill="${D.CLAY}"/>` + D.wheel(0, 0, 15, 20))
    + D.rosette(128, 300, 26) + D.rosette(560, 320, 26) + D.rosette(422, 340, 16) + D.rosette(570, 740, 18) + D.rule(804, 9, 48, 806), [[D.lozenges, 40], thin, [D.zigzag, 34], thin]) },
  { id: 'watch', title: 'The night watch', use: 'The watch: signs read around the clock', theme: 'night', art: () => { const stars = [[130, 250, 20], [214, 392, 12], [610, 236, 16], [770, 310, 24], [690, 430, 12], [118, 560, 14], [742, 590, 16]].map(([x, y, r]) => D.rosette(x, y, r)).join('')
    const wall = `<path fill="${D.FIG}" d="M48 872V742H112V772H160V742H224V772H272V742H336V772H564V742H628V772H676V742H740V772H788V742H852V872Z"/>` + Array.from({ length: 3 }, (_, r) => `<path d="M48 ${800 + r * 24}H852" stroke="${D.CLAY}" stroke-width="2"/>` + Array.from({ length: 13 }, (_, i) => `<path d="M${80 + i * 62 + (r % 2) * 31} ${800 + r * 24}v24" stroke="${D.CLAY}" stroke-width="2"/>`).join('')).join('')
    return plate([[D.circles, 58], thick], stars + T(445, 768, 4.1, D.figure(D.POSES.watch, { ...HERMES, hold: [staff(66), null] })) + wall, [[D.meander, 62], thin, [D.zigzag, 26], thin]) } },
]
export const THEMES = { aurora: { fig: '#2b140e', clay: '#e3a868', mark: '#7c2415' }, night: { fig: '#e3a868', clay: '#1d0f0a', mark: '#3fd0d2' } }
export const plateSvg = (p, theme = p.theme) => { const t = THEMES[theme]; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${p.title}. ${p.use}" style="--fig:${t.fig};--clay:${t.clay};--mark:${t.mark}"><title>${p.title}</title><rect width="${W}" height="${H}" fill="var(--clay)"/>${p.art()}</svg>` }
