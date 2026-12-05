# Plaque

A double-rule frame like an inscription plaque: the surface for every panel that holds live content.

Markup: an outer `.plaque` (a `frame` line, `card` fill, a 4px `mat`, `radius-card` 24px) holding one `.plaque-inner` (a `hairline` rule, `radius-inset` 20px: the outer curve less the mat, so both share a centre). Add `.arch` to the outer element for the fresco's arched top, and set `--arch` to one of `arch-44`, `arch-72`, `arch-80` (default), `arch-96` or `arch-120`. The inner rule follows the arch 4px in and clips what it holds.

- Use it for the rate board, the deposit panel, dialogs, the hero and the route page header.
- Arch the landing page's cards and hero. Keep the app's working panels flat.
- Deep arches on narrow cards, gentle ones on wide panels. Centre content under a deep arch.
- The consumer supplies the content and the padding inside `.plaque-inner`.
- Put `shadow-plaque` under a hero plaque on plaster. No other shadow.
