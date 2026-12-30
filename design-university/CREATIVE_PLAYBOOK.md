# Playbook

1. **Say the job in one sentence**, with who it's for and what they do next. If it needs "and", split it.
2. **Read** `AGENTS.md`, the brand book, the owner's memories, then the bible's findings.
3. **Look outside.** `node research/tools/inspect-site.mjs <shots dir> <out.json> name=url ...` measures and photographs up to about 25 sites in under a minute. Look at the pictures; the numbers only check your eye. Say what each reference gave.
4. **Find the idea before the layout.** Test it: does it say something only Hermes can say? Would it survive in black and white? For the race, the idea was that a yield table is a footrace where everyone also carries a shield.
5. **Prove the hardest part first**, alone. The running figure came before any page.
6. **Build with real data**, and design the failure: what it shows when the API is down.
7. **Look at it.** Render at 390 and 1440, whole page. Write the faults down before fixing any.
8. **Fix the worst fault, look again.** At least twice.
9. **Audit**: `AXE=<axe.min.js> node evaluations/audit.mjs`. For site pages use `npm run check:screens` in `frontend` too.
10. **Score** with `QUALITY_STANDARDS.md`, then write down what you learned.

## Rebuilding the portfolio

In `portfolio/`: `node lib/write-art.mjs` writes the plates and icons. `ESBUILD=<bin> NODE_PATH=<node_modules with three> sh build.sh` bundles the two pages into single files. Drawings live in `lib/dipylon.mjs`: a figure is a pose (angles) plus what each hand holds.

## Common mistakes

Starting from a card grid. Writing a headline that fits any product. Fixing five small things and leaving the big one. Trusting a green audit: it can't see a hat touching a label.
