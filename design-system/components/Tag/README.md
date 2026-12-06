# Tag

A short label beside a route's name or a line of status. Most are words, some with a dot or a diamond. Teal marks the best route and the selected one, nothing else.

- Best quote, Best APY, Best match: a `pill pill-20 tag-best`. The `ink-surface` fill and `ink` text with no line (6 Dec 2026, fewer outlines), 11px Inter semibold (`micro`, 600). One per list, on the route that wins. It says which kind of best: Best APY before an amount, Best quote once routes quote it, Best match in the Match sort.
- This route: a `chip chip-ink` on the route page's own row. The `ink-line` frame and `ink` text, no fill.
- Top rated: a gilt `diamond` and the words, 6px apart. The diamond alone marks Top rated in a list, with `title="Top rated"`.
- Pending: the word in `muted-foreground`, where a number waits on its source (a staking token's exit cost).
- Live: an 8px `success` dot and "Live · 12s" in `micro` medium, muted. The countdown is the next refresh. It sits in an `aria-live="polite"` region.
- The small network pill: `network-pill sm`, 28px, for the toolbar over the phone card. The beta dot and "Mainnet beta" in `micro`.
- Roadmap: `tag-status`, a 24px pill with a `frame` line, a 6px dot and the word in `micro` semibold. Live takes `success`, Next `beta-dot`, Later `placeholder`.
- Rules:
  - Every tag is a pill, its radius half its height.
  - A status is always a word. A dot or a colour never stands alone.
  - Tags never change weight or size on hover, and most don't react to it at all.
  - No trailing period, no capitals beyond the first word's ("Best quote", not "Best Quote").
  - Never colour a tag `warning` or `destructive` to rank a route: a risk goes in a notice with its words.
- Code: `frontend/components/app/rate-board.tsx`, `mobile-deposit.tsx` (`BEST_TAG`), `live-quotes.tsx` (`LiveBadge`, Pending), `frontend/components/site/route-finder.tsx`, `route-list.tsx`, `frontend/app/(site)/page.tsx` (the roadmap), `frontend/components/app/layout/network-pill.tsx`.
