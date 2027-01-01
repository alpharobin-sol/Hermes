# Protocol logos

Each protocol's own mark, used to identify its routes (owner's call, 4 Dec 2026). The logos belong to their owners.
Showing one doesn't mean a partnership: Hermes routes to these protocols.

Each file is a 256 square tile: the official mark, untouched apart from colour where noted, centered on the brand's
own colour. The app rounds it to a circle (`frontend/components/route-logo.tsx`), and `frontend/lib/protocol-logos.ts`
maps route ids to files.

| File | Mark | Source | Tile |
| --- | --- | --- | --- |
| `jito.svg` | Jito wordmark (Jito has no symbol), shown white as on its app icon | jito.network/jito-black.svg | black, as jito.network's app icon |
| `marinade.svg` | Chef's hat, white | Marinade press kit (docs.marinade.finance, partnerships/marinade-press-kit), Marinade-symbol-white.svg | #0C9790, marinade.finance's app icon |
| `jpool.svg` | J | docs.jpool.one/assets/j-sign.svg | white, the site's background |
| `sanctum.svg` | Cloud on its blue circle | Sanctum docs, Cloud Symbol (Circle, Blue).svg (press kit at learn.sanctum.so) | #6DC4FE, part of the mark |
| `blazestake.png` | Flame over waves | stake.solblaze.org/assets/logo_transparent.png (press kit at stake-docs.solblaze.org), 500px, the only size published | #1A202C, as its logo.png |
| `binance.svg` | Binance mark, in today's yellow #F0B90B | Wikimedia Commons, Binance_Logo.svg (Binance publishes no vector) | #0B0E11, Binance's app icon |
| `jupiter.svg` | Jupiter mark, the version for dark backgrounds | Jupiter brand kit (developers.jup.ag, resources/brand-kit), logo-dark.svg | #0B0E13, jup.ag's icon |
| `drift.svg` | Striped D, white | drift.trade's header logo (D-logo.svg) | #030305, drift.trade's app icon |
| `helius.svg` | Sun | Helius brand kit (helius.dev/brand), Helius-Icon.svg | black |
| `bybit.svg` | Bybit wordmark, white with the orange I (Bybit has no symbol) | bybit.com's header logo | black, Bybit's app icon |
| `kamino.svg` | Kamino k, in the kit's #C6F4FF | Kamino brand kit (docs.kamino.com, resources/brand), icon-white.svg | #001F46, the kit's token icon |
| `project0.svg` | Project 0 symbol, white | Project 0 media kit (0.xyz/brand-kit), Project-0_Symbol_BW-Negative.svg | #0B0B11 to #1E468C to #AA87FA, its web app icon's gradient |
| `steakhouse.svg` | Bull on its tile | steakhouse.financial/logos/bull.svg | #086552, part of the file |
| `nysa.png` | Nysa mark, its pink to violet gradient (Nysa publishes no vector) | nysa.finance/assets/logo-mark.png, 800px | #000000, app.nysa.finance's theme colour. Fetched 15 Dec 2026 |
| `hastra.svg` | Hastra mark, its two blues | hastra.io/favicon.svg | white, hastra.io's background. Fetched 26 Dec 2026 |
| `onre.png` | OnRe mark, black on its cream | onre.finance apple-touch icon (Webclip.png), 256px | cream, OnRe's own tile. Fetched 28 Dec 2026 |
| `perena.png` | Perena mark, white on its purple gradient | perena.org maskable icon (maskable-icon-512x512.png), resized to 256px | Perena's own tile. Fetched 30 Dec 2026 |

Fetched 4 Dec 2026. To add a protocol: take its mark from its own site or brand kit (vector where there is one), put it
on its brand colour in the same tile, and list it here and in `protocol-logos.ts`.
