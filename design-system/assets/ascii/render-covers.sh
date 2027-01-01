#!/bin/bash
# Render the catalogue of covers (views.py) at 16:9 and write them where they're used: frontend/public/art/covers for
# the blog and the brand page (WebP), and frontend/assets/images/covers for the share images (JPEG, always oxblood).
# Needs Python 3 with Pillow, and the frontend's node_modules (sharp).
#   bash design-system/assets/ascii/render-covers.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
FRONTEND="$HERE/../../../frontend"
OUT="$(mktemp -d)"

# scene palette: the ground each cover wears on the blog
COVERS=(
  "ship oxblood" "sandal ink" "sun oxblood"
  "columns parchment" "scales oxblood" "olive parchment"
  "owl ink" "coins ink" "amphorae oxblood"
  "temple parchment"
)
one() { python3 "$HERE/views.py" "$1" "$OUT/$1-$2.png" --palette "$2" --width 1920 --height 1080 --font 16; }
n=0
for c in "${COVERS[@]}"; do
  set -- $c
  one "$1" "$2" &
  n=$((n + 1)); [ $((n % 6)) -eq 0 ] && wait
done
wait
n=0
for c in "${COVERS[@]}"; do
  set -- $c
  if [ "$2" != oxblood ]; then one "$1" oxblood & n=$((n + 1)); [ $((n % 6)) -eq 0 ] && wait; fi
done
wait

mkdir -p "$FRONTEND/public/art/covers" "$FRONTEND/assets/images/covers"
cd "$FRONTEND"
OUT="$OUT" COVERS="$(printf '%s;' "${COVERS[@]}")" node -e '
const sharp = require("sharp")
const out = process.env.OUT
;(async () => {
  for (const cover of process.env.COVERS.split(";").filter(Boolean)) {
    const [scene, palette] = cover.split(" ")
    await sharp(`${out}/${scene}-${palette}.png`).webp({ quality: 80, effort: 6 }).toFile(`public/art/covers/${scene}-${palette}.webp`)
    await sharp(`${out}/${scene}-oxblood.png`).resize({ width: 1120 }).jpeg({ quality: 82, mozjpeg: true }).toFile(`assets/images/covers/${scene}.jpg`)
  }
  // The seated Hermes, already drawn at 16:9 for the brand kit
  const hermes = "public/brand/kit/art/hermes-figure.jpg"
  await sharp(hermes).resize({ width: 1920 }).webp({ quality: 80, effort: 6 }).toFile("public/art/covers/hermes-oxblood.webp")
  await sharp(hermes).resize({ width: 1120 }).jpeg({ quality: 82, mozjpeg: true }).toFile("assets/images/covers/hermes.jpg")
})()
'
rm -rf "$OUT"
echo "Wrote public/art/covers/* and assets/images/covers/*"
