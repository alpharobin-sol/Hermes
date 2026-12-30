# Training progress

> Corrected by the owner on 27 December 2026. The vase direction from session 1 is dropped. Read `lessons-learned/2026-12-27-correction.md` first; where anything below differs from it or from the skill, they win.

One long day of work, in four rounds. **Status: graduated on 27 December 2026 to production work with a reviewer, not to unsupervised work.** See `GRADUATION.md`.

## Projects

Redone in the third round, 27 December 2026. Everything hangs on one invented product, **Neap**, a tide app for sea swimmers, so each piece had to agree with the others. The name has not been checked for trademarks.

| # | Project | State |
| --- | --- | --- |
| 1 | Premium brand identity | Done, two rounds: Neap, `portfolio/neap/guide.html` |
| 2 | Landing page | Done, three rounds: `portfolio/neap/index.html` |
| 3 | Financial dashboard | Done, two rounds, on real Hermes data: `portfolio/month` |
| 4 | Mobile app interface | Done, three rounds: `portfolio/neap/app.html` |
| 5 | Illustration collection | Done: four plates, a week in seven panels, a repeat, Pat's six states, in `portfolio/illustration-neap` |
| 6 | Icon system | Done: twelve icons |
| 7 | Mascot | Done: Pat, a limpet whose states are the tide's |
| 8 | Product photography campaign | Done as renders: three posters, two site pictures, a swim cap. No camera was used |
| 9 | Cinematic introduction | Done: 20 seconds, with an original score |
| 10 | Animated identity | Done: the last scene of the film, and the site's first screen |
| 11 | Interactive 3D | Done: the Tide Post on the site. Tested on software rendering only |
| 12 | Design system | Done, small: tokens, contrast, and five typed parts with tests in `portfolio/parts` |
| 13 | Accessible data visualization | Done: the tide chart and the month board, each with keyboard, spoken values, a second channel beside colour; the board has a table |
| 14 | Redesign of a poor interface | Done: `portfolio/booking`, before and after. The bad version was made up for the exercise |
| 15 | Complete digital product | Done as a prototype: Neap runs on eight days of stored NOAA predictions for one place |

Three fresh reviewers (each another Claude, shown only the running pages, no earlier scores) have scored it. Our own rubric can't go past 89 without people testing, a screen reader and a real phone.

| Page | First | Second | Third |
| --- | --- | --- | --- |
| Landing | 74 | 76 | 75 |
| App | 76 | 76 | 77 |
| Guide | 68 | 73 | 68 |
| Dashboard | 72 | 70 | 69 |
| Booking | 77 | 70 | 73 |

Faults were fixed between rounds, and new ones were found each time, so the numbers did not climb. The guide's 68 was mostly one overflow bug, fixed since, and the versions here have not been scored again. All three praised the same thing, the rule that ties the mark, the type, the product and the voice to the tide, and said the pages run a step behind the idea. The brief sets 90 as a target, not a pass mark as this file once said. It was not reached. The final examination is in `GRADUATION.md`.

## Case studies

**Fifty of 50.** Six in `case-studies/STUDIES.md`, forty-four in `case-studies/STUDIES_2.md`, each with measured, seen and inferred facts marked apart. Forty-four of them come from one day of automated captures looked at by eye: six scroll positions on a computer and one phone screen, not a task done on the site. Twenty-one more were tried and are listed there as not counted, with why.

## Gaps that matter most

1. No person has used or judged any of this. The app needs three swimmers and the dashboard three depositors.
2. No real camera, no real phone, no real-device frame rate.
3. Hand drawing and character animation beyond one simple creature.
4. The film's sound was checked by measurement, not by ear.

## After graduation

**28 December, psychology and UX.** Read the methods, then used Hermes instead of looking at it. Eight problems, seven fixed and live the same day. Still Basic: it stays there until five people have been watched.

**28 December, layout on small phones.** Three layouts built in the real app and measured, then a fourth from the best. Two whole routes in view where there were none. In `portfolio/routes-first`. Not live.

**28 December, when it breaks.** Alerts, Portfolio, Settings and the reviews, with the network cut. Four problems, one a dead end at the last step. Three fixed, live on 29 December.

**28 December, eyes closed.** A deposit by keyboard and announcements alone. Six problems, three serious. Five fixed, live on 29 December. Still no real screen reader and no real person.

**28 December, speed.** A cheap phone on a slow signal. Loading passes. Picking a route went from 392 to 56 milliseconds, live on 29 December. No real phone yet.

## Next

Real Hermes work, one piece at a time, with the owner's notes going into `lessons-learned/`.
