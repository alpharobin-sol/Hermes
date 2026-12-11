# Logos

Files: here, the SVG masters. The site serves copies from `frontend/public/brand/`: change a logo here, then run `npm run tokens` in `frontend` to copy it there. `npm run check:tokens` (also in CI) fails when the two differ.

The Hermes mark is a teal wing (`primary`, #1ab5b7) in three strokes, every end a curve. The wordmark sets "Hermes" in a geometric sans beside it. Copy these files: never redraw, recolour or stretch the mark.

The SVGs are the masters (Dec 2026): the wing is the designer's own vector, and the word is traced from the designer's 32768px wordmark, matching it on 99.7% of its pixels. The site draws both inline from the same paths (`frontend/components/app/layout/wordmark.tsx` and `mark.tsx`), so the logo is sharp at every size.

- `hermes-wordmark-light.svg` (and `.png` in `frontend/public/brand`, 695 × 120): the wing in teal, "Hermes" in black. For Aurora and any light ground.
- `hermes-wordmark-dark.svg` (and `.png`, 696 × 120): the wing in teal, "Hermes" in white. For Night and any dark ground.
- `hermes-wing.svg` (and `hermes-mark.png`, 103 × 128): the wing alone, in teal. For tight spaces and as Apollo's place in the hero art.
- `favicon.svg` (the wing in a square), `favicon-32.png`, `icon-192.png`, `apple-icon.png` (180, no transparency): browser and Home Screen icons.
- `hermes-app-icon.svg` (11 Dec 2026): the Android app's icon, the wing 560 tall and centred on a 1024 Night square (`#160B08`), drawn from `hermes-wing.svg`. It matches the app's `mobile/assets/images/icon.png` and the dApp Store's `mobile/store/icon-512.png`: of 1,048,576 pixels, 564 differ at all, all at the wing's edges, and none by more than a sliver. The brand kit draws it as PNGs 1024 and 512 wide.

The brand kit at hermesagg.xyz/brand carries each SVG and a large PNG drawn from it (the wordmarks 2400 wide, the wing 1024 tall).

The headers set the wordmark 22px tall on phones and 26px from 768px, the footer 24px. Show the light file in Aurora and the dark file in Night, never both.
