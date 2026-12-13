# Art

Every picture is ASCII: original sources made for Hermes, redrawn in Onest characters by the scripts in `../ascii`
(provenance, prompts and seeds in `../ascii/README.md`). No stock photos, mascots or paid assets.

- The hills (`../ascii/sources/hills-610018.webp`): the homepage hero, `frontend/public/art/hero-{land,sky}-*`, and
  `hermes-hills.jpg` in the brand kit.
- The seated Hermes (`../ascii/sources/hermes-seated-553836.webp`): the hero's faint statues
  (`frontend/public/art/hermes-statue-*`), the site footer (`hermes-footer-*`), the share images
  (`frontend/assets/images/hermes-og.jpg`) and the brand kit (`hermes-figure.jpg`, `hermes-figure-portrait.jpg`,
  `hermes-x-header.jpg`).
- `frontend/public/brand/email-avatar.png` (1024 × 1024): the wing on ink. The profile photo and the sender avatar for
  alerts@hermesagg.xyz.
- `frontend/public/brand/email-hermes.jpg` (760 × 660): a Roman marble of Hermes (1st or 2nd century CE, The
  Metropolitan Museum of Art, open access, object 254925). Still the header of every email
  (`backend/src/services/email.ts`); it is a photograph with a gold frame from the old look, and the template wants a
  redraw on parchment and ink with the ASCII art. Kept until that's done.
- Tala, the mascot (`../Mascot`), is the one exception to ASCII: felt renders and flat masters, owner's call, 9 Dec 2026.

Rules: never behind numbers, never in a dialog where someone connects a wallet or signs. A new picture goes through
`../ascii` before it ships.
