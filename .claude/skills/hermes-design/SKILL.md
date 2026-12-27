---
name: hermes-design
description: Creative direction and craft for Hermes. Load before designing or restyling any Hermes page, illustration, icon, chart, 3D piece, animation, post image or film, or before critiquing one. Covers the brand's idea, the working method, the drawing engine, the audits and the lessons so far.
---

# Hermes design

Training material and past work are in `design-university/`. The owner's rules in `AGENTS.md`, then `design-system/README.md`, win over everything here.

## Before you design

1. Read `design-university/HERMES_DESIGN_BIBLE.md` (what makes Hermes recognisable, open proposals) and `design-university/lessons-learned/`.
2. For type, colour, data, motion or interaction questions, read that part of `design-university/DESIGN_PRINCIPLES.md`.
3. For a launch piece, open the owner's memories on launch pieces and share cards first.
4. Study references by measuring them: `design-university/research/tools/inspect-site.mjs`.

## The method

Follow `design-university/CREATIVE_PLAYBOOK.md`. The parts most often skipped:

- State the idea in one line, and why only Hermes could use it, before any layout.
- Build the hardest part alone first.
- Use live data, and design what shows when it fails.
- Render at 390 and 1440 in both themes, list the faults, fix the worst, look again. Twice at least.
- Run `design-university/evaluations/audit.mjs` on portfolio pages, `npm run check:screens` on site pages. Then look once more: audits miss overlaps.
- Score with `design-university/QUALITY_STANDARDS.md`. Your own score is provisional; say so.

## Hold to

- Hermes compares and weighs. Rate and Safety show together, never a rate alone.
- Teal has set meanings. One teal button a screen.
- One loud choice a page, the rest still.
- Never compare rates across different tokens as one contest.
- Interface motion under 300ms. It stops at rest and under reduced motion.
- Plain words. No promised return.

## The Geometric figures (a proposal, not approved for the product)

`design-university/portfolio/lib/dipylon.mjs` draws Hermes and others from pose angles, with bands, a horse, a ship and scales. Dark on clay for Aurora, clay on dark for Night. Ask the owner before using them outside `design-university/`.

## After

Add what you learned to `lessons-learned/`, update `TRAINING_PROGRESS.md`, and record sources you truly opened in `SOURCE_LIBRARY.md`.
