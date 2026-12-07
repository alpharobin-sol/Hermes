# Hermes growth

How people come to trust Hermes, try it, keep using it and tell others. Distilled from "Hermes: User Psychology & Growth Intelligence", the document the owner shared on 7 December 2026. `docs/VISION.md` says what Hermes is; this file says how people come to rely on it.

## The rule

Never optimise Hermes for deposits at the expense of informed decisions. Optimise for people who understand what they are doing and have good reasons to stay. Hermes earns trust by helping people decide well, never by pressing them to act: no urgency, no badges for depositing, nothing that rewards activity for its own sake. Reward understanding.

## Six barriers, and where Hermes stands

These are hypotheses to test with real people (Research, below), not facts about every user.

| Barrier | What Hermes does today | Gap |
| --- | --- | --- |
| Fear of losing money | Safety Score part by part with sources, What can go wrong on every route page, live warnings (95% borrowed, 5% withdrawable, a recent incident), non-custodial deposits, the exit on every route | People can't check where a deposit goes: no program addresses or explorer links. How Hermes checks each transaction before you sign (simulation, allow-lists, you the only signer) isn't written down for users. |
| Complexity aversion | Getting started checklist, Match (three questions), plain route type explainers, Docs | None found |
| Distrust of an unfamiliar brand | Methodology in Docs, every number's source, Terms and Privacy | Who operates Hermes (a legal name, waiting on the owner), a Security page, transparent public numbers |
| Decision paralysis | Top rated first, the top 3 per token, Match, Safety as the default sort (the highest APY is never shown first by default) | None found |
| Uncertainty about outcomes | What a deposit leaves over 1 month, 6 months or a year after costs, exit costs, alerts when rates or risk change, Reroute | No earnings history over time in Portfolio, no statement to download |
| Inertia | Live board on the landing page, Find your route, Launch app everywhere | None found |

## Principles, applied

- Trust transfer. Give evidence, not requests. Answer in public: which protocols Hermes rates (Routes), how (Safety Score), what happens when a protocol's risk changes (alerts, the score, Top rated, Reroute; the engine's change log, `docs/ENGINE.md`), where a deposit sits (program addresses, to add), what limits withdrawals (the exit part). Hermes never calls anything "audited".
- Cognitive fluency. Plain words without hiding risk. The writing rules in `AGENTS.md` already ask for this.
- Social proof, real only. Never invent TVL, users, testimonials or returns. What Hermes can show truthfully: value routed and deposits confirmed (the admin's usage counts, if the owner chooses to publish them), how its rates matched each protocol's app on each check, the owner's own deposits and exits (`docs/INTEGRATIONS.md`). Testimonials only from real users, with their consent.
- Choice architecture. Narrow by token, risk, time and liquidity (Match), never by hiding material differences.
- Loss aversion. Lead with understanding where your money goes and what can go wrong, not with "earn more".
- Ownership. Portfolio history, transaction records and a statement people can download. No milestones that push for more deposits.
- No gamification. Make Hermes useful enough that people come back on their own.

## Who it serves (jobs to be done)

| Person | Their job | What they buy | Where Hermes serves it |
| --- | --- | --- | --- |
| A crypto holder new to DeFi | Find a yield they understand | Understanding | Top rated, Match, route pages, Docs |
| An experienced DeFi user | Stop checking protocols by hand | Time saved | Live board and quotes, alerts, Reroute |
| A passive holder | Manage without watching | Less monitoring | Alerts by phone, email or Telegram; later Autopilot |

These map to the capstone's audiences in `docs/VISION.md`. Positioning, ads and onboarding should speak to one job at a time.

## The journey and what to measure

Attention, relevance, comprehension, trust, consideration, activation, retention, advocacy. Each stage needs its own message: no automation pitch to someone who has never heard of Hermes, no basic intro to someone already comparing routes.

| Metric | What it shows | Hermes today |
| --- | --- | --- |
| Landing page bounce | Whether the pitch holds attention | Vercel Web Analytics, after Accept |
| Launch app clicks | Whether people see the value | Not counted |
| Wallet connections | Willingness to take a step | Not counted |
| Getting started completion | Where onboarding stalls | Kept on the device only |
| Route detail views | Whether people investigate | Not counted |
| Deposit dialog opened | Interest turning into intent | Not counted |
| Built, signed, confirmed | Where transactions fail | Counted per day and route (admin, Usage) |
| Withdrawals confirmed | Whether people can get out | Counted per day and route |
| 30-day retention | Ongoing value | Not measurable without an identifier; Hermes keeps no wallet |
| Referrals | Advocacy | No referral system |

Everything new is counted in aggregate, never per person, and only after Accept on the cookie banner. Retention needs an identifier Hermes doesn't keep today: it waits on the owner and a Privacy page change.

Ask why, too: when someone closes the deposit dialog without signing, one optional, one-tap question, "What stopped you?" (I don't understand how Hermes works, I'm worried about security, I don't understand the risks, I need more information, I don't hold a supported token, Something else). Counted, never tied to a person.

## Messages to test

One audience each, tested on their own. Each follows the rules in `AGENTS.md`: no promised return, no "audited", "guaranteed" or "safest".

| Audience | Headline | Plays to |
| --- | --- | --- |
| Problem aware, experienced | "You shouldn't need to research 50 protocols to understand your yield." | Research fatigue |
| Unaware, new to DeFi | "DeFi shouldn't need a financial engineering degree." | Plain words |
| Product aware | "Two routes. Similar APY. Very different risks." | Risk awareness |
| Experienced, busy | "Stop chasing yield by hand." Only for what ships: alerts and Reroute today, Autopilot later. | Effort |
| Interested, cautious | "Where your yield comes from." | Confidence |

## Research

Talk to 15 to 20 people across experience levels before building on these guesses: what they do with their crypto now, what frustrates them about finding yield, what makes them distrust a platform, what they need to know before depositing, what a good yield means to them, what would make them switch, what would stop them using Hermes, what would make them recommend it. Discovery, not a survey.

## Build list

In order, each through the usual checks:

1. Where your money goes: each route's programs and accounts with explorer links, on its route page and in the picked route's column. Verifiable, not claimed.
2. A Security page in Docs: what Hermes checks before you sign (simulation, allow-lists, you the only signer, no keys), what it can't protect against, who operates it once the owner names the entity.
3. The engine's change log (`docs/ENGINE.md`, Engine I): every change to a market's parameters, in public, with alerts for holders.
4. Funnel counts in the admin: the metrics above, aggregate and consent-gated.
5. "What stopped you?" on closing the deposit dialog.
6. Portfolio history and a statement to download.
7. Public numbers (value routed, confirmed deposits, rate checks), once the owner decides to publish them.

The interview script and campaign copy are the owner's to run.
