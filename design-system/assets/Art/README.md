# Art

One figure carries the brand. Every piece is original work made for Hermes or an open-access classical work, checked
at the asset level. No stock photos, mascots or paid assets.

- The hero figure (`../hero/hermes-hero-master.webp`, 2048 × 1152): a marble Hermes in a winged cap on an
  oxblood-to-terracotta field, made for Hermes with Z-Image-Turbo (Apache-2.0) from a text prompt alone. Provenance in
  `../hero/README.md`. Cut from it:
  - `frontend/public/art/hermes-hero-*`: the homepage hero, AVIF and WebP at 2048, 1440 and 960 wide, and an
    800-wide portrait crop for phones.
  - `frontend/assets/images/hermes-hero-og.jpg` (1200 × 630): the share images for the site and every route page.
  - `frontend/public/brand/kit/art/`: `hermes-hero.jpg` (2048 × 1152), `hermes-hero-portrait.jpg` (1000 × 1152) and
    `hermes-x-header.jpg` (1500 × 500, the figure right and the field left, no text) for the brand kit.
- `frontend/public/brand/email-avatar.png` (1024 × 1024): the wing on ink. The profile photo and the sender avatar for
  alerts@hermesagg.xyz.
- `frontend/public/brand/email-hermes.jpg` (760 × 660): a Roman marble of Hermes (1st or 2nd century CE, The
  Metropolitan Museum of Art, open access, object 254925). Still the header of every email
  (`backend/src/services/email.ts`); its gold frame is from the old look and the template wants a redraw on parchment
  and ink. Kept until that's done.

Rules: the figure sits right and the words sit left on the flat field. Never behind numbers, never in a dialog where
someone connects a wallet or signs, never recoloured or tinted.
