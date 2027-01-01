# ASCII art

Every picture on the site is drawn in characters. The source is Guido Reni's Aurora or a picture made for Hermes, and a script redraws it as
coloured ASCII: each cell is one Onest character, centred in its cell and chosen by how much light falls there, over a
darker copy of the picture in its palette (night, gold or paper). From a distance it reads as
the picture; up close it is type.

- `land.py`: a landscape. Finds the skyline, draws the land and leaves the sky to CSS.
- `figure.py`: a figure on a plain backdrop. Finds the figure by colour (marble is far less saturated than the red
  behind it) and redraws the backdrop as the Hermes field. `--alpha` keeps only the figure, transparent around it;
  `--pad-top` adds more backdrop above it.
- `fresco.py`: a painting with its own colours kept. A darker copy of it under the characters, the characters in its
  light, its yellow sky pulled to Hermes's gold.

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

## The Aurora

Guido Reni's Aurora (1614, public domain), the fresco Hermes's colours come from, with the Hermes disc where Apollo had his
head. The disc is drawn whole over the characters, so the logo stays sharp.

- `aurora-frieze-*` (1440 and 2880 wide, 3 to 1) and `aurora-frieze-portrait-*` (600 and 1200, 3 to 2, for phones): across
  the site footer's foot. `aurora-painting-*` is the same frame without characters: a lens under the pointer shows it
  (`frontend/components/site/aurora-frieze.tsx`).
- `aurora-{apollo,hours,dance}-*` (1000 and 2000 wide, 1.9 to 1): the top of the site's inner pages
  (`frontend/components/site/page-field.tsx`). The site's stylesheet fades each one out under the header and toward the
  words, and keeps the disc whole from its place in the picture: change a crop and the numbers in `.aurora` and
  `.page-field` change with it.
- `frontend/assets/images/kit/hermes-aurora.jpg` (2880 wide): the brand kit and the brand page.

```bash
bash design-system/assets/ascii/render-fresco.sh
```

## The seated Hermes

One source, cut by `render-figure.sh`:

- `hermes-statue-map.webp` (128 × 142, grey is light, alpha is the figure): the figure as light alone, for the
  hero. Its lens (`frontend/components/site/hero-reveal.tsx`) draws the characters itself, in the browser, so they can
  turn over under the pointer.
- `frontend/assets/images/hermes-og.jpg` (1200 × 630): the share images for the site and every route page.
- The brand kit (`frontend/assets/images/kit`): the whole frame, a portrait crop, the X header, and the hills.

```bash
bash design-system/assets/ascii/render-figure.sh
```

## Sources

`sources/aurora-reni-1614.jpg` (1500 × 500): Guido Reni, Aurora, 1614, a ceiling fresco, public domain. The crop Hermes has
used since its first banner, with the mark as Apollo.

The rest were made for Hermes with Z-Image-Turbo (Tongyi-MAI, Apache-2.0) on the Hugging Face Space `mcp-tools/Z-Image-Turbo`, from
a text prompt alone: no reference image, no artist's name, no photo of anyone's work. 9 steps.

- `sources/hills-610018.webp` (1872 × 1248, seed 610018): "Wide cinematic landscape photograph of smooth rolling grassy
  hills at dusk. One large smooth rounded hill fills the centre foreground, its crest a gentle curve across the lower
  third of the frame. Softer distant hills sit low on the horizon on the left and right. The sky is a smooth clean
  gradient from deep dark oxblood red at the top to a glowing warm orange near the horizon. The hills are lit warm
  apricot and peach by a low sun from the left, with fine grass texture and soft shadows in the folds. No trees, no
  buildings, no people, no text. Calm, minimal, high detail."
- `sources/hermes-seated-553836.webp` (2048 × 1152, seed 553836): a seated marble Hermes with a winged petasos and a
  caduceus, redrawn on the night field, for the share images and the brand kit. Prompt: "Editorial museum photograph of a
  classical marble statue of the Greek god Hermes as an athletic young man with a muscular male chest, seated on a
  rock, wearing a round petasos hat with two small feathered wings on its sides, a cloak draped across his lap and
  over one shoulder, winged sandals on his feet. His left arm reaches forward with an open palm; his right hand rests
  on a caduceus, a short staff entwined by two snakes with a pair of wings at the top. Warm peach sandstone toned
  marble, soft golden light from the left. The statue fills the right half of the frame, large, cropped at the bottom
  edge. Seamless gradient backdrop from very dark oxblood red at the top to a luminous orange-red glow at the lower
  left, the left half empty. Subtle film grain, high detail, no text, no frame."

The catalogue's eight (1536 × 864, 1 January 2027), for the blog's covers. Each prompt opens "Editorial museum
photograph of" and ends "Seamless plain backdrop of very dark oxblood red. Subtle film grain, high detail, no text, no
frame." (the coins add "no letters"):

- `sources/owl-710001.webp` (seed 710001): "an ancient Greek marble owl of Athena, a small stone owl standing upright
  facing the viewer with large round carved eyes, standing on a simple round marble plinth. Warm peach sandstone toned
  marble, soft golden light from the left, strong clear shadows. The owl is large in the centre of the wide frame,
  filling most of its height."
- `sources/scales-710002.webp` (seed 710002): "an ancient Greek marble balance scale, a tall central post with a
  horizontal beam and two shallow round pans hanging level on chains, one pan holding a small pile of ancient coins
  and the other a single smooth stone. All carved from warm peach sandstone toned marble, soft golden light from the
  left, strong clear shadows. Large and centred in the wide frame, filling most of its height."
- `sources/amphorae-710003.webp` (seed 710003): "three ancient Greek amphora jars standing side by side, the middle
  one tallest, with two curved handles each and a carved meander band around the shoulder. Warm peach sandstone toned
  marble, soft golden light from the left, strong clear shadows. Large and centred in the wide frame, filling most of
  its height."
- `sources/sandal-710004.webp` (seed 710004): "a marble foot of the Greek god Hermes wearing a winged sandal, seen
  from the side, mid stride, a large feathered wing spreading from the ankle, leather straps carved in stone. A broken
  fragment of a statue cut off below the knee. Warm peach sandstone toned marble, soft golden light from the left,
  strong clear shadows. Large and centred in the wide frame."
- `sources/ship-710005.webp` (seed 710005): "a carved marble model of an ancient Greek trireme ship seen from the
  side, a tall square sail full of wind, a long row of oars, a curved stern and a ram at the bow. Warm peach sandstone
  toned marble, soft golden light from the left, strong clear shadows. Large and centred, filling most of the wide
  frame."
- `sources/olive-710006.webp` (seed 710006): "a carved marble sculpture of an old olive tree, a thick twisted trunk
  and a wide round crown of small carved leaves and olives, growing from a simple stone base. All carved from warm
  peach sandstone toned marble, soft golden light from the left, strong clear shadows. Large and centred in the wide
  frame, filling most of its height."
- `sources/coins-710007.webp` (seed 710007): "ancient Greek coins, five uneven stacks of thick round drachma coins
  rising in height from left to right, and one large coin standing upright in front showing the relief profile of a
  god with a winged helmet. Pale warm peach stone colour, soft golden light from the left, strong clear shadows. Large
  and centred, filling most of the wide frame."
- `sources/columns-710008.webp` (seed 710008): "a ruined row of ancient Greek fluted marble columns, one standing
  whole, one broken off halfway with a jagged top, and the fallen drums and a cracked Ionic capital lying on the
  ground beside them. Warm peach sandstone toned marble, soft golden light from the left, strong clear shadows. Large,
  filling most of the wide frame."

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
- Palettes: `night` (umber grounds: cream marble, a gold edge where the sun lands), `gold` (the sky of Reni's Aurora, the
  subject in umber) and `paper` (white grounds, the subject in umber, densest where it is darkest, with a floor so a lit edge keeps a few marks).
- In use: the Docs overview's banner and the not-found and error pages' column (`frontend/components/site/view-art.tsx`
  swaps paper and night with the theme), and the brand page's Imagery section.

  bash design-system/assets/ascii/render-views.sh

## Covers

`render-covers.sh` draws the catalogue at 16:9: the eight sources above, cut from their red field by colour (`CUTS` in
`views.py`), with the sun and the temple, each on the ground it wears on the blog, and the seated Hermes as he is. It
writes WebP to `frontend/public/art/covers` and a night JPEG of each to `frontend/assets/images/covers` for the share
images. A subject has one meaning (the brand page's Imagery section lists them): pick the one a post is about, and keep
two neighbours on `/blog` on different grounds. For a new subject, make a source the same way, add it to `sources/`,
here, to `CUTS`, to the script and to `CoverName` in `frontend/lib/posts.ts`.

  bash design-system/assets/ascii/render-covers.sh
