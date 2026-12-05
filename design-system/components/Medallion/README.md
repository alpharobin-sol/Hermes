# Medallion

A route's round mark: its protocol's own logo (owner's call, 4 Dec 2026), the way swap and yield apps show the venue.

- `.route-logo`: the logo file in a circle, with a hairline ring drawn over its edge (umber at 12% on Aurora, parchment at 14% on Night) so a black or white tile still reads on either theme.
- Each file is a 256 square tile: the protocol's official mark on its brand colour, from its own site or brand kit, vector where one exists. Files and sources: `frontend/public/protocols` and its README. Route ids map to files in `frontend/lib/protocol-logos.ts`.
- 40px by default, 36px in a route row, 28px to 44px elsewhere.
- `.medallion` is the fallback while a protocol has no file: two letters in Inter semibold on `secondary`, ringed in `gilt` (`routeMark` in `frontend/lib/route-copy.ts`).
- Showing a logo identifies the protocol. It isn't a partnership: Hermes routes to it.
- Decorative: mark it `aria-hidden`, since the route's name sits beside it.
