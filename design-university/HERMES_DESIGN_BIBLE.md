# Hermes design bible

> The Geometric vase figures described here are dropped (owner, 27 Dec 2026). Do not use them or propose them again.

The rules live in `design-system/README.md` and `AGENTS.md`, and win over this file. This says why they work, what the live site shows, and what could come next. Proposals need the owner's yes.

## Who Hermes is

A herald and a judge. He carries word of every rate, and he weighs them. Both are his in the old sources: on an Athenian vase of about 460 BCE, now in the Louvre, Hermes himself holds the balance with the fates of Achilles and Memnon in its pans ([Weighing of souls](https://en.wikipedia.org/wiki/Weighing_of_souls)). The Safety Score is that scale. No competitor can borrow the story, because it is in the name.

## What makes it recognisable

Cover the logo and these should still say Hermes:

1. Umber, parchment, gold and clay, in a field of black and purple crypto sites.
2. One teal, spent only on the best rate, the main button, the picked route, charts and a switch that is on.
3. A classical serif over plain working type.
4. Arches, and corners cut from the wing.
5. Real classical art, and dry, short sentences that say what can go wrong.

**On "gold".** The brief calls the identity gold. In the product, gold is frame and ornament and teal does the work. Kept as it is.

## Findings on the live site, 27 December 2026

| Finding | Evidence | Suggestion |
| --- | --- | --- |
| The cookie banner covers the landing headline before a visitor reads it | It overlapped 38% of the headline at 1440 x 900 and 52% at 1366 x 768, and at 1440 it covered 63% of Launch app. It sits at the bottom left, where the hero's words are | From 640px, place it at the bottom right. Check it against the board there |
| No skip link | None on the landing page, and none in `frontend/app` or `frontend/components` | Add Skip to content in the site, Docs and app headers |

Not a finding: our browser first drew the headline in a fallback font. Vercel's bot check had refused the font and style files. Visitors aren't affected.

## Proposals

**I. Two themes, one history.** Athenian painters first drew dark figures on clay (black-figure), then around 530 BC turned it inside out: clay figures on dark (red-figure) ([source](https://en.wikipedia.org/wiki/Red-figure_pottery)). Aurora and Night are the same reversal. Drawn that way, the themes stop being a setting and become the brand. The portfolio pieces work like this.

**II. A drawn voice.** The brand has paintings for grandeur and Tala for warmth. It has nothing for explaining. The Geometric figures can: they are flat, small, quick to load, and one engine draws any pose. This needs a decision, since the brand book allows classical art only. These are new drawings in a classical style.

**III. One new colour.** `clay`, `#e3a868`, for the ground of those drawings. Umber on it reads at about 8:1.

**IV. Story motion.** The race runs for 1.7 seconds, past the owner's 300ms rule. That rule is right for interface motion. If the race ever ships, the owner would need to allow it by name, as the rate strip is.

## Never

Everything in `AGENTS.md`, and from this work: never tint two tokens' rates as one contest; never let a figure stand in for a number; never put the figures where a wallet signs.
