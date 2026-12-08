# Amount field

Where you type how much: a framed field holding the number and the token button, a label and your balance above it,
and quick amounts below.

- Markup: `.pill-field` with the token button's size class (`pill-field pill-40`), a 1px `border` line on the
  `background` fill, the input, then the token button at the end.
- Concentric corners: the field pads 6px around the token button (`--field-gap`), and its corner is the button's
  corner plus that gap plus the 1px frame: 6 + 6 + 1 = 13px around a 40px button. The side with the number takes 14px
  plus the optical end (`--field-px` and the corner times 1 − π/4). The field is about 54px tall.
- The number: Onest semibold at `heading` (26px) in tabular figures, `inputmode="decimal"`. The placeholder "0.00" is
  medium in `placeholder`.
- Focus: the field's line turns `teal` while the input has focus (`has-[input:focus]:border-teal`). The input draws no
  outline of its own, so the field's frame is the one focus mark.
- Above it: the label in `label-caps` ("Amount", "You deposit") and on the right one of three things, in `small`
  `muted-foreground`: "Balance 4.20 SOL" as a button that fills in the most you can deposit, "Reading balance", or
  "No wallet needed" before a wallet connects.
- Below it, with a wallet: 25%, 50%, 75% and Max as `pill-28` buttons sharing the width, `secondary` and muted, the
  picked one `hairline` with `foreground` text. Without a wallet: "Try" and three example amounts in the same style,
  each with `aria-pressed`.

## Token button and menu

- The button: `pill pill-40` with the token's logo as `.pill-icon`, the symbol in `body` semibold and a 16px chevron
  in `muted-foreground`. `card` at rest, `secondary` on hover and while open; the chevron turns over 150ms. Its label
  says what it does: "SOL. Change token". With one token it's a plain label, not a button.
- The menu drops under the field at the field's full width: `rounded-card`, a `gilt` line, `card` fill, 4px inset and
  `shadow-menu`, fading in as it slides 4px down. Rows are `rounded-row`: a 32px logo, the symbol in `body` semibold,
  the name in `small` muted, the balance once a wallet connects, and a check on the picked row. The picked row is
  `secondary`; hover and keyboard focus are `plate`.
- Keyboard: arrow keys on the button open the menu at the first or last token; inside it the arrows, Home and End
  move, Escape closes and returns focus, Tab closes. `role="menu"` with `menuitemradio` rows and `aria-checked`.
- Phones get the same menu. There is no token sheet.

## Where

- Compare's query bar, with "Held for" beside it once the bar is wide enough.
- The deposit preview on phones, as "You deposit", with the token fixed.
- The homepage's wallet-free comparison, with the token as plain text.

Never set the field's corner or padding by hand, and never put the button in a box with a fixed corner like
`rounded-field`: the curves stop matching.

Code: `.pill-field` in `frontend/app/globals.css`; `frontend/components/app/compare/query-bar.tsx`, `token-picker.tsx`,
`compare/deposit-preview.tsx`; `frontend/components/site/home-compare.tsx`.
