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
- Say each word back as a stranger. "In by 12:20" read as a deadline when 12:20 was the opening. The words around a time or a rate are the design.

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
- Real renders: Blender runs here from Python (`pip install bpy`, Cycles on the processor). About 20 seconds a frame at 1280 by 720, so queue finals early and compose on small drafts.
- Choose the lens for the job: 85mm at f/8 for a whole object, 58mm for an object in a place, 100mm for a detail. A real object is small, so f/2.8 up close blurs the product away. Start at f/11 to f/16.
- Bevel every edge. Vary roughness a little. Put a thin strip light behind for the rim.
- For a series, lock the camera and change one thing, such as the light, the level or the ground. Leave the top third empty in camera if type goes there. Type laid over a finished picture nearly always fights it.

## 6. Motion

- Name its purpose: feedback, where something came from, or how something works. If none, don't move it.
- The more often it is seen, the less it moves. Keyboard actions never animate.
- Interface motion stays under 300ms, enters with a strong ease-out, grows from its trigger, starts near 0.95 and never from 0, and can be interrupted. Press feedback about 0.97.
- Write picture and sound from one timeline. Put cuts on bars (96 beats a minute gives 2.5 seconds a bar).
- Score: a whole phrase, a lead that slides into its notes, and a level that holds to the last half second. Measure the balance in five bands before listening for taste.
- Film and character: anticipation, one clear staging, arcs, follow through, and holds. Vary the timing. Follow the owner's launch-piece memory for sound, closings and the comment-section card.

## 7. Data

- Bars start at zero. Ink is in proportion to the value.
- Label directly. Enough context to read, no frames for their own sake. Never colour alone.
- A headline is computed, so test it on the worst data. "Stayed Top rated on 2 of 28 days" was true and absurd.
- One panel, one date. If the chart moves to another day, everything beside it moves too, or says why it can't.
- Put the control beside what it changes, both in view at once. Better still, let the reader's own input drive the real product.
- Give two measures two channels: height for the rate, solid or hollow for Top rated.
- Compare only like with like: one token, one time, costs stated.

## 8. Identity and character

- Take one fact from the subject and make it a rule that draws everything: the mark, the type width, the character's states, the empty screen. If a rule needs an exception, write the exception into the rule.
- A character shows a state. It never gives advice, never sits near a signature, and needs an anticipation, a move and a settle.
- Show the mark in use on real things, at real size, with the states of every control.

- Give one idea several jobs. The strongest identities in the 50 studies reuse one shape or character everywhere: MIT's grid, Headspace's dot, Phantom's ghost inside the sentence.
- Name what an object could be mistaken for before finishing it. A tide gauge with square marks and a skirted foot was a lighthouse to everyone. Change the silhouette, not the caption, and put an everyday thing beside it for size.

## 9. Critique, in this order

**Use it before you judge it.** Do the real task on a 390 by 664 phone, then with the keyboard alone. Type a comma, a minus and nothing. Cut the network. Decline in the wallet. A screen that looks right can still turn 1,5 into 15.

**Break it at every step.** Cut the network at the first screen, the last one and between. Each failure says what happened in plain words, what is safe, and has a button that works. Tell "no answer" (try again) from "no" (don't).

**Listen to it.** Do the task by keyboard and record only focus and live regions. Each step of a payment is said once, a countdown never is, and focus never falls out of a pop-up.

**Slow the phone down.** Time the main tap with the processor slowed four times (`design-university/evaluations/speed-pick.cjs`): 200ms at most. Nothing hidden may build, fetch or draw.

**Answer first.** After someone acts, the result comes into view on the smallest phone. Keep in sight the one control that changes what the numbers mean. Fold the rest behind a label that says what is chosen now. When a dialog closes, focus goes back to what opened it.

**Answer first.** After someone acts, the result comes into view on the smallest phone. Keep in sight the one control that changes what the numbers mean. Fold the rest behind a label that says what is chosen now. When a dialog closes, focus goes back to what opened it.

1. Say it back: what does a stranger learn in two seconds? Is it the argument from step 1?
2. Blur it. What survives, and is it the right thing?
3. View it at 360px wide, then at full size. Look at the picture, not the code.
4. What does it recommend? Is that true, and is it what Hermes stands for?
5. Cut test: remove each element. If nothing is lost, leave it out.
6. Put it beside a named reference and write what theirs does better.
7. Fix the worst fault, render, start again. Then run the checks: `npm run check:screens` for site pages, contrast, keyboard, reduced motion, both themes, all six screen classes.

8. Get cold eyes. Give a reviewer who hasn't seen the work only the running piece, and ask for faults with a place and a fix. In training this found the wrong word in a headline that every automatic check had passed.

9. Do the product's one job on every day, state and size, not only the first screen. Four reviews passed an app whose alarm rang on the wrong day. Write the cases as a table and test them all.

Never call work world class yourself. Say what was checked and what wasn't. Your own score is not evidence.

## More

`design-university/`: `DESIGN_PRINCIPLES.md`, `case-studies/`, `SOURCE_LIBRARY.md` and `lessons-learned/`. Add a lesson after real work, and record only sources truly read.
