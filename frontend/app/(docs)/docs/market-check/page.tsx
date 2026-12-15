import Link from "next/link"

import { DataPoweredBy } from "@/components/app/coingecko-credit"
import { Callout, DocTitle, LINK, List, Out, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("market-check")

const COINGECKO = "https://www.coingecko.com/en/api/?utm_source=hermes&utm_medium=referral"
const GECKOTERMINAL = "https://www.geckoterminal.com/?utm_source=hermes&utm_medium=referral"

export default function MarketCheck() {
  return (
    <>
      <DocTitle slug="market-check">
        <p>
          Three questions before you deposit: is the price fair, who controls the token, and can you get out? Hermes answers each
          with CoinGecko&apos;s market data beside its own reads of the chain.
        </p>
      </DocTitle>

      <Section slug="market-check" id="price-check">
        <p>
          Before you sign, Hermes values every swap it builds at CoinGecko&apos;s prices: what leaves your wallet against what lands.
          The deposit, Pay with, withdraw and Reroute dialogs show it as Price check.
        </p>
        <List>
          <li>
            Within 0.5% either way, it reads &ldquo;Within 0.08% of the market price&rdquo;, with &ldquo;Data powered by&rdquo; and
            CoinGecko&apos;s logo under it.
          </li>
          <li>From 0.5% under, it turns amber. From 1% under, red.</li>
          <li>Over means what lands is worth more than CoinGecko&apos;s price says.</li>
        </List>
        <p>
          On 9 Dec 2026, 1 SOL into jupSOL through Jupiter returned 0.8178 jupSOL, 0.34% over CoinGecko&apos;s price.
        </p>
        <Callout>
          <p>
            CoinGecko&apos;s price blends many markets and updates about every minute, so a gap under 0.5% says little. The check
            leaves out network fees and the Jito tip.
          </p>
        </Callout>
        <p>The check is left out when there is nothing to price:</p>
        <List>
          <li>A lending deposit, which is a position in the protocol, not a token in your wallet.</li>
          <li>A jl token, which CoinGecko doesn&apos;t price.</li>
          <li>A token CoinGecko hasn&apos;t seen trade in 6 hours.</li>
        </List>
      </Section>

      <Section slug="market-check" id="control">
        <p>
          Can anyone mint more of a token, or freeze the tokens in your wallet? Hermes reads each token&apos;s mint account on chain.
          An authority that is a program address has no private key, so only that program&apos;s rules can use it.
          GeckoTerminal&apos;s flags show beside Hermes&apos;s reading.
        </p>
        <Table
          head={["Token", "Who can mint", "Who can freeze"]}
          rows={[
            ["JitoSOL", "Its stake pool, when SOL comes in", "No one"],
            ["mSOL", "Marinade's program", "No one"],
            ["jlUSDC", "Jupiter Lend's program", "No one"],
            ["USDC", "Circle, with a key", "Circle, with a key"],
          ]}
        />
        <p>
          Read on 9 Dec 2026. A key that can mint or freeze is normal for a stablecoin: Circle mints USDC as dollars come in, and
          can freeze an account. A staking token with a key behind it would show in amber.
        </p>
        <p>
          GeckoTerminal&apos;s own trust score is left out. It rates trading activity on new tokens. On 9 Dec it read mSOL at 35
          and JitoSOL at 90, which says little about a staking token. The{" "}
          <Link href="/docs/safety-score" className={LINK}>
            Safety Score
          </Link>{" "}
          measures what matters for a route.
        </p>
      </Section>

      <Section slug="market-check" id="markets">
        <p>
          For a staking token, Hermes lists where it trades from CoinGecko&apos;s markets: each market&apos;s volume over 24 hours
          and the selling that moves its price 2% down. Onchain, only Solana pools against SOL or a dollar stablecoin count. A pool
          against another small token is not a real way out.
        </p>
        <List>
          <li>JitoSOL, 9 Dec 2026: about $1.22M of selling moved its price 2% across 11 markets, 6 of them exchanges. $12.8M traded that day.</li>
        </List>
        <p>
          An exchange needs a deposit there first. Hermes exits through Jupiter, onchain, and each route&apos;s Market section shows
          what a Jupiter sale costs at each size.
        </p>
      </Section>

      <Section slug="market-check" id="pools">
        <p>
          Every 30 minutes Hermes reads each staking token&apos;s DEX pools from GeckoTerminal and adds up their liquidity against
          SOL and dollars, counted in SOL so that SOL&apos;s own price moves don&apos;t count. On 9 Dec JitoSOL&apos;s pools held
          111,273 SOL.
        </p>
        <p>
          When that falls 35% or more from its high in the last day, anyone following or holding the route gets an alert: its
          trading pools are emptying, so selling costs more. It goes by push, email, Telegram and the Android app, the way{" "}
          <Link href="/docs/alerts" className={LINK}>
            alerts
          </Link>{" "}
          do.
        </p>
        <List>
          <li>The record is kept in memory for a day. After a restart, Hermes waits for 6 hours of readings before it judges.</li>
          <li>Pools that held under 1,000 SOL at their high are too thin to judge.</li>
        </List>
      </Section>

      <Section slug="market-check" id="holders">
        <p>
          Each staking token&apos;s route page shows who holds it: how many wallets, how that changed in 30 days, and the largest
          10 with CoinGecko&apos;s names for them and their share of the supply.
        </p>
        <p>
          Hermes reads each of the 10 on chain to tell two kinds apart. An account no key controls (a pool, a vault, a lending
          reserve, a bridge) can only be moved by its program, so it is not a person. A wallet has a key: a person, a fund or an
          exchange. A token held mostly in pools and lending reserves is spread across the people using them; one held by a few
          wallets can move fast when they sell.
        </p>
      </Section>

      <Section slug="market-check" id="live-price">
        <p>
          A staking token&apos;s route page and its picked route show its market price against the SOL behind it in its pool.
          While that price is on your screen, it is live: Hermes&apos;s API holds CoinGecko&apos;s price stream for the tokens
          people are watching, and the page asks it every 5 seconds. A Live mark and the price&apos;s time show beside it.
        </p>
        <List>
          <li>CoinGecko streams a traded coin&apos;s price about every 10 seconds, in dollars. The token in SOL is its price over SOL&apos;s.</li>
          <li>Nothing is asked while the price is off screen or the tab is hidden, and the stream lets a token go 90 seconds after the last ask.</li>
          <li>
            Until the stream has the token, or while it pauses (a daily cap Hermes keeps on its CoinGecko credits, or a dropped
            connection), the minute price shows instead, without the Live mark.
          </li>
        </List>
      </Section>

      <Section slug="market-check" id="sources">
        <Table
          head={["What", "From", "Read every"]}
          rows={[
            ["A staking token's price while you watch it", "CoinGecko's price stream", "About 10 seconds"],
            ["Prices for the price check", "CoinGecko", "Minute"],
            ["Markets and their depth", "CoinGecko", "2 hours"],
            ["Mint and freeze flags", "GeckoTerminal", "6 hours"],
            ["The largest holders and 30 days of holder counts", "GeckoTerminal", "6 hours"],
            ["Whether a holder has a key", "Hermes, on chain", "6 hours"],
            ["Pools and their liquidity", "GeckoTerminal", "30 minutes"],
            ["Mint and freeze authorities", "Hermes, on chain", "Hour"],
          ]}
        />
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <DataPoweredBy url={COINGECKO} size="small" />
          <span>
            On-chain data provided by <Out href={GECKOTERMINAL}>GeckoTerminal</Out>
          </span>
        </p>
        <p>
          CoinGecko&apos;s terms keep this data on Hermes&apos;s own pages and apps, so it is never part of the public API, the MCP
          server or webhooks.
        </p>
      </Section>
    </>
  )
}
