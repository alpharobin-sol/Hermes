#!/bin/bash
# Render the homepage hero's ASCII landscape and write the web files to frontend/public/art.
# Needs Python 3 with Pillow, and the frontend's node_modules (sharp). Run from anywhere:
#   bash design-system/assets/ascii/render-hero.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
FRONTEND="$HERE/../../../frontend"
OUT="$(mktemp -d)"
LOOK=(--ground 0.8 --gamma 0.8 --glyph 1.18 --blur 2.0)

# Each theme has its own land: night (umber folds under a gold dawn) and day (white plaster, umber characters, the same gold).
# The sky's characters are one picture; the site turns it to umber by day.
DAY=(--theme day --ground 1.0 --gamma 0.8 --blur 2.0)

# Wide screens: the whole frame, 216 columns of 12px characters at 1560px
python3 "$HERE/land.py" "$HERE/sources/hills-610018.webp" "$OUT/land.png" --sky-out "$OUT/sky.png" "${LOOK[@]}"
# Phones: the middle three quarters by height, 66 columns of larger characters
python3 "$HERE/land.py" "$HERE/sources/hills-610018.webp" "$OUT/land-portrait.png" --sky-out "$OUT/sky-portrait.png" \
  --crop 468,0,1404,1248 --width 1200 --font 30 "${LOOK[@]}"

python3 "$HERE/land.py" "$HERE/sources/hills-610018.webp" "$OUT/land-day.png" "${DAY[@]}" &
python3 "$HERE/land.py" "$HERE/sources/hills-610018.webp" "$OUT/land-day-portrait.png" --crop 468,0,1404,1248 --width 1200 --font 30 "${DAY[@]}" &
wait

cd "$FRONTEND"
OUT="$OUT" node -e '
const sharp = require("sharp")
const out = process.env.OUT
const jobs = [["land", [1560, 3120]], ["sky", [1560, 3120]], ["land-portrait", [600, 1200]], ["sky-portrait", [600, 1200]], ["land-day", [1560, 3120]], ["land-day-portrait", [600, 1200]]]
;(async () => {
  for (const [name, widths] of jobs)
    for (const w of widths) {
      const base = sharp(`${out}/${name}.png`).resize({ width: w })
      await base.clone().avif({ quality: 55, effort: 6 }).toFile(`public/art/hero-${name}-${w}.avif`)
      await base.clone().webp({ quality: 80, alphaQuality: 90, effort: 6 }).toFile(`public/art/hero-${name}-${w}.webp`)
    }
})()
'
rm -rf "$OUT"
echo "Wrote frontend/public/art/hero-{land,land-day,sky}{,-portrait}-*.{avif,webp}"
