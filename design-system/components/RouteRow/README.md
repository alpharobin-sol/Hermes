# RouteRow

One route in a list: its medallion, its name, what you hold, its Safety Score and one number.

- Name in `route-name` (Cormorant, 19px bold). Below it, what you hold and the route type in `meta`.
- On the right: the APY in the `rate` style with "APY" in 11px `muted-foreground`, and "Safety 98" under it with the diamond when Top rated.
- The best APY among the rows shown is `ink`. Only one row is teal.
- The current route takes `ink-surface` and a "This route" chip (`chip-ink`). The selected route in the app takes `accent`.
- Rows sit in a `.route-list` inside a plaque, divided by `hairline`. Padding is `row-y` by `row-x` (`row-x-wide` from 768px).
- After an amount is typed, the number becomes what the route leaves over the chosen horizon ("+0.0493 SOL / yr"), entry and exit costs taken off.
- Sort by Safety, then APY. The consumer supplies routes from the API. Values in the preview are examples.
