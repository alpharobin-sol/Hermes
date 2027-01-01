# Hermes design system

How Hermes speaks and looks: its words, colours, type, shapes, motion and art. Every value here comes from
`frontend/app/globals.css` and the brand files. Change a value there first, then in `tokens.json`, then run
`npm run tokens` in `frontend`. `npm run check:tokens` (also in CI) fails when `tokens.json`, `tokens.css` and
`globals.css` disagree, on a shadow that isn't a token and on a transition off the motion tokens.

Dark is the default theme, called night. Light, called paper, is a choice in the footer and in Settings, with Auto for
the device's own. Each is drawn for itself: its own greys, its own hero sky and hills, its own art (1 January 2027). Pages print in light.

| Path | What |
| --- | --- |
| `tokens.json` | Every token: colours in both themes, type, spacing, corners, shadows, motion. Each has a usage note |
| `tokens.css` | The same tokens as CSS custom properties. The part between `tokens:start` and `tokens:end` is generated from `tokens.json` (`npm run tokens` in `frontend`); the role classes and fonts after it are written by hand |
| `components/bundle.css` | Generated: `frontend/app/globals.css` run through Tailwind against the previews (`npm run design:bundle` in `frontend`), so every card uses the app's own classes. Don't edit it by hand |
| `components/<Name>/` | One card per component: `preview.html` (open it in a browser, light and dark side by side) and `README.md`, what it is, its sizes and states, its rules and where its code lives |
| `assets/Logos` | The logo's SVG masters, copied to `frontend/public/brand` by `npm run tokens` |
| `assets/ascii` | Every picture, drawn in characters: the sources, the scripts that redraw them, and provenance |
| `assets/Mascot` | Tala the mascot: renders, flat masters, states, the sheet and the rig; its images copied to `frontend/public/brand/mascot` by `npm run tokens` |
| `assets/Art` | Notes on every other piece of art and where it's used |
| `hermesagg.xyz/brand` | The public brand guide: logo, colour, type, shape, art, voice and every file, with a zip of them all. Its files are listed once in `frontend/lib/brand-kit.json`; `frontend/scripts/brand-kit.mjs` zips them before every build |

---

Hermes compares Solana yield routes before you deposit: today's APY, what each would leave after costs,
how you get out, and a Safety Score from live data. The deposit is built for your own wallet to sign. The look is an
editorial one: umber or white, thin rules, real product panels, and classical art in characters under a gold dawn
behind it.

## Voice and words

Hermes talks like a careful analyst, never like a promoter. Plain words, short sentences, no hype.

- Write sentences of under 25 words. One idea each.
- Address the reader as "you": "Your wallet signs it."
- Use sentence case for everything a person reads: buttons, headings, labels. Capitals come from a class (`.eyebrow`,
  `.label-caps`), never from typing in caps.
- Every number is live and names its source. Never write an APY or a TVL that the data didn't give you.
- A figure that's stale, failed or missing says so in words. It never shows as zero.
- Say what a thing does: "Compare routes", "Review deposit", "Help me choose".
- No emoji anywhere: not in the app, emails, Telegram or X.

| Write | Never write |
| --- | --- |
| "Compare today's rates side by side" | "Earn insane yields" |
| "What you could earn after costs" | "Maximise your returns" |
| "Hermes routes to Jito" | "Hermes partnered with Jito" (until a deal is agreed) |
| "Top rated: Safety Score 80 or more" | "The safest route" |
| "Withdrawals may wait while the reserve is borrowed" | "Withdraw any time, no risk" |
| "No Hermes fee today" | "Free forever" |
| "Rates move. Nothing here is a promise" | "Guaranteed", "risk-free", "audited" |

Real copy to match:

- Headline: "Compare Solana yield before you deposit."
- Outage: "Live rates are unavailable right now, so no figures are shown. No figure here is a zero."
- Warning: "Exit may wait."
- Error: "You declined in your wallet. Nothing was sent."

## Colour

Hermes wears the colours of Guido Reni's Aurora (1614), the fresco it began with (design lead's call, 1 January 2027).
Dark, the default, is the painting's umber. Light is white. Dark is never one flat brown on another: as in the painting,
each step turns from red towards yellow as it brightens, so surfaces rise in small even steps and the light on them is
gold. Two accents carry the rest: gold is the light (a panel's top edge, the glow over a page, the art, small labels) and
the logo's teal is the action (the main button, what is live, what is picked). Every text pair holds 4.5:1 in both themes.

| Colour | Hex | Role |
| --- | --- | --- |
| Umber | #160B08 | The dark theme's ground, and the footer in both themes. Cards rise to #231610, menus to #2C1D15, fills to #37261B |
| White | #FFFFFF | The light theme's ground. The app sits on #FAF7F2 so its white cards read. Words are a deep umber, #23110B |
| Parchment | #F7E6C4 | Words on umber (`foreground` in dark, `hero-white`); #CDB799 for second text |
| Gold | #F3C57A | The Aurora's sky (`hero-gold`): the art, the light on a dark panel, a ground for covers. As a label it is `ornament`. Never a button or a number. The one-colour ink lockup goes on it, not the teal wing |
| Teal | #1AB5B7 | The logo's colour (`teal-fill`, `primary`): the wing, the main button, selection bars, live dots, chart lines. Never text |
| Teal text | #086264 | `teal`: links, live figures and the best number in a list; #4FD6D7 on umber. 6.2:1 or more on every ground |

- Set the page on `background`. Put product panels, dialogs and the route list on `card` (white on white, with a hairline; a lit step above the umber in dark).
- Set text in `foreground`; labels, sources, units and read times in `muted-foreground`.
- The primary action is teal (`primary`) with umber words, in both themes. One per view. Everything else is a frame
  (`btn-frame`), a fill (`secondary`) or a link.
- Semantic colours always come with a word: `success` (Confirmed, Healthy), `warning` (Careful, Stale, Exit may wait),
  `destructive` (Failed, Declined). Colour alone never says good or wrong.
- A switch that is on is `teal-fill` with an umber thumb. Off, its track is a mid sand with a white thumb, so it shows on
  any surface.
- Charts are teal (owner's call, 15 Dec 2026): `chart-1`, one hue per chart, nothing filled under a line. Never text.
- Notices take a surface and a line: `warning-surface` with `warning-line`, `destructive-surface` with
  `destructive-line`, `teal-surface` with `teal-line`.
- Mark the selected route row with `accent`, a teal tint.
- Lines: `hairline` between sections, `row-line` between rows, `border` for cards, `gilt` for control outlines. `gilt`
  is a line, never a fill or text.
- A dark `.panel` is lit from above: its edge runs from gold to `frame`, over a faint gold wash at its head. The app's
  ground has one low gold light overhead (`.app-ground`). Nothing else in the app glows.
- The hero follows the theme: umber to a gold dawn, or white with the same gold low on the horizon
  (`--sky-0` to `--sky-5` in `globals.css`). The footer is umber in both, and its words use the fixed `hero-white`
  (15.7:1) and `hero-white-muted`.

## Type

Two families, one job each, both self-hosted from `frontend/app/fonts` (SIL Open Font License 1.1).

- **Onest** (`sans`, 400 to 700) for the interface, docs, numbers and body text. Figures are tabular wherever a number
  is live, so rates hold their width as they refresh.
- **Source Serif 4 Display** (`display`, 500) for the homepage headline and a few editorial heads: page titles and
  section heads on the site, onboarding titles. Never for numbers, buttons or anything in a money flow.

### The scale

Ten steps. Nothing sets a size, a line height or a letter spacing off the scale: `frontend/scripts/check-type.mjs`
fails the check when one does. In the app they are Tailwind classes, `text-micro` to `text-hero`.

| Step | Size / line | Use |
| --- | --- | --- |
| `micro` | 11 / 16 | Labels in capitals, badges, data age |
| `small` | 13 / 20 | Second lines, sources, notes, table cells on phones |
| `body` | 15 / 24 | Sentences, buttons, route names in a list |
| `lead` | 17 / 26 | Intros and the rate in a row |
| `title` | 20 / 28 | Panel and card titles |
| `heading` | 26 / 32 | Dialog titles, amounts in a review |
| `display-sm` | 34 / 40 | Section heads on phones and live figures |
| `display` | 44 / 50 | Section heads |
| `display-lg` | 56 / 62 | Page titles on tablets |
| `hero` | 76 / 78 | The homepage headline on desktop |

No italic. 600 is the heaviest weight in the interface; 700 is for the rare figure that has to lead a panel.

The share images can't load web fonts, so `frontend/assets/fonts` keeps static cuts of both families
(see its README). Emails set Georgia and Arial, since mail apps don't load web fonts.

## Shape

Thin rules and quiet corners. No gold chrome, no oversized pills. Glass only on the site's header bar, frosted over
the page (`.glass-bar`), with a solid fallback; every other surface is one fill and a hairline.

| Step | Size | Use |
| --- | --- | --- |
| `rounded-tile` | 4px | Keys and tags inside a row |
| `rounded-row` | 8px | Rows, menu items, notices, single-line inputs |
| `rounded-field` | 12px | Boxes inside a card: the quote, the amount field |
| `rounded-inset` | 12px | An inner frame inside a card |
| `rounded-card` | 16px | Cards and dialogs |
| `rounded-panel` | 20px | Wide panels that hold cards |
| `rounded-full` | half | Circles only: logos, live dots, icon buttons |

- Controls (buttons, toggles, chips) are `.pill` with a size class, `pill-20` to `pill-52`, which sets the height, the
  padding and `--control-r`: 6px, 4px from 32px down. Never a full pill. Most buttons are 40px; a dialog's main action is 44px. `npm run check:shape` fails on a corner off the scale.
- Sections are separated by a hairline, not by boxes. A list is rows with `row-line` between them.
- Shadows are six tokens and are rare: `shadow-card` (a card's own edge), `shadow-raised` (a small card lifted off a
  panel), `shadow-plaque` (once, under the product reveal on the homepage), `shadow-menu` (menus, the cookie banner),
  `shadow-dialog` and `shadow-sheet` (a bottom sheet on phones, cast upward).

## Layout

- The site is a reading surface: one column of text up to about 680px, with product panels at full frame width.
- The homepage opens on the hero field (Compare rising from behind ASCII hills), then the protocols it compares, one
  statement, three feature cards, the wallet-free comparison, one route's score part by part, and a short FAQ. The
  footer closes it on the same field, the Aurora fresco in characters across its foot.
- The app opens on the tool. Phones and tablets put the amount first, then the routes, then one button.
- A route row is the protocol's logo, the name, what you hold, the APY, what it leaves after costs, the Safety Score and
  the exit. Rates show before an amount is typed.

## Imagery

- Every picture is ASCII: a source made for Hermes, redrawn as Onest characters in one of three palettes (night,
  gold, paper). From a distance it reads as the picture; up close it is type. Sources, scripts and
  provenance in `assets/ascii`.
- Three subjects: Guido Reni's Aurora (1614, public domain; the footer and the top of the site's inner pages), rolling
  hills at dusk (the hero) and a seated marble Hermes with a caduceus (hidden in the hero's sky, the share images, the
  brand kit).
- Never behind numbers, and never in a dialog where someone connects a wallet or signs.
- A new picture goes through the same scripts before it ships. No photographs, stock, coins or gold.
- Emails still use a Roman marble of Hermes (`email-hermes.jpg`, The Metropolitan Museum of Art, open access); see
  `assets/Art`.

## Guidelines and announcement cards

- `guide/guide.html` is the brand guidelines, 17 pages at 16:9, printed to `frontend/assets/kit/hermes-brand-guidelines.pdf`.
- `guide/social.html` is the announcement card, 1600 x 900, in night, gold or paper: a lockup, an eyebrow, one
  headline and one line under it, with a view fading in from the right. No figures on a card.
- `node guide/render.mjs` (with `PLAYWRIGHT_CORE` pointing at playwright-core) prints both with the site's own fonts,
  logo files and views; the brand kit picks them up from `frontend/assets`.

## Mascot

- Tala is the one mascot (owner's call, 9 Dec 2026): a terracotta felt egg in Hermes's winged hat, holding one letter sealed with the Hermes wing. Tala carries news, never money, and is also the Telegram group's bot.
- Felt renders for the landing page, X and launches. The flat master in the app, emails and anything under 120px. The small master under 48px, the avatar in round slots and profile pictures, the logo wing alone under 20px.
- Each state has one place: wave on the welcome card, think while Match ranks, walk while something loads, cheer on the finish card, worry when status degrades, empty in an empty Portfolio, sleep in maintenance.
- Tala's colours (terracotta, cream, gilt, vellum, wax and umber) stay the same in both themes. Never teal.
- The one picture on Hermes that isn't drawn in characters.
- Never in the deposit dialog or anywhere a wallet signs, never with coins or charts, never saying anything about returns, one per screen.
- Files, palette, rules and the rig that draws a new pose: `assets/Mascot` (open `tala-sheet.html` in a browser).

## Iconography

- Icons come from Lucide (`lucide-react`), outline style, 14 to 16px, in `muted-foreground` or the text colour beside
  them.
- A warning or error always pairs its icon with words.
- No emoji, no ornament glyphs.
- States take a status icon of their own (`StatusIcon` in `frontend/components/ui/status-chip.tsx`, drawn on 20px): a dashed circle for not started, a half for in progress, three quarters for in review, a check in a filled circle for done, a cross for failed, a mark for an alert, two bars for paused, a dash for off, a clock for expired. An open ring for a state still open, a filled circle for one that ended. In a chip (`StatusChip`), the icon and the word sit on a 12% tint of the tone's colour (`success`, `warning`, `destructive`; `secondary` for info), a pill with the icon in its round end.

## Motion

- Every transition runs under 300ms, on three tokens: `motion-hover` 150ms for hovers and colour changes,
  `motion-fade` 200ms for a fade or a dialog opening, `motion-travel` 250ms for something that travels (a progress
  bar, the tour's spotlight). All ease out; nothing bounces. `npm run check:tokens` fails on any other `duration-*`.
- One exception: a blog cover grows to 103.5% inside its frame under the pointer, over 700ms (`motion-picture`,
  `.cover-art` in `globals.css`). Pictures only, never in the app or a money flow.
- Nothing moves for decoration, but for four things on the landing page: the hero's panel, which slides up once on
  load; the hero's lens, which uncovers Hermes in the sky under the pointer; the row of protocol logos, which passes
  slowly and stops under the pointer; and the live figures, whose digits turn through characters, never through other
  digits. In the app and in a money flow, motion only shows progress.
- A hover changes a colour, a fill or an underline, never a weight, size or padding, so nothing beside it shifts.
- All motion stops under `prefers-reduced-motion`, including the loading sweep.

## States and focus

- Every focusable element shows a 2px solid `ring` outline (teal), 2px out.
- Disabled controls drop to 50% opacity and show a not-allowed cursor.
- A double click on a button or a toggle never highlights its label (`user-select: none`). The app's own pages, header,
  footer and dialogs don't select on a click; Docs, the homepage and the route pages do. A field always selects, and
  an error notice does too, so it can be copied into a message.
- A live number that fails to load says so in words and drops out with its route. Never show a stale or made-up value
  in its place.
