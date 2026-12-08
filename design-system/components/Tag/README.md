# Tag

A short label beside a route's name or a figure. Most are words in a small chip; a few are words alone. Teal marks the
one route a list recommends, and nothing else.

## Beside a route's name

All `pill pill-20` (20px, 4px corners) with `micro` words, after the name in a route row.

- The best route: `bg-teal-surface text-teal`, semibold. One per list, saying which kind of best:
  - "Highest APY" before an amount is typed,
  - "Best after costs" once routes are quoted for the amount,
  - "Best match" under Help me choose.
  The same chip reads "This route" on a route page's own row in its list of routes.
- "Paused": `bg-warning-surface text-warning`, semibold. Deposits to this route are paused.
- "In its app": `bg-secondary text-muted-foreground`, medium. Hermes can't build a deposit for it; you'd deposit on
  the protocol's own site.
- The homepage's hero panel uses its own smaller tag (`rounded-tile bg-accent text-teal`, `micro` semibold), hidden
  on narrow panels.

## Words alone

- Live badge: an 8px `success` dot and "Live · 12s" in `micro` medium, `muted-foreground`, counting down to the next
  quote refresh (every 15 seconds). "Fetching quotes" while they load, when the dot pings, except under reduced
  motion. It's `aria-live="polite"`.
- Pending: "Pending" in `small` muted, where a figure waits on its quote.
- No quote: "No quote" in `small` medium `warning`, with the reason in its title.
- Stale: "Stale" in `micro` semibold `warning` over a reading older than 30 minutes.
- Beta: "Mainnet beta" in the network pill (see NetworkPill), and " · beta" at the end of a review button's label. No
  row carries a beta tag.

## Rules

- A status is always a word. A dot or a colour never stands alone.
- Sentence case, no trailing period: "Best after costs", not "Best After Costs".
- Tags don't react to hover, and never change weight or size.
- Never colour a tag `warning` or `destructive` to rank a route by risk: the risk lives in the Route score column, and
  a live risk goes in a notice with its words.

Code: `frontend/components/app/compare/route-list.tsx` (the row tags), `live-quotes.tsx` (`LiveBadge`),
`compare/figures.tsx` (`NetText`, `dataAge`), `frontend/components/site/hero-panel.tsx`,
`frontend/components/app/layout/network-pill.tsx`.
