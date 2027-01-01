#!/bin/bash
# Render the seated Hermes as ASCII and write every file cut from it: the site footer and the hero's faint statues
# (frontend/public/art), the share images' art (frontend/assets/images/hermes-og.jpg) and the brand kit's art
# (frontend/assets/images/kit). Needs Python 3 with Pillow, and the frontend's node_modules (sharp).
#   bash design-system/assets/ascii/render-figure.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
FRONTEND="$HERE/../../../frontend"
OUT="$(mktemp -d)"
SRC="$HERE/sources/hermes-seated-553836.webp"

# The whole frame, for the share images and the kit: 266 columns of 9px characters at 1440px. The figure's middle,
# larger characters, for the kit's portrait and the brand page.
python3 "$HERE/figure.py" "$SRC" "$OUT/figure.png" --width 2880 --font 18 --ground 0.62
python3 "$HERE/figure.py" "$SRC" "$OUT/figure-portrait.png" --crop 600,0,1560,1152 --width 1200 --font 22 --ground 0.62
# The footer: cut below the lap, with more of the backdrop above so the sky runs up behind the footer's words. Its
# top row is #0b0c0d, the footer's colour. Wide: the figure starts 44.3% down; phones: 39.7% down.
python3 "$HERE/figure.py" "$SRC" "$OUT/footer.png" --crop 0,0,2048,940 --pad-top 620 --width 2880 --font 18 --ground 0.62
python3 "$HERE/figure.py" "$SRC" "$OUT/footer-portrait.png" --crop 600,0,1560,940 --pad-top 500 --width 1200 --font 22 --ground 0.62
# The hero's statues: the figure alone, transparent around it, its own ground kept under the characters
python3 "$HERE/figure.py" "$SRC" "$OUT/statue.png" --crop 560,0,1600,1152 --width 1040 --font 14 --ground 0.55 --alpha --map "$OUT/map.png"
# The hills, flattened over their sky, for the brand kit
python3 "$HERE/land.py" "$HERE/sources/hills-610018.webp" "$OUT/hills-land.png" --sky-out "$OUT/hills-sky.png" \
  --preview "$OUT/hills.png" --width 4096 --font 24 --ground 0.8 --gamma 0.8 --glyph 1.18 --blur 2.0

cd "$FRONTEND"
OUT="$OUT" node -e '
const sharp = require("sharp")
const out = process.env.OUT
;(async () => {
  for (const [name, widths] of [["footer", [1440, 2880]], ["footer-portrait", [600, 1200]], ["figure-portrait", [600]]])
    for (const w of widths) {
      const base = sharp(`${out}/${name}.png`).resize({ width: w })
      await base.clone().avif({ quality: 58, effort: 6 }).toFile(`public/art/hermes-${name}-${w}.avif`)
      await base.clone().webp({ quality: 82, effort: 6 }).toFile(`public/art/hermes-${name}-${w}.webp`)
    }
  for (const w of [520, 1040]) {
    const base = sharp(`${out}/statue.png`).resize({ width: w })
    await base.clone().avif({ quality: 60, effort: 6 }).toFile(`public/art/hermes-statue-${w}.avif`)
    await base.clone().webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(`public/art/hermes-statue-${w}.webp`)
  }
  // The same figure as light alone, 128 wide, for the lens in the hero (components/site/hero-reveal.tsx)
  await sharp(`${out}/map.png`).webp({ lossless: true, effort: 6 }).toFile("public/art/hermes-statue-map.webp")
  // Share images: 1200 x 630 from the top of the frame, the head kept in
  await sharp(`${out}/figure.png`).resize({ width: 1200 }).extract({ left: 0, top: 0, width: 1200, height: 630 })
    .jpeg({ quality: 86, mozjpeg: true }).toFile("assets/images/hermes-og.jpg")
  // The figure from the same picture, for the claim link and share cards
  await sharp(`${out}/figure.png`).resize({ width: 1200 }).extract({ left: 372, top: 0, width: 660, height: 630 })
    .jpeg({ quality: 86, mozjpeg: true }).toFile("assets/images/hermes-ascii-statue.jpg")
  // Brand kit
  await sharp(`${out}/figure.png`).resize({ width: 2048 }).jpeg({ quality: 88, mozjpeg: true }).toFile("assets/images/kit/hermes-figure.jpg")
  await sharp(`${out}/figure-portrait.png`).resize({ width: 1000 }).jpeg({ quality: 88, mozjpeg: true }).toFile("assets/images/kit/hermes-figure-portrait.jpg")
  await sharp(`${out}/figure.png`).resize({ width: 1500 }).extract({ left: 0, top: 40, width: 1500, height: 500 })
    .jpeg({ quality: 88, mozjpeg: true }).toFile("assets/images/kit/hermes-x-header.jpg")
  // The preview is written at half size
  await sharp(`${out}/hills.png`).resize({ width: 2048 }).jpeg({ quality: 88, mozjpeg: true }).toFile("assets/images/kit/hermes-hills.jpg")
})()
'
rm -rf "$OUT"
echo "Wrote public/art/hermes-{footer,figure-portrait,statue}*, assets/images/hermes-{og,ascii-statue}.jpg and assets/images/kit/*"
