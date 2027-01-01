# Card

One fill and one hairline. Every surface that holds content is a card on the page's `background`; what it holds is
separated by space, a hairline or an inset fill, never by another box.

## Panel

- `.panel`: `card` fill (white in light, #231610 in dark), a 1px `border` line
  (in dark it runs from gold at the top to `frame`, over a faint gold wash at the head), `rounded-card` (16px) and
  `shadow-card` (a 1px drop in light, a faint gold top light in dark). No padding of its own.
- A head: `border-b border-hairline px-4 py-4` (`md:px-5`), the title in `title` (20px) Onest semibold, a note or a
  control on the right.
- A body: `p-4` to `p-5` with a 16 to 20px gap in the app; `p-5` to `p-6` in Portfolio and Settings.
- Rows inside: `row-line` between them (`border-b` or `divide-y`), the last row with none, `plate` on hover.
- Where: Compare's route list, query bar and deposit preview, the picked route's detail, Portfolio, Settings, the
  homepage's comparison and score panels, the route tables. The homepage's comparison adds `shadow-plaque`, the one
  place that shadow appears.

## Plate

- An inset surface inside a card: `rounded-field` (12px) on `plate` (#FAF7F2, #1B0F0B in dark), usually
  `px-4 py-3`. A figure that leads the card, a summary, a channel row in Alerts.
- Also the fill for table heads, stat strips (`border-y border-hairline bg-plate`) and a row's hover.

## Framed

- What floats over the page: the money dialogs, the menu, the token menu, Docs search, the wallet list and the
  onboarding tour. An outer `rounded-card border border-gilt bg-card p-1` holds a `.plaque-inner`, which takes the
  same corner; content pads inside it. The 4px gap and the stronger `gilt` line set it apart from the page's panels.
- It takes a shadow for its height: `shadow-menu` for a menu, `shadow-dialog` for a dialog.

## Rules

- Corners: 16px for cards and dialogs, 12px for anything inside one, 8px for rows and menu items. `rounded-panel`
  (20px) is for a wide surface that holds cards (the admin's plate, the hero field from 768px).
- Never a card inside a card: inside, use a plate, a hairline or space.
- No gradients, glows or glass on a card. Glass is the site header's alone.
- `.plaque` (the old name, now `rounded-card border bg-card`) survives on the admin sign-in and the cookie banner;
  `.arch` is retired and only rounds the top corners.

Code: `.panel`, `.plaque`, `.plaque-inner`, `.arch` in `frontend/app/globals.css`; panels in
`frontend/components/app/compare/route-list.tsx`, `deposit-preview.tsx`, `query-bar.tsx`, `route-detail.tsx`,
`portfolio-page.tsx`, `settings-page.tsx`; framed cards in the dialogs, `layout/app-menu.tsx` and `token-picker.tsx`.
