# Art

Every picture is ASCII: Guido Reni's Aurora, or an original source made for Hermes, redrawn in Onest characters by the scripts in `../ascii`
(provenance, prompts and seeds in `../ascii/README.md`). No stock photos, mascots or paid assets.

- The Aurora (`../ascii/sources/aurora-reni-1614.jpg`): Guido Reni's fresco (1614, public domain), Hermes's first hero and
  X banner and the source of its colours. In characters: the top of the site's inner pages
  (`frontend/public/art/aurora-*`), and `hermes-aurora.jpg` in the brand kit.
- The hills (`../ascii/sources/hills-610018.webp`): the homepage hero, `frontend/public/art/hero-{land,sky}-*`, and
  `hermes-hills.jpg` in the brand kit.
- The seated Hermes (`../ascii/sources/hermes-seated-553836.webp`): the figure in the hero's sky
  (`frontend/public/art/hermes-statue-map.webp`), the site footer (`hermes-footer-*`), the share images
  (`frontend/assets/images/hermes-og.jpg`) and the brand kit (`hermes-figure.jpg`, `hermes-figure-portrait.jpg`,
  `hermes-x-header.jpg`).
- `frontend/public/brand/email-avatar.png` (1024 × 1024): the wing on ink. The profile photo and the sender avatar for
  alerts@hermesagg.xyz.
- `frontend/public/brand/email-hermes.jpg` (760 × 660): a Roman marble of Hermes (1st or 2nd century CE, The
  Metropolitan Museum of Art, open access, object 254925). Still the header of every email
  (`backend/src/services/email.ts`); it is a photograph with a gold frame from the old look, and the template wants a
  redraw on paper and ink with the ASCII art. Kept until that's done.

Rules: never behind numbers, never in a dialog where someone connects a wallet or signs. A new picture goes through
`../ascii` before it ships.
