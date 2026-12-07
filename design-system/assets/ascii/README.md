# ASCII art

Every picture on the site is drawn in characters. A source picture is made for Hermes, then a script redraws it as
coloured ASCII: each cell is one Onest character, centred in its cell and chosen by how much light falls there, over a
darker copy of the picture in the field's palette (oxblood, terracotta, apricot, ivory). From a distance it reads as
the picture; up close it is type.

- `land.py`: a landscape. Finds the skyline, draws the land and leaves the sky to CSS.
- `figure.py`: a figure on a plain backdrop. Finds the figure by colour (marble is far less saturated than the red
  behind it) and redraws the backdrop as the Hermes field. `--alpha` keeps only the figure, transparent around it;
  `--pad-top` adds more backdrop above it.

The characters, light to dense: ` .-:*~+=xo0#8`, Onest SemiBold sorted by how much of the cell each one fills,
leaving out the ones wider than a cell.

## The homepage hero

A landscape of rolling hills at dusk, drawn as two layers from one render so they line up at every width:

- `hero-land-*`: the land, transparent above the skyline. It sits in front of the product panel, so Compare rises
  from behind the hills.
- `hero-sky-*`: a few faint characters in the sky, thicker towards the horizon. It sits behind the panel; the sky's
  colour itself is CSS (`.hero-sky` in `frontend/app/globals.css`), so it stretches to any height.

Wide screens get the whole frame (`-1560`, `-3120`: 216 columns of 12px characters at 1560px); phones get the middle
three quarters by height with larger characters (`-portrait-600`, `-portrait-1200`). To redraw them all:

```bash
bash design-system/assets/ascii/render-hero.sh
```

It writes AVIF and WebP into `frontend/public/art`. The skyline is found in the source (where the bright horizon
turns sharply darker), smoothed, and used as one silhouette for the land and its characters.

## The seated Hermes

One source, cut four ways by `render-figure.sh`:

- `hermes-statue-*` (1040 wide, transparent): the hero's two faint statues on wide screens, the left one flipped in
  CSS. A light follows the pointer and shows them at full strength (`frontend/components/site/hero-statues.tsx`).
- `hermes-footer-*` (2880 × 2194, and 1200 × 1800 for phones): the site footer, cut below the lap, with more of the
  backdrop above so its sky runs up behind the footer's words. Its top row is #331317, the footer's colour, and the
  figure starts 44.3% down (39.7% on phones); `.footer-field` in `frontend/app/globals.css` leaves room for it from
  those numbers.
- `frontend/assets/images/hermes-og.jpg` (1200 × 630): the share images for the site and every route page.
- The brand kit (`frontend/assets/images/kit`): the whole frame, a portrait crop, the X header, and the hills.

```bash
bash design-system/assets/ascii/render-figure.sh
```

## Sources

Made for Hermes with Z-Image-Turbo (Tongyi-MAI, Apache-2.0) on the Hugging Face Space `mcp-tools/Z-Image-Turbo`, from
a text prompt alone: no reference image, no artist's name, no photo of anyone's work. 9 steps.

- `sources/hills-610018.webp` (1872 × 1248, seed 610018): "Wide cinematic landscape photograph of smooth rolling grassy
  hills at dusk. One large smooth rounded hill fills the centre foreground, its crest a gentle curve across the lower
  third of the frame. Softer distant hills sit low on the horizon on the left and right. The sky is a smooth clean
  gradient from deep dark oxblood red at the top to a glowing warm orange near the horizon. The hills are lit warm
  apricot and peach by a low sun from the left, with fine grass texture and soft shadows in the folds. No trees, no
  buildings, no people, no text. Calm, minimal, high detail."
- `sources/hermes-seated-553836.webp` (2048 × 1152, seed 553836): a seated marble Hermes with a winged petasos and a
  caduceus on an oxblood field, for the share images and the brand kit. Prompt: "Editorial museum photograph of a
  classical marble statue of the Greek god Hermes as an athletic young man with a muscular male chest, seated on a
  rock, wearing a round petasos hat with two small feathered wings on its sides, a cloak draped across his lap and
  over one shoulder, winged sandals on his feet. His left arm reaches forward with an open palm; his right hand rests
  on a caduceus, a short staff entwined by two snakes with a pair of wings at the top. Warm peach sandstone toned
  marble, soft golden light from the left. The statue fills the right half of the frame, large, cropped at the bottom
  edge. Seamless gradient backdrop from very dark oxblood red at the top to a luminous orange-red glow at the lower
  left, the left half empty. Subtle film grain, high detail, no text, no frame."

## The font

The characters are Onest SemiBold, the interface's own family, from `frontend/assets/fonts/Onest-600.ttf` (SIL Open
Font License 1.1, `OFL-Onest.txt` beside it). No other font is involved.

## Rules

- Characters, never a photograph: a new picture goes through `land.py` or `figure.py` before it ships.
- The figure or the land carries the characters; the sky stays quiet.
- Never behind numbers, and never in a dialog where someone connects a wallet or signs.

## Views

`views.py` draws the views used across Docs, the app, the whitepaper and posts, and `render-views.sh` writes them:
the site's AVIF and WebP to `frontend/public/art/views` and the kit's JPEGs to `frontend/assets/images/kit/views`
(the brand kit zips them as `art/views`).

- Scenes: `temple` (a Greek temple front), `column` (one column, for margins), `sun` (a sun going down behind layered
  hills) and `hills` are drawn in code with Pillow, from shapes and gradients, so they are Hermes's own outright.
  `bust` is the seated Hermes's head and shoulders, cut from `sources/hermes-seated-553836.webp` by colour.
- Palettes: `oxblood` (the hero field), `ink` (dark grounds, the subject in warm greys to ivory) and `parchment` (light
  grounds, the subject in ink, densest where it is darkest, with a floor so a lit edge keeps a few marks).
- In use: the Docs overview's banner and the not-found and error pages' column (`frontend/components/site/view-art.tsx`
  swaps parchment and ink with the theme), and the brand page's Imagery section.

  bash design-system/assets/ascii/render-views.sh
