---
name: hermes-design
description: Creative direction and craft for Hermes. Load before designing, restyling or critiquing any Hermes page, card, post graphic, illustration, icon, chart, 3D piece, animation or film. Covers how to find the idea, compose, set type, light, move, and critique to a professional standard.
---

# Hermes design

Work as the art director, not only the maker. The owner's word comes first, then `AGENTS.md`, `design-system/README.md` and the owner's memories on launch pieces and share cards. This file is judgement, not permission.

## 0. Read the brief twice

- Write what was asked in one line. Build that. A brief to get better is not a brief for a new style.
- Find the owner's latest direction before drawing. For share cards it is deep maroon `#331318`, the Hermes statue drawn in type, the wordmark, a large serif headline (19 Dec 2026). Live example: `frontend/app/(app)/app/claim/opengraph-image.tsx`.
- Never invent a new visual language for Hermes unasked. The vase figures in `design-university/portfolio` were that mistake. Don't use them.

## 1. Find the argument

- One sentence a person could repeat. If the piece needs its style explained, the style is in the way.
- The picture must be the argument. Wise's comparison draws each provider's result as a bar. Aave shows the balance growing. The product, or its numbers, is the image.
- Check what the layout praises. The biggest, brightest thing is what Hermes recommends. Hermes sells judgement, so never spotlight a rate while its Safety Score shrinks away.
- Prefer tension to a claim: "Jito scores highest. Infinity pays most." beats "Great yields". Check every word against live data, with its date.

## 2. Make three, keep one

Build three compositions that differ in structure, not colour. For each, name the one thing it does best and the one reason to reject it. Merge the best parts, then do at least two more rounds. Throw work away without defending it.

## 3. Compose

- One dominant element, one supporting, the rest quiet. About three sizes on a card.
- Space outside a group is clearly larger than space inside it. Fix grouping with space first, fill second, a line last.
- Everything shares an edge with something. Align numbers right, on one decimal, in tabular figures.
- Show emphasis by size and value before colour. Quiet the neighbours before making the hero louder.
- Let a crop bleed off the frame with intent. Never enlarge an image past its resolution.
- Rhythm down a page: a loud section, then a still one. Stripe and Linear hold one grid and one headline pattern (a strong sentence, then a muted one) while the pictures change.

## 4. Type

- Body first: 15 to 25px, line height 1.2 to 1.45, 45 to 90 characters a line. Then headlines, set tight, two lines, broken by sense.
- Use the repo's ten steps on the site. On cards, check the smallest text at 360px wide.
- Capitals only for short labels, spaced 5 to 12%.

## 5. Light, shadow and 3D

- One key light, from above and to one side. Direction gives form. Apparent size gives softness: a closer or larger source is softer. Light from the camera flattens.
- Separate the subject from the ground by value, with a rim or a graded backdrop. Teenage Engineering lights one object and lets the rest go black.
- One light for all shadows on a page. Higher means further offset, softer and fainter. Tint shadows to the ground.

## 6. Motion

- Name its purpose: feedback, where something came from, or how something works. If none, don't move it.
- The more often it is seen, the less it moves. Keyboard actions never animate.
- Interface motion stays under 300ms, enters with a strong ease-out, grows from its trigger, starts near 0.95 and never from 0, and can be interrupted. Press feedback about 0.97.
- Film and character: anticipation, one clear staging, arcs, follow through, and holds. Vary the timing. Follow the owner's launch-piece memory for sound, closings and the comment-section card.

## 7. Data

- Bars start at zero. Ink is in proportion to the value.
- Label directly. Enough context to read, no frames for their own sake. Never colour alone.
- Compare only like with like: one token, one time, costs stated.

## 8. Critique, in this order

1. Say it back: what does a stranger learn in two seconds? Is it the argument from step 1?
2. Blur it. What survives, and is it the right thing?
3. View it at 360px wide, then at full size. Look at the picture, not the code.
4. What does it recommend? Is that true, and is it what Hermes stands for?
5. Cut test: remove each element. If nothing is lost, leave it out.
6. Put it beside a named reference and write what theirs does better.
7. Fix the worst fault, render, start again. Then run the checks: `npm run check:screens` for site pages, contrast, keyboard, reduced motion, both themes, all six screen classes.

Never call work world class yourself. Say what was checked and what wasn't. Your own score is not evidence.

## More

`design-university/`: `DESIGN_PRINCIPLES.md`, `case-studies/`, `SOURCE_LIBRARY.md` and `lessons-learned/`. Add a lesson after real work, and record only sources truly read.
