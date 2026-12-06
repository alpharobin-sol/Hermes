# Dialog

The last step before you sign: deposit, withdraw, Reroute, split. A plaque that floats over the page. On phones a choice from a short list (the token) rises as a bottom sheet instead. From 1024px that choice is a dropdown under the deposit panel's token pill, framed like the menu card (`frontend/components/app/token-picker.tsx`).

## Dialog

- Markup: `.dialog` holding a `.plaque-inner`, then `.dialog-header`, `.dialog-body` and a `.dialog-close` button. The overlay under it is `.dialog-overlay`.
- The frame is a plaque: a 1px `gilt` line, the `card` fill, a 4px mat (`mat`) and the inner hairline. The corner is `radius-card` (24px) outside and `radius-inset` (20px) inside, so both curves share a centre. The shadow is `shadow-dialog`.
- It is at most 452px wide and scrolls inside when it is taller than the screen (100dvh less 4rem).
- The header: the route's logo at 44px, the title in Cormorant bold at `heading` (26px), and one line under it in `small` muted, the route's type only ("Liquid staking"). A hairline sits under the header.
- The body pads 20px with a 16px gap. In order: what you put in and what you get (boxes at `radius-field`, the second framed in `gilt` on `accent`, a 36px circle on the seam between them with an arrow, its 4px ring in the dialog's fill: never a diamond), the details as label and value rows, live notices only, then the one main button.
- Keep it short (owner's call, 6 Dec 2026): nothing a reader doesn't need to sign. No horizons, no standing risk line, no beta notice. A notice shows only what is true now: a reserve nearly all borrowed, little that can leave, a recent incident, a first deposit's rent, an error.
- One teal button per dialog: `btn-teal pill-52` at full width ("Confirm deposit"). Once a deposit lands it turns into a framed Done. A line under it says Hermes builds and you sign.
- The close button sits 20px in from the top right corner, a 16px X at 70% opacity that goes full on hover, with "Close" for screen readers. Escape closes it too, and focus goes back to the button that opened it.
- The overlay is black at 50% with an 8px blur. Both fade in over 200ms, and the dialog grows from 95%, under the 300ms motion rule.
- Never put two teal buttons, a second dialog, or a step that needs scrolling back up inside one.

## Bottom sheet

- Markup: `.sheet` with a `.sheet-handle`, a `.sheet-close`, a `.sheet-head` (`.sheet-title`, `.sheet-desc`) and its rows. The overlay is `.sheet-overlay`.
- It rises from the bottom edge over 200ms: a `gilt` line on top, `radius-card` on the top corners only, the `card` fill and `shadow-sheet`. It never covers more than 85% of the screen, and it pads for the phone's home bar.
- The handle is 40 by 4px in `frame`, 10px under the top edge. The close is a 44px circle 12px in from the top right, its X 18px in `muted-foreground`, so a thumb can reach it.
- The title is Cormorant bold at `heading`, the line under it `small` muted, 4px apart.
- Rows are a `radiogroup` of `role="radio"` buttons, 14px by 16px in, a `row-line` between them. The picked row takes the `accent` fill and a check in `ink`. The 36px token logo leads, then the symbol in `body` semibold and its name and route count in `small` muted.
- Its overlay is umber (`rgb(43 20 14 / 0.6)`), with no blur.

## Code

`frontend/components/ui/dialog.tsx`, `frontend/components/ui/sheet.tsx`, `frontend/components/app/deposit-dialog.tsx`, `withdraw-dialog.tsx`, `move-dialog.tsx`, `split.tsx`, and the token sheet in `mobile-deposit.tsx`.
