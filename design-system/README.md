# Hermes design system

The Hermes brand book: how Hermes speaks, its colours, type, shapes and components. Every value here comes from `frontend/app/globals.css` and the brand files. Change a value there first, then in `tokens.json`, then run `npm run tokens` in `frontend`. `npm run check:tokens` (also in CI) fails when `tokens.json`, `tokens.css` and `globals.css` disagree, on a shadow that isn't a token and on a transition off the motion tokens.

Night is the default theme, on the site and in the brand (owner's call, 4 Dec 2026).

| Path | What |
| --- | --- |
| `tokens.json` | Every token: colours in both themes, type, spacing, radii, arches, shadows, motion. Each has a usage note |
| `tokens.css` | The same tokens as CSS custom properties. The part between `tokens:start` and `tokens:end` is generated from `tokens.json` (`npm run tokens` in `frontend`); the role classes and fonts after it are written by hand |
| `components/bundle.css` | The component classes, built on the tokens |
| `components/<Name>/` | One card per component: `preview.html` (open it in a browser) and `README.md` (when and how to use it) |
| `assets/` | The logo's SVG masters (`assets/Logos`, copied to `frontend/public/brand` by `npm run tokens`), Tala the mascot (`assets/Mascot`: renders, flat masters, states, the sheet and the rig; its images copied to `frontend/public/brand/mascot` by `npm run tokens` for the brand page and its kit) and notes on the art, whose files live in `frontend/public/brand` and `frontend/assets/images` |
| `frontend/assets/fonts` | The font files (SIL Open Font License) |
| `hermesagg.xyz/brand` | The public brand page: the name, logo, colours, type, shapes, art, voice and every file, with a zip of them all. Its files are listed once in `frontend/lib/brand-kit.json`; `frontend/scripts/brand-kit.mjs` zips them before every build. It reads the tokens from the copies `npm run tokens` keeps in `frontend/public/brand/kit` |

---

Hermes is a guide to Solana yield. It shows live rates side by side, rates every route with a Safety Score, and builds a deposit the user signs in their own wallet. The look comes from Guido Reni's Aurora fresco (1614): umber night, parchment and gold, a teal from the logo, and arched frames. Night is the default theme. Build every Hermes surface from these tokens, styles and assets.

## Voice and words

Hermes talks like a careful guide, never like a promoter. Plain words, short sentences, no hype.

- Write sentences of under 25 words. One idea each.
- Address the reader as "you": "Your wallet signs it."
- Use sentence case for everything a person reads: buttons, headings, labels. Capitals come from a class (`.eyebrow`, `.label-caps`), never from typing in caps.
- Every number is live and names its source. Never write an APY or a TVL that the data didn't give you.
- Say what a thing does: "Launch app", "Review split", "Alert me about Jito", "Reroute".
- Every way into the app reads "Launch app ↗", with the arrow.
- No emoji anywhere: not in the app, emails, Telegram or X.

| Write | Never write |
| --- | --- |
| "Best APY" for the highest current APY among the routes shown | A promised or expected return |
| "Hermes routes to Kamino" or "integrates with" | "Partnered with" (until a deal is agreed) |
| "Mainnet beta: real funds, start small" | "Audited", "risk-free", "guaranteed" |
| "Top rated" for routes scoring 80 or more | "Safest" route |
| "No Hermes fee today" | "Free forever" |
| "What can go wrong" | Hiding a risk behind a tooltip |

Real copy to match:

- Headline: "Your guide to Solana yield"
- Proposal: "Marinade pays 5.50%, 0.51 points more. Top rated, Safety 92."
- Promise: "Funds never touch Hermes"
- Warning: "Nearly all borrowed: withdrawals may wait"
- Error: "You declined in your wallet. Nothing was sent."

Steps and changes are numbered in Roman numerals: I, II, III, IV.

## Colour

Two themes. Night (dark) is the default: umber night with parchment and gold. Aurora (light) is plaster and vellum with umber ink, for anyone who picks it. Every text pair below holds 4.5:1 in both.

- Set the page on `background`. Put panels, plaques and dialogs on `card`.
- Set text in `foreground`. Set labels, sources, units and read times in `muted-foreground`.
- Teal (`primary`) marks only three things: the main button, the best rate and the selected route. One teal button per screen. Text on teal is `primary-foreground` (umber), never white.
- A switch that is on is teal too (owner's call, 15 Dec 2026), its thumb `primary-foreground`. Off, its track is a quiet fill (`secondary` or `background`) and its thumb `card` or `frame`.
- Charts are teal too (owner's call, 15 Dec 2026): `chart-1`, the logo teal on Night and a deeper `#0d9294` on Aurora so the line holds 3:1 on plaster. One hue per chart: the line, bars and meters, with nothing filled under a line (owner's call, 15 Dec 2026). Never text.
- Set the best APY in `ink`, the teal made dark enough to read as text. Links and "This route" use `ink` too.
- Use `ornament` (terracotta, gold at night) for eyebrows, Roman numerals and section pills.
- Gilt is for frames and ornament, never text: `gilt`, `frame` and `hairline` all sit under 3:1 on `card`.
- Colour the Safety Score by tier, always beside the number or a word: `success` from 80, `warning` from 60, `destructive` under 60.
- Notes take a surface and a line: `warning-surface` with `warning-line`, `destructive-surface` with `destructive-line`, `ink-surface` with `ink-line`.
- Mark the selected route row with `accent`, and the current route in a list with `ink-surface`.
- Two source values miss the floor and stay as they are: `placeholder` (3.6:1 on `card` in Aurora), so a placeholder never carries needed words, and `frame` as a control border (1.9:1), so a framed button always has a clear label.

## Type

Two families, one job each (5 Dec 2026). Cinzel is gone: it has no tabular figures, so live rates in it changed width on every refresh and never lined up.

- **Display** (`display`: Cormorant Garamond, 600 and 700) for headlines from 20px up, Roman numerals and the eyebrows. Always lining figures, so "Project 0" never reads as "Project o". Never under 20px: its x-height is about 70% of Inter's, so small serif text reads too small beside the sans.
- **Sans** (`sans`: Inter, 400 to 600, with its optical size axis) for everything else: labels, route names, sentences, buttons and every number. Figures are tabular everywhere, so rates line up and hold their width as they refresh.

### The scale

Ten steps. Each carries its line height and Inter's letter spacing for that size (from rsms.me/inter/dynmetrics). The serif keeps its own spacing (-0.005em). Nothing sets a size, a line height or a letter spacing off the scale: `frontend/scripts/check-type.mjs` fails the build check when one does.

| Step | Size / line | Use |
| --- | --- | --- |
| `micro` | 11 / 16 | Badges, labels in capitals |
| `small` | 13 / 20 | Second lines, sources, notes, "Safety 93" |
| `body` | 15 / 24 | Sentences, buttons, a route's name in a list, eyebrows |
| `lead` | 17 / 26 | Intros, a route's name on a card, the rate in a row |
| `title` | 20 / 26 | Panel titles, the APY on the deposit card |
| `heading` | 26 / 32 | Dialog and card titles, typed amounts, Roman numerals |
| `display-sm` | 34 / 40 | Section titles on phones, live numbers |
| `display` | 44 / 48 | Section titles, page titles on phones |
| `display-lg` | 56 / 60 | Page titles on tablets, closing titles |
| `hero` | 72 / 72 | Page titles at desktop width |

In the app they are Tailwind classes: `text-micro` to `text-hero`.

### Roles

| Role | How | Use |
| --- | --- | --- |
| Headline | Cormorant 600, or 700 on cards and dialogs | Every headline |
| `.eyebrow`, `.eyebrow-pill` | Cormorant 15px bold capitals, spaced 0.14em, `ornament` | The Roman capitals over a section |
| `.label-caps` | Inter 11px semibold capitals, spaced 0.06em, case forms on | Field labels, column heads |
| Route name | Inter semibold, `body` in lists, `lead` on cards | A route |
| Rate, score, figure | Inter semibold, tabular figures | Every live number |
| Text | Inter 400, 500 for emphasis | Sentences, notes, sources |

No bold Inter: 600 is the heaviest. No italic, anywhere. When part of a headline needs to stand apart, it takes the muted colour, like "Hermes is the guide." (from the unslop pass, 4 Dec 2026).

The app loads both families from Google Fonts through `next/font`, which serves them from the site. The files in `fonts/` are the ones the share images use: `Hermes Cormorant` (lining figures built in) and `Hermes Inter` SemiBold (tabular figures built in), since the image renderer can't turn OpenType features on. Emails set Georgia and Arial, since mail apps don't load web fonts.

## Shapes: the wing, the pill, the plaque and the arch

Hermes frames content the way a fresco frames a scene, and rounds it the way the wing mark does: every feather ends in a curve, the narrow ones in half circles (owner's ask, 5 Dec 2026, after Aave, Gloam and Titan).

- **Corners** come from six steps on 4px, plus circles. Nothing sets a corner outside them (`npm run check:shape`). Arches keep their own curve.

| Step | Size | Use |
| --- | --- | --- |
| `rounded-tile` | 8px | Keys, tooltips, a small tile inside a row |
| `rounded-row` | 12px | Rows, menu items, notices, single-line inputs |
| `rounded-field` | 16px | Boxes inside a card: what lands, a quote list, the Why panel |
| `rounded-inset` | 20px | A card's inner frame, 4px in |
| `rounded-card` | 24px | Cards, dialogs, plaques |
| `rounded-panel` | 32px | Wide panels and plates that hold cards |
| `rounded-full` | half | Circles: logos, medallions, icon buttons, meters |

- **Nesting**: an inner curve is the outer one less the gap when the gap is small, so both share a centre (a plaque's 24 outside, 20 inside its 4px mat). A box with little padding takes a smaller step, never the card's.
- **Pills**: every button, toggle, chip and tag, its radius half its height. Three rules, after Diego Haz (5 Dec 2026):
  - I. Concentric icon: an icon in a circle sits in the round end with the same gap on top, bottom and side, pulled in with a negative margin (the gap less the padding).
  - II. Optical end: the curve eats the corners, so a text side gets the radius times (1 − π/4) more padding. The real radius, half the height, never 999px.
  - III. Either side, or none: the edges sit on `:first-child` and `:last-child`, so the rules hold when the icon moves or leaves.
  Size classes (`pill-20` to `pill-52`) set the height, the padding and the icon circle. Toggles are pills in a `.segmented` pill. A box around a pill (`.pill-field`, the amount box around the token pill) takes the pill's radius plus its gap and frame, so both curves share a centre, and its text side takes the optical end. See the Button card.

- **Plaque** (`.plaque` + `.plaque-inner`): an outer `frame` line (24px corners), a 4px `mat`, an inner `hairline` (20px). Use it for every panel that holds live content: the rate board, the deposit panel, the hero, the route page header.
- **Arch** (`.arch`): the plaque's top corners turned into the fresco's curve. Set the curve with `--arch`: `arch-44` on small cards on phones, `arch-80` by default, `arch-120` for the hero at desktop width. The inner rule follows the arch 4px in. Deep arches on cards, gentle ones on wide panels.
- The **diamond** (`.diamond`, a 6px square turned 45°, in `gilt`) is the bullet, the divider and the Top rated mark.
- A route's **logo** (`.route-logo`) is its protocol's own mark on the brand's colour, in a circle with a hairline ring (owner's call, 4 Dec 2026). The files are in `frontend/public/protocols`, with their sources. The **medallion** (`.medallion`), two letters in Inter on `secondary` ringed in `gilt`, stands in only while a protocol has no logo file.
- Shadows are six tokens, long, low and umber, never a soft grey glow: `shadow-card` (a card's own edge: a hairline lift in Aurora, a faint top light in Night), `shadow-raised` (a small card lifted off a plaque), `shadow-plaque` (under the hero and route page plaques), `shadow-menu` (the app menu, the cookie banner), `shadow-dialog` (every dialog) and `shadow-sheet` (a bottom sheet, cast upward). A ring (`0 0 0 Npx`) draws a line, not a shadow, and may stay.

## Layout

- The app opens on the tool, the way a swap app does: no hero, no section links in the header. The header holds the logo, the network pill, the wallet and the menu.
- Phones and tablets (under 1024px) put one deposit card first: amount and token, then the route, then one button.
- A route row is the medallion, the name, what you hold, "Safety 98" and one number: the APY before an amount, what it leaves over the horizon after one.
- Rates show before an amount is typed. Explaining Hermes belongs to the landing page, route pages and Docs, never the cards.
- The landing page stacks arched sections on `background`, with a footer in Night colours in either theme: one halftone print, the links in its dark sky, the temple beside them and the beta note on the light at the bottom.

## Imagery

- The hero is `aurora-banner.jpg`: Reni's Aurora with the Hermes mark as Apollo. No protocol marks on it.
- On the landing page the hero is drawn live. At rest it is the colour painting. Under the pointer it turns into a four-tone dither, from Night's background to its gold (umber to vellum in Aurora), and a depth map (`aurora-banner-depth.jpg`, Depth Anything V2 Small) turns it toward the pointer. The Hermes mark keeps its own colours, and the top rated routes ride figures on it as small tags.
- The footer carries no art (owner's call, 14 Dec 2026): Night colours on the card's fill, the line and the links, then the beta note in the muted text.
- Share images set Hermes in flight with his caduceus (`hermes-caduceus.jpg`) in an arch, on vellum in a gilt frame.
- Emails use a Roman marble of Hermes (`email-hermes.jpg`, The Metropolitan Museum of Art, open access) in a gilt double arch, in Night colours.
- Use classical art only: frescoes and marbles, public domain or open access. No stock photos, 3D renders or illustrated mascots, with one exception: Tala (below).

## Mascot

- Tala is the one mascot (owner's call, 9 Dec 2026): a terracotta felt egg in Hermes's winged hat, holding one letter sealed with the Hermes wing. Tala carries news, never money, and is also the Telegram group's bot.
- Felt renders for the landing page, X and launches. The flat master in the app, emails and anything under 120px. The small master under 48px, the avatar in round slots and profile pictures, the logo wing alone under 20px.
- Each state has one place: wave on the welcome card, think while Match ranks, walk while something loads, cheer on the finish card, worry when status degrades, empty in an empty Portfolio, sleep in maintenance.
- Tala's colours (terracotta, cream, gilt, vellum, wax and umber) stay the same in both themes. Never teal.
- Never in the deposit dialog or anywhere a wallet signs, never with coins or charts, never saying anything about returns, one per screen.
- Files, palette, rules and the rig that draws a new pose: `assets/Mascot` (open `tala-sheet.html` in a browser).

## Iconography

- Icons come from Lucide (`lucide-react`), outline style, 14 to 16px, in `muted-foreground` or the text colour beside them.
- The ones in use: Check, Loader2, ExternalLink, ArrowRight, Info, AlertTriangle, AlertCircle, X, Wallet, RotateCw, ChevronRight, ChevronDown, ArrowDown, Split.
- A warning or error always pairs its icon with words.
- States take a status icon of their own (`StatusIcon` in `frontend/components/ui/status-chip.tsx`, drawn on 20px): a dashed circle for not started, a half for in progress, three quarters for in review, a check in a filled circle for done, a cross for failed, a mark for an alert, two bars for paused, a dash for off, a clock for expired. An open ring for a state still open, a filled circle for one that ended. In a chip (`StatusChip`), the icon and the word sit on a 12% tint of the tone's colour (`success`, `warning`, `destructive`; `secondary` for info), a pill with the icon in its round end.
- Ornament is the diamond and the ↗ arrow, never emoji.

## Motion

- Every UI animation runs under 300ms (owner's rule, 5 Dec 2026), on three tokens: `motion-hover` 150ms for hovers and colour changes, `motion-fade` 200ms for a fade or a panel coming in, `motion-travel` 250ms for something that travels (a progress bar filling, the tour's spotlight moving), all easing out. Never 300ms or more: `npm run check:tokens` fails on any other `duration-*`. A scroll Hermes starts jumps instead of gliding, since a browser's smooth scroll takes longer. Three motions run on their own clock, since they have no end to wait for: the rate strip's loop, the loading sweep under the app's header while rates load, and the rise, which follows the scroll.
- Sections rise into view as they scroll in (`.reveal`, CSS only). The live rate strip on the landing page runs as a slow marquee and pauses on hover.
- On hover a teal button brightens 5%, a framed button fills with `secondary` and its border turns `gilt`, a soft button's fill turns `hairline`, and a route row in the app fills with `plate`.
- A hover never moves anything around it. Hover changes a colour, a fill, a border's colour or an underline, never the weight, size, padding or border width, so nothing beside it shifts. A selected toggle keeps its weight too: the selection shows in its fill.
- The hero fresco moves only with the pointer, never on load: it turns a little toward the pointer in depth, turns to dither in a soft circle under it, and its wake leaves grain that fades back to colour in 280ms. The turn and the light follow the pointer on a 45ms time constant, so they settle within 300ms. No idle loop, nothing offscreen.
- The footer's halftone never moves: it is drawn once per size.
- All motion stops under `prefers-reduced-motion`.

## States and focus

- Every focusable element shows a 2px solid `ring` outline, 2px out.
- Disabled controls drop to 50% opacity and show a not-allowed cursor.
- A double click on a button or a toggle never highlights its label (`user-select: none`). The app is a tool, like a swap app (owner's call, 6 Dec 2026): its pages (the routes, Portfolio, Settings), its header and footer, and every dialog and sheet don't select on a click. What you read stays selectable: Docs, the landing page and the route pages. A field always selects, and an error notice does too, so it can be copied into a message.
- A live number that fails to load drops out with its route. Never show a stale or made-up value in its place.
