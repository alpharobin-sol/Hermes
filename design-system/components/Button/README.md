# Button

Quiet controls with small corners. Ink is the one primary action on a screen; everything else is a frame, a fill or a
link. Every button takes a size class (`pill-20` to `pill-52`), which sets its height, its padding and the size of an
icon inside it. Never `h-*` or `px-*` on a button: `npm run check:shape` refuses it.

## Kinds

| Class | Rest | Hover | Disabled |
| --- | --- | --- | --- |
| `.btn-primary` | `primary` fill (ink by day, parchment at night), `primary-foreground` label, semibold | `primary` at 90% | 45% opacity, not-allowed cursor |
| `.btn-frame` | a 1px `gilt` line, no fill, `foreground` label | line at `foreground` 40%, `secondary` fill | 50% opacity |
| `.btn-soft` | `secondary` fill, no line | `hairline` fill | 50% opacity |
| `.pill` | the shape alone, for chips, tabs and toggles that carry their own colours | | |

- One `.btn-primary` per view: "Review deposit", "Compare routes", "Sign and reroute".
- `.btn-frame` for the second choice beside it ("Leave it in my wallet", "Done") and for the wallet button in the
  app header. A frame that ends something takes the destructive colours: `border-destructive-line text-destructive
  hover:bg-destructive-surface` ("Disconnect" in Portfolio).
- `.btn-soft` for actions inside a panel that sit among content: Withdraw and Reroute in Portfolio, Turn on, Add and
  Link in Alerts, Route page, Help me choose.

## Sizes

Corners come from `--control-r`: 4px at 32px and below, 6px from 36px up. Never a full pill.

| Class | Height | Label | Where |
| --- | --- | --- | --- |
| `pill-44` | 44 | `body` | A dialog's main action and the deposit preview's button, full width; onboarding steps; admin sign-in |
| `pill-40` | 40 | `body` | Page-level buttons: the wallet button, error and 404 pages, the route page's Deposit, the hero and footer |
| `pill-36` | 36 | `small` | Actions inside a panel, the site header's links and Launch app |
| `pill-32` | 32 | `small` | Toolbar buttons: Help me choose, Try again under a chart, the inline Reroute |
| `pill-28` | 28 | `small` | Quick amounts (25%, 50%, 75%, Max), Refresh |
| `pill-20` | 20 | `micro` | Tags in a route row (see Tag) |

`pill-48` and `pill-52` exist but nothing uses them today. A button with no size class falls back to 40px.

## Icons

- Lucide outline icons, `size-4` on 40 and 44, `size-3.5` on 32 and 36.
- An arrow goes after a label that takes you somewhere (Compare routes, Launch app, Open Portfolio). An icon that names
  the action goes before it (Wallet, Download, RotateCw). While a wallet signs, a spinning `Loader2` leads the label.
- `.pill-icon` is a round image at the size's icon step: a wallet's logo, a token's logo. It sits in the end of the
  button with the same gap on top, bottom and side, whichever end it's on. Wrap the label in a span beside it.
- `.pill-end` is a non-round end piece at the icon's height (the Split switch's track).
- An icon-only button is a circle (`rounded-full` with `size-*`: 36 to 44) with a label for screen readers. `.btn-round`
  (8px corners) is the older square version, used once in the route list's toolbar.

## Words

- Sentence case, starting with a verb, saying what happens: "Review deposit", "Get a new quote", "Sign step 2".
- While something runs, the label says so and ends in three dots: "Approve in wallet...", "Sending...".
- A blocked button says why in its own label instead of greying out silently: "Enter an amount", "Insufficient
  balance", "Keep some SOL for fees", "Deposits paused", "Checking live rates".

## States

- Focus is the global 2px `ring` outline (teal), 2px out. No button draws its own.
- Hovers change a fill or a line over 150ms, never a weight, a size or padding.
- A label that wraps at large text sizes makes the button taller (`min-height` with 4px top and bottom), never clipped.
- A double click never selects a button's label.

Code: `.pill-20` to `.pill-52`, `.btn-primary`, `.btn-frame`, `.btn-soft`, `.btn-round` in `frontend/app/globals.css`.
Used across `frontend/components/app` (deposit, withdraw, move, pay and split dialogs; `deposit-panel.tsx`;
`portfolio.tsx`; `alerts.tsx`) and `frontend/components/site`.
