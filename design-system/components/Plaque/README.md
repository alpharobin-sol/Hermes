# Plaque

A double-rule frame like an inscription plaque: the surface for every panel that holds live content.

Markup: an outer `.plaque` (a `frame` line, `card` fill, a 4px `mat`, `radius-card` 24px) holding one `.plaque-inner` (a `hairline` rule, `radius-inset` 20px: the outer curve less the mat, so both share a centre). Add `.arch` to the outer element for the fresco's arched top, and set `--arch` to one of `arch-44`, `arch-72`, `arch-80` (default), `arch-96` or `arch-120`. The inner rule follows the arch 4px in and clips what it holds.

- Use it for dialogs, sheets, the menu card, the Getting started cards, the hero, the landing page's cards and the route page header.
- The app's working columns (the routes, the picked route, the deposit, Portfolio, Settings) use `.panel` instead (6 Dec 2026, the design audit: fewer outlines): the `card` fill, `radius-card`, no mat and no inner rule, with one `hairline` edge in Aurora and none in Night, where the fill alone parts it from the page (the 1px stays, clear). What a panel holds separates by fill and space: rows are fills (`accent` when picked, `plate` on hover), boxes inside are `background` or `plate` fills, and no rule runs between sections. Tables keep their row lines and notices keep their border.
- Arch the landing page's cards and hero. Keep the app's working panels flat.
- Deep arches on narrow cards, gentle ones on wide panels. Centre content under a deep arch.
- The consumer supplies the content and the padding inside `.plaque-inner`.
- Put `shadow-plaque` under a hero plaque on plaster. No other shadow.
