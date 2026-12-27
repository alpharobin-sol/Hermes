# Graduation report

27 December 2026. **Graduated to: production work with someone reviewing it. Not to unsupervised work.**

That line is the last examiner's, not ours: "Ship production work with an art director reviewing it? Yes." and "Ship unsupervised? No." The examiner was another Claude that saw only the running pages. No person has examined anything.

## What the brief asked for

| Deliverable | Where |
| --- | --- |
| Curriculum completion report | Below |
| Verified bibliography | `SOURCE_LIBRARY.md`, checked by `evaluations/links.mjs` |
| Persistent knowledge base | `KNOWLEDGE.md`, `DESIGN_PRINCIPLES.md`, `CREATIVE_PLAYBOOK.md`, `QUALITY_STANDARDS.md`, `lessons-learned/` |
| Reusable skill | `.claude/skills/hermes-design` (copy in `SKILL.md`) |
| Creative portfolio | `portfolio/neap`, `portfolio/month`, `portfolio/booking` |
| Hermes design bible | `HERMES_DESIGN_BIBLE.md` |
| Component examples | `portfolio/parts`: five typed React parts, 14 tests |
| Motion portfolio | `portfolio/motion`, and the film in `portfolio/neap/film.mp4` |
| Illustration portfolio | `portfolio/illustration-neap` |
| Examination results, independent evaluation | Below |
| Remaining gaps, continuing education | Below |

## Examination, final round

The target was 90. **It was missed on every page.** Our rubric stops at 89 until people, a screen reader and a real phone have tried the work.

| Piece | Score |
| --- | --- |
| Landing page | 78 |
| Guide | 76 |
| Booking | 76 |
| Motion | 72 |
| Dashboard | 71 |
| App | 70 |
| Illustration | 70 |
| Component kit | 58 |

These are the scores as given. The bugs reported with them were fixed afterwards and **have not been scored again**:

- The app offered the wrong day's alarm, or none, when planning ahead. It compared the alarm with the hour being previewed, not the real one. `portfolio/neap/alarm.test.cjs` now tries every day at four real times and three settings: 60 windows, none wrong.
- Three drawings of Pat were cropped.
- The kit's buttons used the browser's own text size, and the kit disagreed with the guide. It was rebuilt with usage and code beside each part.
- Labels collided at 320 and 1024 wide.

Earlier rounds are in `TRAINING_PROGRESS.md`.

## Curriculum

Levels are explained in `KNOWLEDGE.md`.

| Level | Faculties |
| --- | --- |
| Practised | I Visual intelligence, II Branding, IV Product design, V Illustration, X Frontend, XII Taste |
| Basic | III Psychology and UX, VII Cinematography, VIII Motion, IX 3D, XI Design systems |
| Theory, with renders | VI Photography. No camera was used |

Fifty case studies and fifteen studio projects are done. Some subjects in the brief were not reached: GSAP, Lottie, Rive, Remotion, After Effects, Cinema 4D, environmental branding and architectural photography.

## What is still missing

1. **People.** Nobody has used any of this. Five swimmers for the app and five depositors for the month board come first.
2. **Real devices.** No phone, no Safari or Firefox, no screen reader.
3. **Follow-through.** Every examiner said the first screen is stronger than the second and third states.
4. **Ears.** The score was checked by meter only.

## Continuing education

| When | What |
| --- | --- |
| Before any Hermes piece ships | Do the product's main task on every day and every state, not just the first. Then a cold review |
| The first three real pieces | The owner's notes go into `lessons-learned/`, and `SKILL.md` changes if one repeats |
| Next reading | MIT 6.831's lectures, Cleveland and McGill 1984, Müller-Brockmann on grids, Johnston and Thomas on animation |
| Next practice | Character animation past one simple creature; a second film shot and cut in a different style |
| When five people can try it | Three rounds of five, fixing between rounds, then a new score |
