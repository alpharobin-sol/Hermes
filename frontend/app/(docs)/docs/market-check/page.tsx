import Link from "next/link"

import { DataPoweredBy } from "@/components/app/coingecko-credit"
import { Callout, DocTitle, LINK, List, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("market-check")


export default function MarketCheck() {
  return (
    <>
      <DocTitle slug="market-check">
        <p>
          Three questions before you deposit: is the price fair, who controls the token, and can you get out? Hermes answers each
          with market data from Pyth, Jupiter and GeckoTerminal beside its own reads of the chain.
        </p>
      </DocTitle>

      <Section slug="market-check" id="price-check">
        <p>
          Before you sign, Hermes values every swap it builds at Jupiter&apos;s prices: what leaves your wallet against what lands.
          The deposit, Pay with, withdraw and Reroute dialogs show it as Price check.
        </p>
        <List>
          <li>
            Within 0.5% either way, it reads &ldquo;Within 0.08% of the market price&rdquo;.
          </li>
          <li>From 0.5% under, it turns amber. From 1% under, red.</li>
          <li>Over means what lands is worth more than the market price says.</li>
        </List>
        <Callout>
          <p>
            The market price blends many pools and updates about every minute, so a gap under 0.5% says little. The check
            leaves out network fees and the Jito tip.
          </p>
        </Callout>
        <p>The check is left out when there is nothing to price:</p>
        <List>
          <li>A lending deposit, which is a position in the protocol, not a token in your wallet.</li>
          <li>A jl token, which has no market price of its own.</li>
          <li>A token whose market price is over 6 hours old.</li>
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
          For a staking token, Hermes lists the pools on Solana that trade it, read from the chain: what each pool holds and the price it trades at,
          with its volume over 24 hours from GeckoTerminal, since the chain keeps no record of volume. Only Solana pools against SOL or a dollar stablecoin count. A pool
          against another small token is not a real way out.
        </p>
        <p>
          Hermes exits through Jupiter, onchain, and each route&apos;s Market section shows
          what a Jupiter sale costs at each size.
        </p>
      </Section>

      <Section slug="market-check" id="pools">
        <p>
          Every 30 minutes Hermes reads what each staking token&apos;s DEX pools hold from the chain and adds up their liquidity against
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
          Each staking token&apos;s route page shows who holds it: how many wallets and the largest 10 accounts with their share
          of the supply.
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
          A staking token&apos;s route page and its picked route show its market price against the SOL behind it in its pool,
          from Jupiter&apos;s price every minute.
        </p>
      </Section>

      <Section slug="market-check" id="sources">
        <Table
          head={["What", "From", "Read every"]}
          rows={[
            ["Prices", "Pyth, read on chain (Jupiter for tokens Pyth doesn't price)", "Minute"],
            ["Their move over 24 hours", "Jupiter", "Minute"],
            ["Pools, their liquidity and price", "Hermes, on chain", "30 minutes"],
            ["Pool volume over 24 hours", "GeckoTerminal", "30 minutes"],
            ["Price history", "GeckoTerminal", "Hour"],
            ["Holder count and mint and freeze flags", "GeckoTerminal", "6 hours"],
            ["The largest holders, and whether each has a key", "Hermes, on chain", "6 hours"],
            ["Mint and freeze authorities", "Hermes, on chain", "Hour"],
          ]}
        />
        <p>
          <DataPoweredBy size="small" />
        </p>
      </Section>
    </>
  )
}
