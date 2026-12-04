# Hermes design system

The Hermes brand book: how Hermes speaks, its colours, type, shapes and components. Every value here comes from `frontend/app/globals.css` and the brand files. Change a value there first, then here.

Night is the default theme, on the site and in the brand (owner's call, 4 Dec 2026).

| Path | What |
| --- | --- |
| `tokens.json` | Every token: colours in both themes, type, spacing, radii, arches, shadows. Each has a usage note |
| `tokens.css` | The same tokens as CSS custom properties, generated from `tokens.json` |
| `components/bundle.css` | The component classes, built on the tokens |
| `components/<Name>/` | One card per component: `preview.html` (open it in a browser) and `README.md` (when and how to use it) |
| `assets/` | Notes on the logos and art. The files live in `frontend/public/brand` and `frontend/assets/images` |
| `frontend/assets/fonts` | The font files (SIL Open Font License) |

---

Hermes is a guide to Solana yield. It shows live rates side by side, rates every route with a Safety Score, and builds a deposit the user signs in their own wallet. The look comes from Guido Reni's Aurora fresco (1614): umber night, parchment and gold, a teal from the logo, and arched frames. Night is the default theme. Build every Hermes surface from these tokens, styles and assets.

## Voice and words

Hermes talks like a careful guide, never like a promoter. Plain words, short sentences, no hype.

- Write sentences of under 25 words. One idea each.
- Address the reader as "you": "Your wallet signs it."
- Use sentence case for everything a person reads: buttons, headings, labels. Roman capitals come from the Cinzel face, never from typing in caps.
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
- Set the best APY in `ink`, the teal made dark enough to read as text. Links and "This route" use `ink` too.
- Use `ornament` (terracotta, gold at night) for eyebrows, Roman numerals and section pills.
- Gilt is for frames and ornament, never text: `gilt`, `frame` and `hairline` all sit under 3:1 on `card`.
- Colour the Safety Score by tier, always beside the number or a word: `success` from 80, `warning` from 60, `destructive` under 60.
- Notes take a surface and a line: `warning-surface` with `warning-line`, `destructive-surface` with `destructive-line`, `ink-surface` with `ink-line`.
- Mark the selected route row with `accent`, and the current route in a list with `ink-surface`.
- Two source values miss the floor and stay as they are: `placeholder` (3.6:1 on `card` in Aurora), so a placeholder never carries needed words, and `frame` as a control border (1.9:1), so a framed button always has a clear label.

## Type

Three faces, each with one job.

- **Display** (`display`: Cormorant Garamond) for headlines and route names. Always with lining figures, so "Project 0" never reads as "Project o". `Hermes Cormorant` is Cormorant Garamond with lining figures built in, for renderers that can't turn on `lnum`.
- **Roman** (`roman`: Cinzel) for rates, scores, eyebrows and labels. Cinzel is all capitals by design.
- **Sans** (`sans`: Inter) for sentences, amounts and inputs. Figures are tabular everywhere, so columns of numbers line up.

| Style | Use |
| --- | --- |
| `hero` 70px | The landing headline. 58px on tablets, 46px on phones |
| `title` 56px | Route pages and section titles. 40px on phones |
| `heading` 34px, `card-title` 26px | Plaques, dialogs, cards |
| `route-name` 19px bold | A route in a list |
| `figure` 34px, `score` 17px, `rate` 16px | Live numbers in Cinzel |
| `eyebrow` 13px, `pill-label` 11px, `label` 11px | Tracked Roman capitals over sections and columns |
| `body` 16px, `small` 14px, `meta` 12px | Sentences, notes, sources |
| `button` 15px semibold | Button labels |
| `chip` 10px | The smallest text anywhere |

No italic, anywhere. When part of a headline needs to stand apart, it takes the muted colour, like "Hermes is the guide." (from the unslop pass, 4 Dec 2026).

The app loads all three faces from Google Fonts: Cormorant Garamond 500 to 700, Cinzel 500 to 700, and Inter. The files in `fonts/` are the ones the share images use. Emails set Georgia and Arial, since mail apps don't load web fonts.

## Shapes: the plaque and the arch

Hermes frames content the way a fresco frames a scene.

- **Plaque** (`.plaque` + `.plaque-inner`): an outer `frame` line, a 4px `mat`, an inner `hairline`. Use it for every panel that holds live content: the rate board, the deposit panel, the hero, the route page header.
- **Arch** (`.arch`): the plaque's top corners turned into the fresco's curve. Set the curve with `--arch`: `arch-44` on small cards on phones, `arch-80` by default, `arch-120` for the hero at desktop width. The inner rule follows the arch 4px in. Deep arches on cards, gentle ones on wide panels.
- Corners are nearly square everywhere else: `radius-md` (4px) for buttons, inputs and plaques, `radius-sm` (2px) for the inner rule. Pills (`radius-pill`) only for medallions, section pills and chips.
- The **diamond** (`.diamond`, a 6px square turned 45°, in `gilt`) is the bullet, the divider and the Top rated mark.
- A route's **logo** (`.route-logo`) is its protocol's own mark on the brand's colour, in a circle with a hairline ring (owner's call, 4 Dec 2026). The files are in `frontend/public/protocols`, with their sources. The **medallion** (`.medallion`), two letters in Cinzel on `secondary` ringed in `gilt`, stands in only while a protocol has no logo file.
- Shadows are long, low and umber: `shadow-plaque` under the hero, `shadow-card` under cards on plaster, `shadow-dialog` under dialogs. Never a soft grey glow.

## Layout

- The app opens on the tool, the way a swap app does: no hero, no section links in the header. The header holds the logo, the network pill, the wallet and the menu.
- Phones and tablets (under 1024px) put one deposit card first: amount and token, then the route, then one button.
- A route row is the medallion, the name, what you hold, "Safety 98" and one number: the APY before an amount, what it leaves over the horizon after one.
- Rates show before an amount is typed. Explaining Hermes belongs to the landing page, route pages and Docs, never the cards.
- The landing page stacks arched sections on `background`, with a footer in Night colours in either theme.

## Imagery

- The hero is `aurora-banner.jpg`: Reni's Aurora with the Hermes mark as Apollo. No protocol marks on it.
- Share images set Hermes in flight with his caduceus (`hermes-caduceus.jpg`) in an arch, on vellum in a gilt frame.
- Emails use a Roman marble of Hermes (`email-hermes.jpg`, The Metropolitan Museum of Art, open access) in a gilt double arch, in Night colours.
- Use classical art only: frescoes and marbles, public domain or open access. No stock photos, 3D renders or illustrated mascots.

## Iconography

- Icons come from Lucide (`lucide-react`), outline style, 14 to 16px, in `muted-foreground` or the text colour beside them.
- The ones in use: Check, Loader2, ExternalLink, ArrowRight, Info, AlertTriangle, AlertCircle, X, Wallet, RotateCw, ChevronRight, ChevronDown, ArrowDown, Split.
- A warning or error always pairs its icon with words.
- Ornament is the diamond and the ↗ arrow, never emoji.

## Motion

- Sections rise into view as they scroll in (`.reveal`, CSS only). The live rate strip on the landing page runs as a slow marquee and pauses on hover.
- On hover a teal button brightens 5%, a framed button fills with `secondary` and its border turns `gilt`, and a route row fills with `secondary` at 60%.
- A hover never moves anything around it. Hover changes a colour, a fill, a border's colour or an underline, never the weight, size, padding or border width, so nothing beside it shifts. A selected toggle keeps its weight too: the selection shows in its fill.
- All motion stops under `prefers-reduced-motion`.

## States and focus

- Every focusable element shows a 2px solid `ring` outline, 2px out.
- Disabled controls drop to 50% opacity and show a not-allowed cursor.
- A double click on a button or a toggle never highlights its label (`user-select: none`). Text people may copy, like an address or an APY in a sentence, stays selectable.
- A live number that fails to load drops out with its route. Never show a stale or made-up value in its place.
