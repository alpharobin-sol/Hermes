# Mascot: Tala

Tala is the Hermes mascot (owner's call, 9 Dec 2026): a terracotta felt egg in Hermes's winged hat, the petasos, holding one letter sealed with the Hermes wing. Tala is also the Telegram group's bot, `@TalaisHermesbot`.

Open `tala-sheet.html` in a browser for the full sheet: why a messenger, the renders, the construction, the palette, the states, the sizes, the rules and every file.

The brand page shows Tala to everyone (hermesagg.xyz/brand, Mascot) and its kit carries the renders, the flat masters, the avatars and the states. `npm run tokens` in `frontend` copies the images here to `frontend/public/brand/mascot`, and `npm run check:tokens` (also in CI) fails when a copy differs from its file here, so change a file here, then run `npm run tokens`.

## Why a messenger

- Hermes was the messenger first. The hat is his own, so the myth reads at a glance.
- The letter is the job. Hermes reads live rates, scores and risks, then tells you what changed. Every alert is a letter, and Tala carries it.
- The seal carries the logo wing. Hermes builds a deposit and hands it over sealed. Only your wallet opens it and signs.
- News, never money. Routed deposits never touch Hermes, so its mascot never holds money either.

## Files

| File | What | Where it goes |
| --- | --- | --- |
| `tala-render-master.jpg` and `-square.jpg` | Felt render, master | The landing page, X, launch posts |
| `tala-render-think.jpg` and `-square.jpg` | Felt render, think | Explainers, Docs, threads that walk through the data |
| `tala-render-delivering.jpg` and `-square.jpg` | Felt render, delivering | Announcements and alerts |
| `tala-master.svg`, `.png` (2048px) | Flat master | The app, emails, anything under 120px. 48px and up |
| `tala-small.svg`, `.png` (512px) | Small master: lines 60% thicker, no shade, blush, glint or flap | Under 48px |
| `tala-avatar.svg`, `.png` (1024px) | Hat and face in a gilt ring | Round slots |
| `tala-avatar-square.svg`, `.png` (1024px) | The avatar with filled corners | Profile pictures (Telegram, X). Cut for a round crop |
| `tala-silhouette.svg` | Solid umber | The silhouette test |
| `tala-wave.svg` | Wave | The welcome card on a first visit |
| `tala-think.svg` | Think | Match and Find your route while they rank routes |
| `tala-walk-a.svg`, `tala-walk-b.svg` | Walk, two frames | Loading. 250ms a frame, only while something loads |
| `tala-cheer.svg` | Cheer | The Getting started finish card. Once |
| `tala-worry.svg` | Worry | Status degraded. A score-drop alert email |
| `tala-empty.svg` | Empty | An empty Portfolio. Deposits paused |
| `tala-sleep.svg` | Sleep | Maintenance. The status page when the API isn't answering |
| `tala-sheet.html` | The sheet | Open it in a browser. Its buttons save each file |
| `source/tala.py` | The flat rig | Draws every flat file above |

Every state shares one frame, so a swap never jumps. A state with no place in the product waits.

## Palette

The colours stay the same on Night and on Aurora.

| Name | Hex | Use |
| --- | --- | --- |
| Terracotta | `#d2693f` | The body |
| Terracotta shade | `#b9552f` | The body away from the light |
| Band | `#c0532c` | The hat band |
| Cream | `#f5e6c6` | The hat |
| Cream shade | `#e2c99f` | Under the brim |
| Gilt | `#f0b84f` | The hat's wings |
| Vellum | `#fbf2de` | The letter |
| Wax | `#e3a23b` | The seal |
| Wax press | `#b97a22` | The wing pressed into the seal |
| Umber | `#2b140e` | Every line and the eyes |

No teal. Teal marks the main button, the best rate and the selected route.

## Rules

Do:

- Use the files as they are. Scale them, never redraw them by hand.
- Keep one Tala per screen.
- Face Tala toward the subject: a route, a number, an alert.
- Keep motion under 300ms: fades 200ms, a walk frame 250ms.

Never:

- In the deposit dialog, or anywhere a wallet signs.
- With coins, charts, rockets or money. Tala carries news.
- Saying anything about returns. Tala never promises a yield.
- Looping when nothing is live.
- Recoloured, stretched or without the winged hat.

## A new pose

The flat files come from `source/tala.py` (Python 3, no packages). It reads the wing from `../Logos/hermes-wing.svg`. Put `source/` on Python's path, then:

```python
import tala
body = tala.tala(pose='wave', eyes='happy')            # stand, wave, think, walk_a, walk_b, cheer, worry, empty, sleep
svg = tala.svg(body)                                   # eyes: open, shut, happy, look, worry
small = tala.svg(tala.tala(lw=16, detail=False))       # mouths: smile, grin, flat, o, wobble
avatar = tala.svg(tala.avatar(square=True), vb=tala.AVB)
```

It gives the same file every time, so a pose drawn twice matches. Add a new pose to the product only once it has a place there.

## Credits

The felt renders were made with an image model on 9 Dec 2026 from one master. The flat masters are drawn in SVG to the renders' proportions. The seal and the mark use the Hermes logo wing. Art made with an image model may carry no copyright in the US, so a trademark on the name and the figure is what protects the character.
