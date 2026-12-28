# Eyes closed, 28 December 2026

A deposit through Hermes using only the keyboard and only what a screen reader would be told. A script recorded each thing that took focus, by the name the browser gives it, and each line in a live region. **No real screen reader and no blind person was involved.** Severity runs from 1, cosmetic, to 4, stops a release.

| # | What happens today | Severity | In the patch |
| --- | --- | --- | --- |
| 1 | **The "Live" badge reads its countdown aloud every second**: "Live 14s", "Live 13s". It talks over everything else once an amount is typed | 3 | Yes. The countdown is only seen. The best quote is said once for each amount |
| 2 | **Reviews are silent.** Nothing is said when the quote arrives, when the wallet is waiting, when it is confirmed, or when it fails | 3 | Yes, in Deposit, Pay with, Withdraw and Reroute |
| 3 | **Confirm drops the keyboard out of the pop-up.** The button turns off, so focus falls to the page behind | 3 | Yes. It stays focused and does nothing while working |
| 4 | "Insufficient balance" and the beta cap turn the box red and say nothing | 2 | Yes |
| 5 | Choices called radio buttons ignore the arrow keys, and each one is a separate Tab stop | 2 | Yes. One stop, arrows move and pick |
| 6 | Chart ranges show "7D" but are named "7 days", so voice control can't find "7D" | 1 | No |

**What already works:** every control has a name, and a route's name carries its score and earnings. Pop-ups hold Tab inside and give focus back.

**A fault of mine, caught:** the first version opened the review with focus on Confirm deposit, so a second Enter could have started signing. It opens on Close again.

**Checked on a production build:** the deposit through to a declined signature, Withdraw as far as its quote, arrow keys on the routes and on Pay with, the network cut and restored in all four reviews, `/app`, `/app/portfolio` and `/app/settings` on 18 screens in both themes, and axe on two of them. Types, type scale, shapes, tokens. **Not checked:** VoiceOver, TalkBack or NVDA, a landed transaction, Split and Gift, the Android app.

**Not live.** `2026-12-28-app-fixes.patch` holds these and the three fixes from `2026-12-28-when-it-breaks.md`, and applies to main at `df3c292`.
