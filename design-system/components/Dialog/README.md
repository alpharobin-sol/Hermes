# Dialog

The last step before you sign: deposit, withdraw, Reroute, Pay with and split. A framed card that floats over the
page and says exactly what will happen, how many times your wallet will ask, and what to do if you stop half way.

## Frame

- `DialogContent` with `max-w-[452px] rounded-card border-gilt bg-card p-1 shadow-dialog`, holding a `.plaque-inner`
  that scrolls when the dialog is taller than the screen (100dvh less 4rem). See Card, Framed.
- Overlay: black at 50%, no blur. The dialog fades and grows from 95% over 200ms; the overlay fades over 150ms.
- Close: a 16px X, 20px in from the top right, inside a 36px round target: muted, and on hover the foreground on
  the secondary fill. "Close" for screen readers. Escape and a click on the overlay close it too; focus stays inside
  while it's open and goes back to the button that opened it.
- Header: `border-b border-hairline p-5 pb-3.5`, the route's logo at 44px, the title in Onest semibold at `heading`
  (26px) and one line under it in `small` `muted-foreground`: "Deposit into Jito" over "Liquid staking". Split and
  Match have no logo. Never the serif in a money flow.
- Body: `p-5` with a 16px gap.

## The deposit review

In order: what you put in and what you get, the quote's age, the paths Hermes compared, the terms, live notices, then
one button.

- "You deposit" on `background` with a `border` line, "You receive" on `accent` with a `gilt` line and the amount in
  `teal`; both `rounded-field`, the label in `label-caps`, the amount at `heading`. A 36px circle sits on the seam
  between them with a down arrow, its 4px ring in the dialog's fill.
- The quote's age: "Live quote, 4 s ago." with Refresh; "Stale quote" in `warning` after 30s for a swap (120s for a
  direct deposit), when the button becomes "Get a new quote"; a destructive notice with "Try again" when it fails.
- The terms (`ReviewTerms`): a `dl` under a hairline, label left in `muted-foreground`, value right in medium, a
  `micro` note under some. Safety Score with what it leaves out, Exit, Limit while in beta, Hermes fee "None", Network
  costs "Paid in SOL", and Wallet approvals.
- Notices only for what is true now: a reserve nearly all borrowed, little that can leave, a first deposit's rent, an
  error. See Notice.
- One `btn-primary pill-44` at full width: "Confirm deposit", then "Approve in wallet...", "Confirming...". Once it
  lands it turns into a framed Done. A line under it: "Hermes builds the transaction. Your wallet signs it."

## Wallet approvals: one, two or three

A withdrawal into another token, a Pay with deposit and a Reroute can take more than one signature: Kamino Lend SOL to
Kamino Lend USDC is a withdraw, a swap and a deposit. The count is the built transaction's, never a fixed number.

- The list (`ApprovalSteps`): "Wallet approvals" and the count, then one `rounded-row` per signature on `background`
  with a `hairline` line. A 24px marker (the number while waiting, a spinner while building, in the wallet or
  confirming, a teal check once confirmed, a red X when declined or failed), what it carries ("Withdraw", "Swap and
  deposit"), its state in words on the right (Waiting, Building, In your wallet, Confirming, Confirmed, Declined,
  Failed; "Not started" after a stop), a `micro` line per leg and a Solscan link once confirmed. The list is
  `aria-live="polite"`, and each row says "Signature 2:" to screen readers.
- A count that changed (`ChangeNote`): if the build needs a different number of signatures from the quote, or from
  the plan after step 1, the wallet stays shut and a `role="status"` box on `secondary` with a `frame` line says so:
  "Changed since the quote", "From 3 signatures to 2." and why, then any one-time account rent and Jito tip, then
  "Nothing is signed yet. Your wallet opens when you sign." The button becomes "Sign and reroute" (or withdraw, or
  deposit).
- Stopped part way (`PartWay`): a later step declined or failed. The same box, with a red alert icon and "You declined
  step 2 of 3 in your wallet. Nothing from step 2 was sent." (or "Step 2 of 3 didn't go through." and the reason).
  Then three parts under `label-caps` heads: Done (each confirmed step, with its transaction), In your wallet now
  (the token and amount, "About" when it's an estimate), and What you can do (try the step again, or leave the token
  in your wallet), ending "Nothing happens until you choose." Two buttons: "Try step 2 again" and a framed "Leave it
  in my wallet". Funds are never described as lost, and nothing retries on its own.
- Every state is in the review fixtures (`/app/review-fixtures`), tested without a wallet or funds.

## Bottom sheet

On phones the Alerts guide rises from the bottom instead: `rounded-t-card`, a `gilt` line on top, `card` fill,
`shadow-sheet`, at most 85% of the screen and padded for the home bar, over the same black 50% overlay. A 40 by 4px
handle in `frame`, a 44px close button 12px in from the top right. It slides up over 200ms.

## Rules

- One primary button per dialog. Never a second dialog on top, and never a step that needs scrolling back up.
- Keep it short: nothing a reader doesn't need to sign. No standing risk line, no beta banner.
- The wallet opens only from a button the person pressed, after they've seen the count and any rent or tip.

Code: `frontend/components/ui/dialog.tsx`, `ui/sheet.tsx`; `frontend/components/app/deposit-dialog.tsx` (`SeamArrow`,
`Notice`), `withdraw-dialog.tsx`, `move-dialog.tsx`, `pay-dialog.tsx`, `split.tsx`, `review-terms.tsx`
(`QuoteStatus`, `ReviewTerms`), `approval-steps.tsx` (`ApprovalSteps`, `ChangeNote`, `PartWay`);
`frontend/app/(app)/app/review-fixtures/page.tsx`.
