# Button

Two buttons: teal for the one main action on a screen, framed for everything else.

- `.btn-teal`: `primary` fill, `primary-foreground` label, 48px tall (52px for the deposit button). One per screen: Deposit, Launch app ↗, Review split.
- `.btn-frame`: a `frame` border on no fill. On hover the border turns `gilt` and the fill `secondary`.
- `.btn-sm`: 36px tall with a 13px label, for rows and toolbars.
- Labels are 15px Inter semibold in sentence case and say what happens: "Reroute", "Alert me about Jito". Every way into the app reads "Launch app ↗".
- Disabled: 50% opacity and a label that says what is missing ("Enter an amount").
- The `frame` border is 1.9:1 on `card`, under 3:1 for a control border, so a framed button always has a clear text label.
