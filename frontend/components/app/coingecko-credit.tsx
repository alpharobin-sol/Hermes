import { cn } from "@/lib/utils"

// CoinGecko's attribution, the way the owner picked from CoinGecko's attribution guide (15 Dec 2026): "Data powered by"
// in Inter beside CoinGecko's logo, the logo linked to CoinGecko, close to the data it covers. The logos are CoinGecko's
// Brand Kit files, unchanged: CG-Lockup.svg (white wordmark) on Night and CG-Lockup-2.svg (dark wordmark) on Aurora.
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

/** "Data powered by [CoinGecko]", the logo linked to CoinGecko */
export function DataPoweredBy({
  url = COINGECKO_URL,
  size = "micro",
  className,
}: {
  url?: string
  size?: keyof typeof LOGO_HEIGHT
  className?: string
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      Data powered by
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 rounded-tile">
        <CoinGeckoLogo size={size} />
      </a>
    </span>
  )
}
