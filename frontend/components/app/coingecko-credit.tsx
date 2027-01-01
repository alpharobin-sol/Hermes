import { cn } from "@/lib/utils"

// CoinGecko's attribution, the way the owner picked from CoinGecko's attribution guide (15 Dec 2026): "Data powered by"
// in the site's font beside CoinGecko's logo, the logo linked to CoinGecko, close to the data it covers. The logos are CoinGecko's
// Brand Kit files, unchanged: CG-Lockup.svg (white wordmark) on the dark theme and CG-Lockup-2.svg (dark wordmark) on the light one.
// Never altered, never recoloured, never "partner" or "official data partner".

export const COINGECKO_URL = "https://www.coingecko.com/en/api/?utm_source=hermes&utm_medium=referral"

// The lockup is 1000 by 219. Its wordmark's lowercase letters are about a third of its height, so these heights set
// them level with the text beside it: 18px beside 11px text, 20px beside 13px.
const LOGO_HEIGHT = { micro: "h-[18px]", small: "h-5" } as const

// Plain img tags: CoinGecko's SVG served as it is, with no image pipeline in between
export function CoinGeckoLogo({ size = "micro" }: { size?: keyof typeof LOGO_HEIGHT }) {
  const height = LOGO_HEIGHT[size]
  return (
    <>
      <img src="/brand-logos/coingecko/coingecko-on-light.svg" alt="CoinGecko" className={cn("block w-auto dark:hidden", height)} />
      <img src="/brand-logos/coingecko/coingecko-on-dark.svg" alt="CoinGecko" className={cn("hidden w-auto dark:block", height)} />
    </>
  )
}

/**
 * The market data's credit, beside the data. Since 29 Dec 2026 prices come from Pyth on chain and Jupiter, pools from the chain, and volume,
 * candles and token facts from GeckoTerminal's free API, which asks for its name linked. `url` is kept for callers.
 */
// The source the API last named (its attribution's url): CoinGecko's when the API runs on a CoinGecko key
let lastSourceUrl: string | undefined
export function noteMarketSource(url: string | undefined): void {
  if (url) lastSourceUrl = url
}

// The market data's credit is one line in Docs (no "powered by" on the screens, 29 Dec 2026; out of the footer too,
// 1 Jan 2027). CoinGecko's free data asks to be credited, so the line in Docs stays. This is kept so callers stay as
// they are; it draws nothing.
export function DataPoweredBy(_props: { url?: string; size?: keyof typeof LOGO_HEIGHT; className?: string }) {
  return null
}

/** The one line, for Docs: CoinGecko's attribution guide allows "Data provided by CoinGecko" */
export function MarketDataCredit({ className }: { className?: string }) {
  return (
    <span className={className}>
      Data provided by{" "}
      <a href={COINGECKO_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
        CoinGecko
      </a>{" "}
      and{" "}
      <a href="https://www.geckoterminal.com/?utm_source=hermes&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
        GeckoTerminal
      </a>
    </span>
  )
}
