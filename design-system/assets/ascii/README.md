# ASCII art

Every picture on the site is drawn in characters. A source picture is made for Hermes, then `land.py` redraws it as
coloured ASCII: each cell is one JetBrains Mono character chosen by how much light falls there, over a darker copy of
the picture in the field's palette (oxblood, terracotta, apricot). From a distance it reads as the picture; up close
it is type.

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

`JetBrainsMono-Medium.ttf`, JetBrains Mono 2.305, SIL Open Font License 1.1 (`OFL-JetBrainsMono.txt`). It is only
used here to draw the characters into the images; the site doesn't load it.

## Rules

- Characters, never a photograph: a new picture goes through `land.py` (or the same method) before it ships.
- The figure or the land carries the characters; the sky stays quiet.
- Never behind numbers, and never in a dialog where someone connects a wallet or signs.
