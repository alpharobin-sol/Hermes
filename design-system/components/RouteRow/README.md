# RouteRow

One route in a list: its logo, its name and type, what it pays today, what a deposit would leave after costs, its
Safety Score with the risk in words, how easily money leaves, and how old the reading is. One component draws every
route list: Compare, `/routes`, a route page's other routes and the homepage's comparison.

## Columns

The row is a grid that changes with the list's own width (a container query), not the screen's:

| List width | Columns |
| --- | --- |
| Under 576px | Logo, name, and on the right the APY over the projected net. The score joins the type line: "Liquid staking · Safety Score 89" |
| 576px and up | Logo, name, Current APY, Projected net, Safety Score |
| 768px and up | Adds Exit and Updated |

- Logo: the protocol's mark at 40px (see Medallion).
- Name: `body` semibold, with a tag after it when one applies (see Tag). Under it the type in `small`
  `muted-foreground`.
- Current APY: `lead` semibold in tabular figures. On a phone a `micro` "current APY" sits under it.
- Projected net: with no amount, the share one token earns over the horizon ("+5.18%"); with an amount, what it
  leaves after entry and exit costs ("+0.1295 SOL") with the share under it in `micro`. On the best row it's `teal`.
  "Pending" while a quote loads, "No quote" in `warning` when one fails.
- Safety Score: the number in `body` semibold, then a 6px dot in the risk colour and "Low risk" in `small` muted. See
  RouteScore.
- Exit: the figure in `body` medium and a few words in `micro`: "to sell back now" for a staking token's swap cost,
  "withdrawable now" or "borrowed" for a lending reserve. "Not read" without data.
- Updated: "Just now", "2 min ago". Past 30 minutes it turns `warning` with "Stale" above it.

## Rows and heads

- Row: `px-4 py-3.5` (`md:px-5`), a `row-line` under each but the last, `plate` on hover, colour over 150ms.
- Picked (Compare): `accent` fill and a 3px `teal-fill` bar down the leading edge. Only one row is picked.
- Below 1024px each row ends in a chevron in `placeholder`, since a tap opens the route; the row keeps 36px on its
  right for it. Rows that link to a page (`/routes`, the homepage) always show it.
- Column heads: on `plate` with a hairline under them, all `label-caps`: Route, Current APY, Projected net ("1 year,
  after costs"), Safety Score ("Excl. contract bugs, depegs"), Exit, Updated. Hidden on phones; screen readers skip
  them, since each cell says what it is.
- The list's head: "Top rated SOL routes" in `title` semibold, then "4 of 16 routes" and the live badge.
- Loading: four pulsing rows. Failed: "Live rates are unavailable" with Try again, as an alert.

## Behaviour

- Compare's rows are a `radiogroup` of `role="radio"` buttons; the other lists are links.
- Sort by Safety Score, then APY, with unscored routes last; or by APY. Help me choose ranks by your answers instead.
- Never colour a whole row by risk. The risk is a dot and a word in its own column.
- Values in the preview are examples. A live list only shows what the API returned.

Code: `frontend/components/app/compare/route-list.tsx` (`ROUTE_GRID`, `RouteRow`, `RouteCells`, `RouteColumnHeads`,
`RouteLinkRow`), `compare/figures.tsx` (`ScoreFigure`, `NetText`, `dataAge`), `frontend/components/site/routes-table.tsx`,
`home-compare.tsx`.
