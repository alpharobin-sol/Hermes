# PillField

A box that holds a pill, like the amount box around the token pill. Its curve follows the pill's, so the two share a centre.

- Markup: `.pill-field` with the pill's size class (`pill-field pill-40`), the frame as a 1px `input` line on the `background` fill, and the pill inside at the end.
- The concentric rule: the same gap above, below and on the pill's side (`--field-gap`, 10px by default), and a corner of the pill's radius plus that gap plus the 1px frame. Around a 40px pill with a 10px gap that is 31px: the box is a pill itself. Around the phone's 44px pill with a 12px gap it is 35px.
- The optical end: the side that holds the number gets its base padding (`--field-px`, 16px) plus the corner times (1 − π/4), the same add a pill's text side gets. A line of text that runs to the far edge (the phone's "Balance") adds the same amount there.
- On desktop it is one row: the number, then the token pill. On phones it is two rows: "You deposit" and the balance, then the number and the token pill in the corner below, where its round end sits in the field's curve.
- The number is Inter semibold in tabular figures, 34px (`display-sm`). The placeholder takes `placeholder`.
- While you type, the frame turns `ink`. The input draws no outline of its own, so the field's frame is the one focus mark.
- The token pill is a framed `.pill` on `card`, its token logo an icon circle. On phones it opens the token sheet, so it is a button with a chevron and says so in its label ("SOL. Change token").
- Never set the field's corner by hand, never give it padding utilities, and never put a pill in a box with a fixed step like `radius-field`: the curves stop matching.
- Code: `frontend/app/globals.css` (`.pill-field`), `frontend/components/app/deposit-panel.tsx`, `mobile-deposit.tsx`.
