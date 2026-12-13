# Logos

Files: here, the SVG masters. The site serves copies from `frontend/public/brand/`: change a logo here, then run
`npm run tokens` in `frontend` to copy it there. `npm run check:tokens` (also in CI) fails when the two differ.

The Hermes logo is a teal wing (#1AB5B7) in three feathers beside the word Hermes. The founder's wing and placement stay
as they were drawn; in December 2026 the wing was resharpened and the word moved to Onest, the product's typeface:

- The wing is one feather drawn once and placed three times, as the original was built. Corners are exact arcs with
  curvature-continuous transitions, and every feather's corners scale with the feather.
- A small cut (`hermes-wing-small.svg`) insets each feather so the gaps stay open at 16 to 24px.
- The word is Onest Bold (700), outlined from the font (SIL OFL 1.1, `frontend/assets/fonts/OFL-Onest.txt`) at the
  old word's cap height and H position, and tracked 12 units per pair tighter. Bold because its stems match the old
  Poppins SemiBold word's weight (20.2% of the cap height against 20.0%), so the lockup keeps its balance.
- Ink (#15171B) and parchment (#F7F5F0) replace pure black and white.

The site draws the logo inline from the same paths (`frontend/components/app/layout/wordmark.tsx` and `mark.tsx`), so
it is sharp at every size.

- `hermes-app-icon.svg` (11 Dec 2026): the Android app's icon, the wing 560 tall and centred on a 1024 Night square (`#160B08`), drawn from `hermes-wing.svg`. It matches the app's `mobile/assets/images/icon.png` and the dApp Store's `mobile/store/icon-512.png`: of 1,048,576 pixels, 564 differ at all, all at the wing's edges, and none by more than a sliver. The brand kit draws it as PNGs 1024 and 512 wide.

- `hermes-wordmark-light.svg`: teal wing, ink word. Light grounds; the default.
- `hermes-wordmark-dark.svg`: teal wing, parchment word. Ink, the dark theme and the hero field.
- `hermes-lockup-ink.svg`, `hermes-lockup-parchment.svg`: the lockup in one colour, for print and single-ink use.
- `hermes-wing.svg`: the wing alone, from 24px up. `hermes-wing-ink.svg` and `hermes-wing-parchment.svg` in
  `frontend/public/brand` are the one-colour wings.
- `hermes-wing-small.svg`: the small cut, 16 to 24px.
- `favicon.svg`: the small cut, for browser tabs. The PNG icons (`favicon-16/32.png`, `icon-192.png`, `icon-512.png`,
  `icon-maskable-512.png`, `apple-icon.png` at 180) sit in `frontend/public/brand`.

Rules:

- Clear space on every side equals the height of the word's capital H, about 85% of the lockup's height.
- The lockup is 96px wide or more on screen, 20mm in print. Below that, use the wing alone.
- Never recolour, stretch, rotate, outline or add effects. Never set it on a busy part of an image. Never retype the
  word in another font.
- Show one lockup per ground: the light file on light grounds, the dark file on dark ones.

The brand kit at hermesagg.xyz/brand carries each SVG and a large PNG drawn from it (the lockups 2400 wide, the wing
1024 tall).
