#!/bin/bash
# Render the Hermes views (views.py) and write them where they're used: frontend/public/art/views for the site, Docs
# and the app (AVIF and WebP), and frontend/assets/images/kit/views for the brand kit (JPEG; scripts/brand-kit.mjs
# copies them in). Needs Python 3 with
# Pillow, and the frontend's node_modules (sharp).
#   bash design-system/assets/ascii/render-views.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
FRONTEND="$HERE/../../../frontend"
OUT="$(mktemp -d)"

# name scene palette width height font
VIEWS=(
  "temple-oxblood temple oxblood 2400 1000 16"
  "temple-ink temple ink 2400 1000 16"
  "temple-parchment temple parchment 2400 1000 16"
  "sun-oxblood sun oxblood 2400 1000 16"
  "sun-ink sun ink 2400 1000 16"
  "bust-oxblood bust oxblood 1200 1200 13"
  "bust-ink bust ink 1200 1200 13"
  "column-oxblood column oxblood 800 1600 14"
  "column-ink column ink 800 1600 14"
  "column-parchment column parchment 800 1600 14"
)
for v in "${VIEWS[@]}"; do
  set -- $v
  python3 "$HERE/views.py" "$2" "$OUT/$1.png" --palette "$3" --width "$4" --height "$5" --font "$6" &
done
wait

mkdir -p "$FRONTEND/public/art/views" "$FRONTEND/assets/images/kit/views"
cd "$FRONTEND"
OUT="$OUT" node -e '
const sharp = require("sharp")
const fs = require("fs")
const out = process.env.OUT
;(async () => {
  for (const file of fs.readdirSync(out).filter((f) => f.endsWith(".png"))) {
    const name = file.replace(/\.png$/, "")
    const meta = await sharp(`${out}/${file}`).metadata()
    // The site: the full size and half, AVIF and WebP
    for (const w of [meta.width, Math.round(meta.width / 2)]) {
      const base = sharp(`${out}/${file}`).resize({ width: w })
      await base.clone().avif({ quality: 58, effort: 6 }).toFile(`public/art/views/${name}-${w}.avif`)
      await base.clone().webp({ quality: 82, effort: 6 }).toFile(`public/art/views/${name}-${w}.webp`)
    }
    // The kit: one JPEG at full size
    await sharp(`${out}/${file}`).jpeg({ quality: 88, mozjpeg: true }).toFile(`assets/images/kit/views/hermes-${name}.jpg`)
  }
})()
'
rm -rf "$OUT"
echo "Wrote public/art/views/* and assets/images/kit/views/*"
