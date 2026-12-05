# SafetyScore

A route's Safety Score, 0 to 100, coloured by tier and always shown beside the word "Safety" or its number, never by colour alone.

- 80 and up: `success`, low risk, Top rated. The `diamond` marks a Top rated route.
- 60 to 79: `warning`, moderate risk.
- Under 60: `destructive`, high risk.
- In a row: "Safety 98", 13px Inter (`small`), the number semibold in its tier colour.
- In the Why panel: the label in `label-caps`, the number in the `score` style (Inter semibold, tabular figures), "/ 100" in `muted-foreground`, then each part (size, track record, outflows, exit, 25 points each) with its points, a bar and its source.
- The consumer supplies the score and its parts from the API. A route with no score says "Not scored yet", never a placeholder number.
- Values in the preview are examples.
