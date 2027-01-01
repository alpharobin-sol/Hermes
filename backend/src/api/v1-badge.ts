/**
 * THE SAFETY BADGE
 * A route's Safety Score as a small SVG any site can show with one line of HTML, linked to the route's page:
 *   <a href="https://www.hermesagg.xyz/routes/jitosol"><img src="https://…/v1/badge/jitosol.svg" alt="Hermes Safety Score for JitoSOL"></a>
 * A 20px pill (the brand's pills round to half their height): Hermes's wing and "Hermes Safety" on Night, then the
 * score on its tier's colour, umber text on each (6.9:1 on teal and higher on the others), with a faint parchment edge
 * so the dark half still shows on a dark page. Presentation attributes
 * only, no <style> or script, so it renders the same as an <img> anywhere.
 */

export type BadgeTone = 'low' | 'moderate' | 'high' | 'none';

const NIGHT = '#160b08';
const PARCHMENT = '#f7e6c4';
const UMBER = '#2b140e';
const WING = '#1ab5b7';
const FILL: Record<BadgeTone, string> = {
  low: '#1ab5b7', // teal: Top rated
  moderate: '#e9a84e', // ochre
  high: '#f08a6b', // vermilion
  none: '#c7a988', // sand: no score
};

const HEIGHT = 20;
const FONT = 11;
const PAD = 8;
const WING_H = 12;
const WING_W = (WING_H * 1135.83) / 1405.6;
const WING_GAP = 4;

// Approximate widths at 11px (Verdana, which most systems have; textLength holds the text to them either way)
const WIDTHS: Record<string, number> = {
  ' ': 3.9, '-': 4.6, '.': 3.9, H: 8.2, S: 7.6, N: 8.2, a: 6.7, b: 6.9, c: 5.8, d: 6.9, e: 6.8, f: 3.9, g: 6.9, i: 3.0,
  k: 6.5, l: 3.0, m: 10.7, n: 7.0, o: 6.7, p: 6.9, r: 4.8, s: 5.8, t: 4.3, u: 7.0, v: 6.5, w: 9.0, y: 6.5,
};
const textWidth = (text: string, bold = false): number =>
  Math.round([...text].reduce((sum, ch) => sum + (WIDTHS[ch] ?? (/[0-9]/.test(ch) ? 7.0 : 6.6)), 0) * (bold ? 1.05 : 1));

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const WING_PATH =
  'M68.72 463.71a143.3 143.3 0 0 1 72.81-100.91L751.66 32.06c193.08-104.67 420.92 62.39 379.17 278l-21.59 111.49c-23.68 122.26-130.72 210.57-255.26 210.57H209.83c-89.19 0-156.72-80.6-141.11-168.41m41.91 288.37A93.3 93.3 0 0 1 184.59 719l471.2 13.35c135.1 3.82 204.89 163.07 116.14 265l-66.5 76.37a160 160 0 0 1-200.89 33.36L135.15 893.03c-50.25-29.12-61.99-96.57-24.52-140.95M47.19 983.75a65.2 65.2 0 0 1 55.77 9.52l271.21 192.85c75.72 53.84 54.7 171.52-34.98 195.82l-73.12 19.81A110 110 0 0 1 138.53 1344L6.68 1075.07c-17.85-36.42 1.54-80.12 40.51-91.32';

/**
 * @param value what the right side says: the score, "not scored" or "unknown route"
 * @param title the full sentence for screen readers and the tooltip
 */
export function badgeSvg(value: string, tone: BadgeTone, title: string): string {
  const label = 'Hermes Safety';
  const labelW = textWidth(label);
  const valueW = textWidth(value, true);
  const left = PAD + WING_W + WING_GAP + labelW + PAD - 2;
  const right = PAD + valueW + PAD;
  const width = Math.round(left + right);
  const scale = WING_H / 1405.6;
  const baseline = 14;
  const t = escape(title);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}" role="img" aria-label="${t}"><title>${t}</title><clipPath id="r"><rect width="${width}" height="${HEIGHT}" rx="${HEIGHT / 2}"/></clipPath><g clip-path="url(#r)"><rect width="${Math.round(left)}" height="${HEIGHT}" fill="${NIGHT}"/><rect x="${Math.round(left)}" width="${width - Math.round(left)}" height="${HEIGHT}" fill="${FILL[tone]}"/></g><rect x="0.5" y="0.5" width="${width - 1}" height="${HEIGHT - 1}" rx="${(HEIGHT - 1) / 2}" fill="none" stroke="${PARCHMENT}" stroke-opacity="0.18"/><path transform="translate(${PAD} ${(HEIGHT - WING_H) / 2}) scale(${scale.toFixed(6)})" fill="${WING}" d="${WING_PATH}"/><g font-family="Verdana,DejaVu Sans,Geneva,sans-serif" font-size="${FONT}"><text x="${(PAD + WING_W + WING_GAP).toFixed(1)}" y="${baseline}" fill="${PARCHMENT}" textLength="${labelW}" lengthAdjust="spacingAndGlyphs">${label}</text><text x="${(Math.round(left) + PAD).toFixed(1)}" y="${baseline}" fill="${UMBER}" font-weight="bold" textLength="${valueW}" lengthAdjust="spacingAndGlyphs">${escape(value)}</text></g></svg>`;
}
