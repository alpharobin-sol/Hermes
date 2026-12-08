# Medallion

A route's round mark: its protocol's own logo, the way swap and yield apps show the venue. Showing a logo names the
protocol; it isn't a partnership. Hermes routes to it.

- `.route-logo`: the logo file clipped to a circle on `secondary`, with a 1px ring drawn over its edge (ink at 10% by
  day, parchment at 12% at night) so a black or a white tile still reads on either ground.
- Each file is a 256px square: the protocol's official mark on its brand colour, from its own site or brand kit,
  vector where one exists. Files and sources: `frontend/public/protocols` and its README. Route ids map to files in
  `frontend/lib/protocol-logos.ts`, the longest matching prefix winning.
- `.medallion` stands in while a protocol has no file: its two letters in `small` semibold on `secondary`, ringed in
  `border`.
- Sizes: 40px by default (route rows, the score example). 44px in a dialog's header and the deposit preview, 48px in
  the picked route's header, 28 to 36px in the hero panel, onboarding, the split and Portfolio, 24 to 28px in the
  homepage's strip of protocols.
- Decorative: `aria-hidden`, since the route's name always sits beside it.

Code: `frontend/components/route-logo.tsx` (`RouteLogo`), `Medallion` in `frontend/components/app/rate-board.tsx`,
`.route-logo` and `.medallion` in `frontend/app/globals.css`.
