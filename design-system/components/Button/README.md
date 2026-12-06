# Button

Every button is a pill, its radius half its height. Teal for the one main action on a screen. Inside the app's panels a secondary button is a fill (`.btn-soft`); framed (`.btn-frame`) is for a button in the open (the app header's Connect wallet), in a dialog, or one that undoes something (Disconnect). The landing and route pages' header keeps a teal Launch app ↗, so the way into the app shows at once (owner's call, 6 Dec 2026).

- `.btn-teal`: `primary` fill, `primary-foreground` label. One per screen: Deposit, Launch app ↗, Review split.
- `.btn-frame`: a `frame` border on no fill. On hover the border turns `gilt` and the fill `secondary`.
- `.btn-soft` (6 Dec 2026, the design audit: fewer outlines): the `secondary` fill with no line, `hairline` on hover. Withdraw and Reroute in Portfolio, Route page and Retry in the app, the alert settings' Turn on, Add and Link. Chips and toggles in a panel follow it: off is the `secondary` fill, on the `hairline` fill with `foreground` text (the 25% to Max chips, Split, Alert me about Jito).
- `.pill`: the shape alone, for toggles, tabs and chips that carry their own colours.
- Size classes set the height, the padding and the icon circle: `pill-20` (tags), `pill-28`, `pill-32`, `pill-36` (rows and toolbars, 13px label), `pill-40` (the default), `pill-44`, `pill-48` (landing page, wallet rows), `pill-52` (a dialog's deposit button). Never `h-*` or `px-*` on a pill: `npm run check:shape` refuses it.
- The pill rules, after Diego Haz:
  - I. Concentric icon: an icon in a circle (`.pill-icon`: a wallet, a protocol's logo) sits in the round end with the same gap on top, bottom and side. A negative margin pulls it in: the gap less the padding and the frame. Once a wallet connects, the header's wallet button puts that wallet's own icon in this circle, the way Titan's does.
  - II. Optical end: the curve eats the corners, so a text side gets the radius times (1 − π/4) more padding. The real radius, half the height, never 999px.
  - III. Either side, or none: the edges sit on `:first-child` and `:last-child`, so the rules hold when the icon moves to the end or leaves. Wrap the label in a span beside an icon circle.
- A button holding only an icon is a circle (`rounded-full` with `size-*`), so the icon is concentric by construction.
- Toggles are pills in a pill: a `.segmented` track with a 2px mat, its curve the pills' plus the mat and the frame.
- A field around a pill (`.pill-field` with the pill's size class, like the amount box around the token pill) keeps the same gap on top, bottom and the pill's side, and its corner is the pill's radius plus that gap and the 1px frame: 31px around a 40px pill with a 10px gap. The text side takes the optical end.
- Labels are 15px Inter semibold in sentence case and say what happens: "Reroute", "Alert me about Jito". Every way into the app reads "Launch app ↗".
- Disabled: 50% opacity and a label that says what is missing ("Enter an amount").
- The `frame` border is 1.9:1 on `card`, under 3:1 for a control border, so a framed button always has a clear text label.
