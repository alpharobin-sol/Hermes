# RouteRow

One route in a list: its medallion, its name, what you hold, its Safety Score and one number.

- Name in `route-name` (Cormorant, 19px bold). Below it, what you hold and the route type in `meta`.
- On the right: the APY in the `rate` style with "APY" in 11px `muted-foreground`, and "Safety 98" under it with the diamond when Top rated.
- The best APY among the rows shown is `ink`. Only one row is teal.
- The current route takes `ink-surface` and a "This route" chip (`chip-ink`). The selected route in the app takes `accent`.
- On the landing page and the route pages, rows sit in a `.route-list` inside a plaque, divided by `hairline`. Padding is `row-y` by `row-x` (`row-x-wide` from 768px).
- In the app (6 Dec 2026, fewer outlines) rows sit in a `.panel` with no rule between them: each row is a rounded fill (`rounded-row`), `accent` when picked and `plate` on hover.
- The app's board and the phone card share one row (`RouteRows` in `frontend/components/app/rate-board.tsx`, 6 Dec 2026): the protocol's logo (40px), the name in `body` semibold with its tag, "Safety 89" under it in `small` `muted-foreground`, and on the right one number over its unit, as in the deposit panel: the number in `lead` semibold, the unit in `micro` `muted-foreground` ("5.15%" over "APY"). No radio: the picked route is the `accent` row.
- After an amount is typed, the number becomes what the route leaves over the chosen horizon ("+0.0493" over "SOL / yr"), entry and exit costs taken off.
- Sort by Safety, then APY. The consumer supplies routes from the API. Values in the preview are examples.
