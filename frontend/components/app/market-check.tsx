import { cn } from "@/lib/utils"
import { DataPoweredBy } from "./coingecko-credit"
import { GeckoTerminalCredit } from "./coingecko-market"
import type { MarketFact } from "./market"
import type { Authority, MarketCheck, TokenControl, Venues } from "@/lib/api/market-check-api"

// The Market check beside a route, from CoinGecko's market data and Hermes's own read of the chain: who controls the
// route's tokens and where a staking token trades, with how deep each market is. No hooks, so the route pages render it
// on the server and the app's picked route on the client. The price check before each swap is in price-check.tsx.

const usdText = (value: number) =>
  value >= 1e9
    ? `$${(value / 1e9).toFixed(2)}B`
    : value >= 1e6
      ? `$${(value / 1e6).toFixed(2)}M`
      : value >= 1e4
        ? `$${Math.round(value / 1e3)}K`
        : `$${Math.round(value).toLocaleString("en-US")}`

const solText = (value: number) => `${Math.round(value).toLocaleString("en-US")} SOL`

// Who can mint a token, in words, from Hermes's read of its mint account, GeckoTerminal's flag where the chain
// couldn't be read
function mintFact(token: TokenControl, protocol: string): MarketFact | null {
  const label = `Who can mint ${token.symbol}`
  const authority = token.mintAuthority
  if (authority.chain === "program") {
    return authority.stakePool
      ? {
          label,
          value: "Its stake pool",
          note: `Only ${protocol}'s stake pool can mint it, when SOL comes in: its mint authority is the pool's own program address, which no key can sign for`,
        }
      : {
          label,
          value: "A program",
          note: `Only ${protocol}'s program can mint it: its mint authority is a program address, which no key can sign for`,
        }
  }
  if (authority.chain === "key") {
    return token.issuer
      ? { label, value: token.issuer, note: `A key held by its issuer. ${token.issuer} mints ${token.symbol} as dollars come in` }
      : { label, value: "A key", note: `Whoever holds this key can mint more ${token.symbol}`, tone: "warning" }
  }
  if (authority.chain === "none") return { label, value: "No one", note: "It has no mint authority, so its supply is fixed" }
  return coingeckoOnly(label, authority, "mint more")
}

function freezeFact(token: TokenControl): MarketFact | null {
  const label = `Who can freeze ${token.symbol}`
  const authority = token.freezeAuthority
  if (authority.chain === "none") return { label, value: "No one", note: `It has no freeze authority: no one can lock the ${token.symbol} in your wallet` }
  if (authority.chain === "key") {
    return token.issuer
      ? { label, value: token.issuer, note: `A key held by ${token.issuer} can freeze any ${token.symbol} account. Stablecoin issuers keep this power` }
      : { label, value: "A key", note: `Whoever holds this key can freeze holders' ${token.symbol}`, tone: "warning" }
  }
  if (authority.chain === "program") return { label, value: "A program", note: "A program address holds it, which no key can sign for" }
  return coingeckoOnly(label, authority, "freeze accounts")
}

function coingeckoOnly(label: string, authority: Authority, what: string): MarketFact | null {
  if (authority.coingecko === "no") return { label, value: "No one", note: "GeckoTerminal finds no authority. Hermes couldn't read the chain just now" }
  if (authority.coingecko === "yes") {
    return { label, value: "Someone", note: `GeckoTerminal finds an authority that can ${what}. Hermes couldn't read the chain just now` }
  }
  return null
}

/**
 * Who controls the tokens a route takes in and gives back, as facts beside the route's other market facts
 */
export function tokenControlFacts(check: MarketCheck, protocol: string): MarketFact[] {
  const facts: MarketFact[] = []
  for (const token of check.tokens) {
    const mint = mintFact(token, protocol)
    const freeze = freezeFact(token)
    if (mint) facts.push(mint)
    if (freeze) facts.push(freeze)
    if (token.honeypot) {
      facts.push({ label: `Can ${token.symbol} be sold`, value: "Flagged", note: "GeckoTerminal flags it as a token that can't be sold back", tone: "critical" })
    }
  }
  const liquidity = check.liquidity
  if (liquidity) {
    const drain = liquidity.drain
    const hours = drain ? Math.max(1, Math.round((Date.now() - Date.parse(drain.highAt)) / 3_600_000)) : 0
    facts.push({
      label: "In its trading pools",
      value: solText(liquidity.nowSol),
      note: drain
        ? `Down ${Math.round(drain.drop * 100)}% from ${solText(drain.highSol)} ${hours} ${hours === 1 ? "hour" : "hours"} ago: selling costs more until it comes back`
        : `In ${liquidity.pools} ${liquidity.pools === 1 ? "pool" : "pools"} against SOL and dollars. Hermes alerts when this falls 35% in a day`,
      tone: drain ? "critical" : undefined,
    })
  }
  return facts
}

export function venuesSummary(venues: Venues, symbol: string): string {
  const { total } = venues
  const markets = total.exchanges + total.onchain
  const where =
    total.exchanges && total.onchain
      ? `${total.exchanges} on exchanges and ${total.onchain} onchain`
      : total.exchanges
        ? `${total.exchanges === 1 ? "on one exchange" : `all on exchanges`}`
        : "all onchain"
  return `About ${usdText(total.sellTo2pctUsd)} of selling moves ${symbol}'s price 2% across ${markets} ${markets === 1 ? "market" : "markets"}, ${where}. ${usdText(total.volume24hUsd)} traded in the last 24 hours.`
}

/**
 * Where a staking token trades: each market's 24-hour volume and the selling that moves its price 2% (CoinGecko)
 */
export function VenuesTable({ venues, symbol, className }: { venues: Venues; symbol: string; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="rounded-field bg-plate px-4 py-3">
        <table className="w-full border-collapse text-small tabular-nums">
          <caption className="sr-only">
            Where {symbol} trades, with each market&apos;s volume over 24 hours and the selling that moves its price 2%
          </caption>
          <thead>
            <tr className="label-caps text-micro text-muted-foreground">
              <th scope="col" className="pb-1 text-left font-semibold">Market</th>
              <th scope="col" className="whitespace-nowrap pb-1 pl-3 text-right font-semibold">24h</th>
              <th scope="col" className="whitespace-nowrap pb-1 pl-3 text-right font-semibold">To −2%</th>
            </tr>
          </thead>
          <tbody>
            {venues.list.map((venue) => (
              <tr key={venue.name} className="align-top">
                <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                  <span className="block">{venue.name}</span>
                  <span className="block text-micro font-normal text-muted-foreground">
                    {venue.onchain ? "Onchain" : "Exchange"} · {venue.pairs.slice(0, 2).join(", ")}
                    {venue.pairs.length > 2 ? ` +${venue.pairs.length - 2}` : ""}
                  </span>
                </th>
                <td className="whitespace-nowrap py-1.5 pl-3 text-right">{usdText(venue.volume24hUsd)}</td>
                <td className="whitespace-nowrap py-1.5 pl-3 text-right">{venue.sellTo2pctUsd !== null ? usdText(venue.sellTo2pctUsd) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-micro text-muted-foreground">
        To −2% is the selling that moves each market&apos;s price 2% down, from CoinGecko. An exchange needs a deposit there first.
        Hermes exits through Jupiter, onchain{venues.more > 0 ? `. ${venues.more} smaller ${venues.more === 1 ? "market" : "markets"} not shown` : ""}.
      </p>
    </div>
  )
}

// The credits CoinGecko's attribution guide asks for, next to the data: "Data powered by" beside CoinGecko's logo,
// GeckoTerminal by name, and Hermes's own chain read
export function MarketCheckCredits({
  check,
  className,
  size,
}: {
  check: MarketCheck
  className?: string
  size?: "micro" | "small"
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1", className ?? "text-small text-muted-foreground")}>
      <DataPoweredBy url={check.attribution.url} size={size} />
      <GeckoTerminalCredit url={check.onchainAttribution.url} />
      <span>Mint and freeze authorities read on chain by Hermes</span>
    </div>
  )
}

// "USDC", "USDC and jlUSDC": the tokens a route's check covers, for its title
export function checkedSymbols(check: MarketCheck): string {
  const symbols = [...new Set(check.tokens.map((token) => token.symbol))]
  return symbols.length > 1 ? `${symbols.slice(0, -1).join(", ")} and ${symbols[symbols.length - 1]}` : (symbols[0] ?? "the tokens")
}
