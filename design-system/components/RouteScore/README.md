# RouteScore

A route's score from 0 to 100, from live data, with the risk always said in words. The interface calls it the Route
score; the code, the API and the `/docs/safety-score` address still say "safety".

## Levels

The API sets each route's level; the admin can move the lines.

| Score | Level | Colour |
| --- | --- | --- |
| 80 and up | Low risk | `success` |
| 60 to 79 | Moderate risk | `warning` |
| Under 60 | High risk | `destructive` |

- Top rated is a score of 80 or more and a low level (the API's `topRated` flag first). It's a filter, "Top rated" or
  "All routes", not a badge on a row.
- A route the API couldn't score gets its level from its TVL ($100M or more low, $10M or more moderate), and a lending
  reserve 95% or more borrowed is never below moderate.

## In a row

- The number in `body` semibold in `foreground` (never coloured), then a 6px dot in the level's colour and "Low risk"
  in `small` `muted-foreground`. On a phone the score joins the type line: "Liquid staking · Safety Score 89".
- Unscored: "Not scored", in `small` muted. Never a placeholder number.

## Why

- `SafetyBreakdown`: a `<details>`, closed at first, on `card` with `rounded-field`. Its summary: "Safety Score" in
  `label-caps`, the number in `lead` semibold in the level's colour, "/ 100", and "Why" with a chevron that turns as it
  opens. Opening it ticks the Safety Score step of Getting started.
- Inside, each part with its points out of its most: Size, Track record, Outflows and Exit, 25 each by default. A 4px
  bar (`hairline` track, `foreground` at 60%), then what it measured and its source in `micro`.
- Deductions follow, named and sourced: Validator spread, Backing, Incident. One that took points off shows "−5" in
  `destructive`; one that found nothing shows "0".
- It ends on what the score leaves out and where the rates come from: "Not counted: smart contract bugs or a sudden
  depeg. APY over 7 days and TVL from DefiLlama."
- On a wide screen the picked route's detail shows the parts open, in two columns, under "Why Jito scores 93".
- Unscored: "Not scored right now: some of the data behind the Safety Score is unavailable. The risk level comes from
  TVL."

## Rules

- The level is always a word beside its colour. Never rank or colour a route by risk alone.
- Every part names its source. A number nobody can trace doesn't go in.
- Say what the score doesn't cover wherever it's explained.
- Values in the preview are examples.

Code: `frontend/components/app/safety.tsx` (`SafetyBreakdown`, `SafetyParts`, `SortToggle`, `ViewToggle`),
`compare/figures.tsx` (`ScoreFigure`), `rate-board.tsx` (`RISK_LEVELS`), `frontend/lib/top-rated.ts`; the levels in
`backend/src/services/yields.ts`, the parts in `backend/src/services/safety.ts`.
