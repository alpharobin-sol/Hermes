# What each faculty taught

One section a faculty: what holds, what is harder, where we did it, how it goes wrong. Sources are in `SOURCE_LIBRARY.md`, longer arguments in `DESIGN_PRINCIPLES.md`.

**Level** says how far the evidence goes. *Practised* means made, tested and judged by a reviewer more than once. *Basic* means made once or judged once. *Theory* means mostly read.

## I. Visual intelligence. Practised
- **Holds:** one dominant thing a screen. Space outside a group beats space inside it. Body type first, then headlines.
- **Harder:** grids serve reading, they aren't the design. The International Style set text flush left on a mathematical grid to get the designer out of the way. Albers taught that a colour is only what its neighbours make it, so judge a swatch in place.
- **Did it:** Neap's headline width runs 138% to 60% with the tide, on one spacing step.
- **Goes wrong:** bars from zero hid a move from 80 to 93 on the month board. Pick the scale for the question.

## II. Branding. Practised
- **Holds:** take one fact from the subject and let it draw everything.
- **Harder:** the rule must reach voice, product and empty states, and survive its own guide.
- **Did it:** Neap's sea sets the letters, the type width, Pat, the post and the words.
- **Goes wrong:** a silhouette says what it says. The first Tide Post was a lighthouse.

## III. Psychology and UX. Basic
- **Holds:** put the control beside what it changes. Check a field when the reader leaves it, and clear the error as soon as it is fixed ([Baymard](https://baymard.com/blog/inline-form-validation)).
- **Harder:** test five people, fix, test five more. Three small rounds beat one of fifteen ([NN/g](https://www.nngroup.com/articles/why-you-only-need-to-test-with-5-users/)).
- **At each step ask four things:** will they want this step, will they see the control, will they know it is the one, will they see it worked ([NN/g](https://www.nngroup.com/articles/cognitive-walkthroughs/))? One no is a fail.
- **Errors:** prevent the slip first. "Are you sure?" gets clicked by habit ([MIT 6.813](https://web.mit.edu/6.813/www/sp18/classes/04-safety/)). When something fails, keep what was typed and say what to do next.
- **Hiding a control costs taps:** keep the one that changes the numbers, fold the rest, and say on the fold what is chosen ([NN/g](https://www.nngroup.com/articles/ten-usability-heuristics/): recognition over recall, visible status).
- **Empty screens** say what goes here and give the way in ([NN/g](https://www.nngroup.com/articles/empty-state-interface-design/)). **Asking permission** works best with the reason first ([NN/g](https://www.nngroup.com/articles/permission-requests/)).
- **Not seeing the screen:** news that doesn't move focus still has to be said ([status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)). A pop-up that ends in a payment opens on the safe choice ([dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)).
- **Speed is part of the design:** main content in 2.5 seconds, a tap answered in 200 milliseconds, nothing jumping ([Web Vitals](https://web.dev/articles/vitals)).
- **Did it:** `evaluations/2026-12-28-speed.md`, `evaluations/2026-12-28-eyes-closed.md`, `evaluations/2026-12-28-when-it-breaks.md`, `portfolio/routes-first`, `portfolio/booking`, the field in `portfolio/parts`, and a walk through Hermes itself in `evaluations/2026-12-28-ux.md`: eight problems, one that turns 1,5 SOL into 15.
- **Goes wrong:** we have tested with nobody. A reviewer reading screens is not a user doing a task.

## IV. Product design. Practised
- **Holds:** design the worst data first: none, one, a gap, the longest name.
- **Harder:** a preview must say it is one, and one panel shows one date.
- **Did it:** the app, the month board, the scrub chart with a gap and with one reading.
- **Goes wrong:** a phone screen on a dark field is not a desktop layout.

## V. Illustration. Practised
- **Holds:** one hand: the same few inks, one stroke, one light. Pick a style that code draws honestly.
- **Harder:** say it by leaving someone out. A towel and shoes on the steps beat a drawn swimmer.
- **Did it:** `portfolio/illustration-neap`: four plates, a week in seven panels, a repeat, six states, twelve signs.
- **Goes wrong:** a mark drawn in its ground's colour vanishes. Look at the render, not the code.

## VI. Photography. Theory, with renders
- **Holds:** twice the distance gives a quarter of the light ([inverse-square law](https://en.wikipedia.org/wiki/Inverse-square_law)). Move a lamp in by 0.7 to double it. A larger or closer source is softer.
- **Harder:** for a small object, stop down to f/11 or f/16, or blur eats the product.
- **Did it:** the Tide Post pictures, in Blender. **No camera was used**, so this shows direction, not photography.
- **Goes wrong:** cloth that is too even gives a render away.

## VII. Cinematography. Basic
- **Holds:** a cut makes meaning from order. Match a shape or a movement across it and the join disappears ([match cut](https://en.wikipedia.org/wiki/Match_cut)).
- **Harder:** the famous Kuleshov result has a mixed record when repeated ([Kuleshov effect](https://en.wikipedia.org/wiki/Kuleshov_effect)). Don't lean on it as proof.
- **Did it:** the 21 second film, cuts on bars, one timeline for picture and score.
- **Goes wrong:** nobody has listened to it but a meter.

## VIII. Motion. Basic
- **Holds:** name the purpose. Interface motion under 300ms. The more often it is seen, the less it moves.
- **Harder:** a spring keeps its speed when turned round midway, a tween doesn't. A loop is seamless when every wave travels a whole number of its own lengths.
- **Did it:** `portfolio/motion`, six studies.
- **Goes wrong:** animating a dialog shut in the browser while the app still thinks it's open lost a keypress.

## IX. 3D. Basic
- **Holds:** use 3D when the object can turn or its light carries the hour. Bevel every edge.
- **Harder:** one scale, drawn once as a texture, for the render and the live model.
- **Did it:** the Tide Post on the landing page.
- **Goes wrong:** only software rendering has run it. Its speed on a phone is unknown.

## X. Frontend. Practised
- **Holds:** native controls first. A radio group, a range input and a dialog bring the keyboard with them ([radio](https://www.w3.org/WAI/ARIA/apg/patterns/radio/), [slider](https://www.w3.org/WAI/ARIA/apg/patterns/slider/)).
- **Harder:** drag every control to both ends at every width. A clipped section hides its own overflow from a scroll check.
- **Did it:** `portfolio/parts`, typed React with 14 tests.
- **Goes wrong:** Chromium only. Safari and Firefox are untested.

## XI. Design systems. Basic
- **Holds:** parts read roles (`--act`), never raw colours, so a theme is a few lines.
- **Harder:** the token format is still a draft that says not to build on it yet ([format](https://www.designtokens.org/tr/drafts/format/)). Plain CSS variables do.
- **Did it:** Neap's five parts in day and night. Hermes's own system in `design-system/` is larger and wins.
- **Goes wrong:** a disabled button with no reason beside it.

## XII. Taste. Practised, never finished
- **Holds:** say what a piece recommends before saying how it looks. Fifty studies, and the best reuse one idea everywhere.
- **Harder:** know when a style is only of its year. The Bauhaus lasted fourteen years in three cities, and its introductory course was rewritten within five.
- **Did it:** the vase style was dropped, the post was rebuilt.
- **Goes wrong:** fixing a reviewer's list is not the same as raising the work.
