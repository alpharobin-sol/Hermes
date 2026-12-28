# When it breaks, 28 December 2026

The second half of the walk through Hermes: alerts, Portfolio, Settings and Withdraw, with things broken on purpose. Run locally at `5e180f4` on a 390 by 664 phone, with a stand-in wallet that signs nothing. **Claude did this alone. No person was watched.** Severity runs from 1, cosmetic, to 4, stops a release.

| # | What happens | Severity | In the patch |
| --- | --- | --- | --- |
| 1 | **A dead end at the last step.** The connection drops as a review opens. It says "Failed to fetch", the button is off, and nothing on the screen asks again. The same in Deposit, Pay with, Withdraw and Reroute | 3 | Yes |
| 2 | An empty portfolio shows $0.00, "Not known for these positions yet" when there are none, and $0.00 saved. The way to a first route is a small link under them, below the screen | 2 | Yes |
| 3 | A half-typed email turns the button off and gives no reason | 2 | Yes |
| 4 | A wallet with too little SOL reads "Insufficient balance" and nothing says what to do next | 2 | No. The answer (receive SOL, pay with another token) needs the owner |

**What works:** Portfolio with no wallet says what it is for and that Hermes never sees keys. A failed portfolio keeps the wallet's balances and offers Try again. Blocked notifications get three steps and two other ways, email and Telegram. The email form says what is kept. The Android app asks for a new quote every 15 seconds, so problem 1 is not there.

**The fix for 1.** One shared call to Hermes (`lib/api/ask.ts`) tells "no answer" from "no". No answer says so in the words the Android app uses, and the button becomes Try again. A refusal, such as a deposit over the cap, keeps its own words and no Try again, since asking again would only repeat it.

**Checked on a production build:** the network cut and then back in Deposit, Pay with, Withdraw and Reroute, each quoting again after Try again. `/app` and `/app/portfolio` on all 18 screens in Night and Aurora. Types, type scale, shapes, tokens. The email box and the empty portfolio were looked at on the development build. Not checked: Split and Gift with the network cut, a real phone, any person.

**Not live.** The fixes are in `2026-12-28-app-fixes.patch`, with those from `2026-12-28-eyes-closed.md`.
