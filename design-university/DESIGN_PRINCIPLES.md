# Principles

Each one: the rule, where it comes from, how to use it, when it fails. "Seen" means measured on 27 December 2026 (`case-studies/MEASURED.md`). "Ours" means learned from our own work.

## Type

**Big type wants tight lines; small type wants air.** Body text reads best at 120 to 145% line spacing ([Butterick](https://practicaltypography.com/line-spacing.html)). Seen: 24 sites with headlines of 40px or more sit at a median of 100%, and 16 of them tighten letters by about 0.02em. *Fails* when a tall serif's descenders meet the capitals below: check the real words, not lorem.

**Space out capitals, never lowercase.** 5 to 12% on capitals ([Butterick](https://practicaltypography.com/letterspacing.html)). Hermes's eyebrow at 14% is deliberate and past that range, so keep it to a few words.

**Keep lines to 45 to 90 characters** ([Butterick](https://practicaltypography.com/line-length.html)). Use `max-width` in `ch`. *Fails* for tables and data, where the eye reads down.

**Few sizes, used often.** Seen: a median of 8.5 sizes a page. Hermes's scale has ten.

## Colour

**Contrast is a floor.** 4.5:1 for text, 3:1 for large text ([WCAG 1.4.3](https://github.com/w3c/wcag/blob/main/guidelines/sc/20/contrast-minimum.html)), 3:1 for the parts of controls and charts people need ([1.4.11](https://github.com/w3c/wcag/blob/main/guidelines/sc/21/non-text-contrast.html)).

**Build scales in a perceptual space.** HSL's lightness lies: Linear moved its theme generator to LCH so a red and a yellow at the same lightness look equally light, and cut 98 theme variables to three ([Linear](https://linear.app/now/how-we-redesigned-the-linear-ui)). Stripe numbered its steps so any two colours five apart pass for small text ([Stripe](https://stripe.com/blog/accessible-color-systems)).

**One accent, one meaning.** A colour that marks the best rate can't also decorate. Ours: the amphora first put teal on the highest APY across SOL, USDC and JupUSD. Rates in different tokens aren't comparable, so the mark misled, and it went.

## Data

**Encode the main number as position on a shared scale.** People judge that better than angle, area or colour ([Cleveland and McGill, retold](https://priceonomics.com/how-william-cleveland-turned-data-visualization/); the 1984 paper itself is still to read). In the race, APY is distance from zero. *Fails* when values bunch: 4.85% and 5.02% look alike, so the number sits beside each runner.

**The second number needs its own channel.** APY is position, Safety is a number on a shield. Two channels, no blended score.

**A picture of data ships with its table.** Ours: the race has one, and each lane reads out in full.

## Motion

**Most interface motion belongs under 300ms.** Feedback near 100ms; 500ms starts to drag ([NN/g](https://www.nngroup.com/articles/animation-duration/)); usually under 300ms, easing out ([Kowalski](https://emilkowal.ski/ui/great-animations)). Seen: 37 of 43 sites most often use 300ms or less. It matches the owner's own rule.

**The more often it's seen, the less it should move** (both sources). Never animate what the keyboard does hundreds of times a day.

**Tie motion to the thing it means.** Ours: each runner's step comes from the ground covered, so feet don't slide, and everyone runs for the same time, so a higher APY is visibly faster.

**Stop.** Ours: both pages draw nothing once settled. Reduced motion skips straight to the end.

## Interaction

**Show little first, the rest on request** ([NN/g](https://www.nngroup.com/articles/progressive-disclosure/)). *Fails* when what is hidden is a risk: those stay in view.

**0.1, 1 and 10 seconds**: instant, unbroken thought, lost attention ([NN/g](https://www.nngroup.com/articles/response-times-3-important-limits/)).

**Targets of at least 24px** ([WCAG 2.5.8](https://github.com/w3c/wcag/blob/main/guidelines/sc/22/target-size-minimum.html)), 44px on phones, and field text of 16px or more so iOS doesn't zoom ([Vercel](https://vercel.com/design/guidelines)).

**Beauty hides faults.** People forgive problems in things that look good, even in tests ([NN/g](https://www.nngroup.com/articles/aesthetic-usability-effect/)). Watch what they do, not what they say.

## Drawing and light

**Choose a style that wants to be made your way.** Ours: Geometric vase figures are triangles, tapers and circles, so code draws them honestly. Code imitating a brush looks like code.

**Break the rhythm once.** A band repeats; one thing in it differs. That is where the eye goes.

**Light an object three ways**: key for form, a weak fill, a back light to part it from the dark ([three-point lighting](https://en.wikipedia.org/wiki/Three-point_lighting)). Too much fill flattens it.

**Let material carry truth.** Ours: the pot's slip is glossy and its clay matt, both read from the painted texture. That difference did more for realism than any extra geometry.
