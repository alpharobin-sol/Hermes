# Type

Two families, one job each. Source Serif 4 Display speaks; Onest works. Sizes come from the ten steps in the brand
book (`text-micro` to `text-hero`), and `npm run check:type` fails on anything off them.

- Headlines: `font-display` with `font-medium` (500), Source Serif 4 at its display cut, lining figures, tracked
  -0.02em. The homepage headline (`text-display`, `text-display-lg` from 640px, `text-hero` from 1024px), page titles
  on the site (`text-display`, `text-display-lg` from 768px), section heads on the homepage, the route pages and in the
  footer, error pages, and the onboarding card's titles (`text-display-sm`). `text-balance` on every one.
- Never set the serif on a number, a button, a label or anything in a money flow: the deposit, withdraw, Reroute,
  split and review dialogs are Onest throughout.
- Body: Onest 400 at `body` (15px), `lead` (17px) for an intro under a page title. Second lines, sources and notes at
  `small` (13px) in `muted-foreground`.
- `.eyebrow`: a short label over a headline. Onest 600 at `micro` (11px), capitals spaced 0.06em, in `ornament`
  (oxblood by day, a pale terracotta at night). On the hero and footer field it takes `text-hero-ivory-muted`. A 6px
  square can lead it in `ornament`, or terracotta on the field. Page titles take one ("Routes", "Brand guide"),
  sections on the homepage and footer take one with the square ("Your funds", "Developers", "Before you deposit").
- `.label-caps`: the same capitals in `muted-foreground`. Column heads, field labels, the caption on a feature card
  ("Held for", "Top rated APY").
- `.eyebrow-pill`: the eyebrow in a 28px chip on `card` with a `border` line and 4px corners. Kept in the system but
  unused on any page today; reach for it only when a label has to sit apart from the text around it.
- `.figure`: tabular lining figures with the case-sensitive forms, never wrapping. For every number that sits in a
  column or refreshes in place: rates, amounts, fees, counts. The whole page already sets tabular figures; `.figure`
  also stops a number breaking across lines.
- Type every word in sentence case. The capitals come from the class, so screen readers and copied text keep the words
  as written.
- One eyebrow per heading. Never an eyebrow on its own, and never two levels of capitals stacked.
- No italic. 600 is the heaviest weight in the interface.

Code: `.font-display`, `.eyebrow`, `.label-caps`, `.eyebrow-pill` and `.figure` in `frontend/app/globals.css`. Fonts
load through `next/font` in `frontend/app/layout.tsx` from `frontend/app/fonts` (SIL Open Font License 1.1).
