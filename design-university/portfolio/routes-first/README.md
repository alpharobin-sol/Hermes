# Routes first, 28 December 2026

**The problem.** On a 390 by 664 phone, typing an amount in Hermes shows no whole route. Two rows of filters, the time switch and a wrapped Pay with row come first.

**The question.** What must be seen before the list, what can wait one tap, and what must never be hidden?

| Whole routes in view | 320 by 568 | 390 by 664 | 430 by 740 | Why not |
| --- | --- | --- | --- | --- |
| Today | 0 | 0 | 1 | |
| A. Controls under the list | 1 | 3 | 4 | You read "+0.50" before you know it is for a year, and the controls sit where nobody looks |
| B. One line for everything | 1 | 2 | 3 | Changing the time takes three taps, and it is the switch that changes every number |
| C. Time in view, the rest one tap away | 1 | 2 | 3 | The label was cut off |
| **D. C with a shorter label and Pay with on one line** | 1 | 2 | 3 | Picked. It moves the list 22px higher than C at 390 |

Measured with 10 SOL typed, at the top of the page, on live rates.

**What it costs.** Sort and Top rated or All routes take two taps where they took one. The token pictures leave Pay with on phones under 480 wide. At 320 the label is "Top". With the phone's keyboard open (about 374 tall) no design shows a route.

**Found on the way.** Every dialog and sheet on the site lost the keyboard's place when it closed. Five were tried, all five fell to the top of the page. The patch fixes that in the two shared components. On the production build my first check failed three times out of four: it had opened the Getting started card, not the pop-up it meant to test. A test should say what it tested.

**Checked.** `/app` on all 18 screens in Night and Aurora, types, type scale, shapes, tokens, and the sheet by keyboard. Not checked: a production build, a real phone, the Getting started tour, any person.

**The pop-up fix is live** (pull request 275). **The layout is not.** `evaluations/2026-12-28-routes-first.patch` applies to `2956f58`. The Android app would need the same change. The layout is the owner's decision.
