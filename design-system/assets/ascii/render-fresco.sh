#!/bin/bash
# Redraw Guido Reni's Aurora (sources/aurora-reni-1614.jpg, public domain) in characters and write every file cut from
# it: the site footer's frieze, the art at the top of the site's inner pages (frontend/public/art/aurora-*) and the kit's.
# Needs Python 3 with Pillow, and the frontend's node_modules (sharp).
#   bash design-system/assets/ascii/render-fresco.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
FRONTEND="$HERE/../../../frontend"
OUT="$(mktemp -d)"
SRC="$HERE/sources/aurora-reni-1614.jpg"

# name, crop in the 1500 x 500 source, width of the render, size of a character in it
draw() { python3 "$HERE/fresco.py" "$SRC" "$OUT/$1.png" --crop "$2" --width "$3" --font "$4" ${5:-} ${6:-} ${7:-} ${8:-} & }
# The frieze has more of the night in it, so the lens in the footer has something to uncover: the painting itself
# The source's last 15 pixels on the right are its frame, so the frieze stops short of them
draw frieze 0,0,1485,495 2880 16 --ground 0.6 --glyph 1.35
draw frieze-portrait 150,0,892,495 1200 16 --ground 0.6 --glyph 1.35
# Every page's piece is 1.9 wide to 1 high, whole figures with air around them
draw apollo 120,0,1060,495 2000 16
draw hours 0,140,684,500 2000 18
draw dance 600,166,1230,498 2000 18
wait

cd "$FRONTEND"
OUT="$OUT" SRC="$SRC" node -e '
const sharp = require("sharp")
const { readFileSync } = require("fs")
const out = process.env.OUT
// The Hermes disc stands where Apollo had his head: drawn whole over the characters, so the logo stays sharp.
// Its centre and radius in the source, and the crops that hold it.
const DISC = { x: 555, y: 63, r: 61 }
const wing = readFileSync("public/brand/hermes-wing-parchment.svg", "utf8")
const box = wing.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number)
const inner = wing.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "")
const disc = (px) => {
  const w = px * 0.58, h = (w * box[3]) / box[2]
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}"><circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}" fill="#0f8f92"/><svg x="${(px - w) / 2}" y="${(px - h) / 2}" width="${w}" height="${h}" viewBox="${box.join(" ")}">${inner}</svg></svg>`)
}
const CUTS = [
  ["frieze", 0, 0, 1485, [1440, 2880]],
  ["frieze-portrait", 150, 0, 742, [600, 1200]],
  ["apollo", 120, 0, 940, [1000, 2000]],
  ["hours", null, null, null, [1000, 2000]],
  ["dance", null, null, null, [1000, 2000]],
]
;(async () => {
  for (const [name, left, top, span, widths] of CUTS) {
    let art = sharp(`${out}/${name}.png`)
    if (span) {
      const { width } = await art.metadata()
      const k = width / span, px = Math.round(DISC.r * 2 * k)
      art = sharp(await art.composite([{ input: disc(px), left: Math.round((DISC.x - DISC.r - left) * k), top: Math.round((DISC.y - DISC.r - top) * k) }]).png().toBuffer())
    }
    for (const w of widths) {
      const base = art.clone().resize({ width: w })
      await base.clone().avif({ quality: 56, effort: 6 }).toFile(`public/art/aurora-${name}-${w}.avif`)
      await base.clone().webp({ quality: 80, effort: 6 }).toFile(`public/art/aurora-${name}-${w}.webp`)
    }
  }
  // The brand kit
  const k = 2880 / 1485, px = Math.round(DISC.r * 2 * k)
  await sharp(`${out}/frieze.png`).composite([{ input: disc(px), left: Math.round((DISC.x - DISC.r) * k), top: Math.round((DISC.y - DISC.r) * k) }])
    .jpeg({ quality: 86, mozjpeg: true }).toFile("assets/images/kit/hermes-aurora.jpg")
  // The painting, for the lens: the same frame, the same disc, no characters
  for (const [name, left, span, w] of [["painting", 0, 1485, 1440], ["painting-portrait", 150, 742, 750]]) {
    const px = DISC.r * 2
    const art = await sharp(process.env.SRC).extract({ left, top: 0, width: span, height: 495 })
      .composite([{ input: disc(px), left: DISC.x - DISC.r - left, top: DISC.y - DISC.r }]).png().toBuffer()
    await sharp(art).resize({ width: w }).avif({ quality: 52, effort: 6 }).toFile(`public/art/aurora-${name}-${w}.avif`)
    await sharp(art).resize({ width: w }).webp({ quality: 78, effort: 6 }).toFile(`public/art/aurora-${name}-${w}.webp`)
  }
})()
'
rm -rf "$OUT"
echo "Wrote frontend/public/art/aurora-* and assets/images/kit/hermes-aurora.jpg"
