# Segmented

Two to four choices in a sunk track that switch what a view shows: Top rated or All routes, Safety Score or APY, 1M,
6M or 1Y, Light or Dark.

- Markup: a `.segmented` track with a size class, holding one `.pill` per choice. The size class sits on the track and
  passes to every segment: `pill-36` in the open, `pill-32` on a panel's header or in a toolbar, `pill-28` in the
  admin.
- The track: `plate` fill, a 1px `border` line, 2px of padding and a 2px gap. Its corner is the segments' corner plus
  3px (7px around a 32px segment, 9px around a 36px one), so the curves share a centre. Never set it by hand.
- Segments: `small` (13px) Onest medium. Off: `muted-foreground`, `foreground` on hover. On: a fill and `foreground`
  text, plus a 1px `border` ring and a faint shadow from the track's rule, so it reads as a raised tab.
  - The fill is `secondary` in the open (Settings' theme, the consent banner, the horizon toggle) and `card` on a
    tinted header or inside a card (the route list's View and Sort, Pay with, the token toggle, the split's size).
  - Match's "How long will you leave it?" is the one bold version: `pill-44` at full width on a `background` track,
    the picked segment `foreground` with `background` text, `body` semibold.
- Hover and selection change colour and fill only, never weight, size or padding. Colour changes take 150ms.
- Sliding: the horizon toggles and the chart's range use `SlidingToggle`. Its segments are equal widths
  (`inline-grid auto-cols-fr`); a `.glide` layer holds a copy of the labels on the picked fill, cut to the picked
  segment with `clip-path`, and moves to the next pick over 200ms ease-out. Nothing slides under reduced motion.
- Use it only when every choice fits on one line at phone width. Five or more choices, or long labels, belong in a
  menu.
- Keyboard and screen readers, two patterns:
  - A view or sort switch is a `group` with an `aria-label`, each segment a button with `aria-pressed` ("Routes to
    show", "Sort by", "How long").
  - A setting or a pick from a set is a `radiogroup` of `role="radio"` buttons with `aria-checked` (Theme,
    Analytics, "You get", "Reroute to").
  - Give a short label its full words: "1M" is `aria-label="1 month"`.
- The theme toggle shows no pick until the page has mounted, so it never flashes the wrong theme.

Code: `.segmented` and `.glide` in `frontend/app/globals.css`; `frontend/components/ui/sliding-toggle.tsx`;
`frontend/components/app/safety.tsx` (`ViewToggle`, `SortToggle`), `live-quotes.tsx` (`HorizonToggle`),
`ThemeToggle.tsx`, `token-toggle.tsx`, `pay-with.tsx`, `match.tsx`, `route-detail.tsx`.
