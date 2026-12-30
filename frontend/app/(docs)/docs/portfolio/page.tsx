import Link from "next/link"

import { Callout, DocTitle, LINK, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("portfolio")

export default function PortfolioDocs() {
  return (
    <>
      <DocTitle slug="portfolio">
        <p>See what your wallet holds in each Hermes route, what it is worth and what it has earned.</p>
      </DocTitle>

      <Section slug="portfolio" id="what">
        <p>
          <Link href="/app/portfolio" className={LINK}>
            Portfolio
          </Link>{" "}
          shows your wallet, the SOL and USDC in it, and what you hold in each Hermes route: what it is worth and
          what it has earned. Open it from the menu, or tap your wallet&apos;s name.
        </p>
        <p>
          Each position has Withdraw and Reroute under it. A route Hermes no longer offers still shows, with Withdraw.
          Portfolio shows the Project 0 accounts Hermes opens. Deposits
          made in Project 0&apos;s own app show there.
        </p>
        <p>
          Values are in US dollars at Jupiter&apos;s prices. Under the total, the move over 24 hours counts prices
          only: what you hold now at today&apos;s prices against the prices a day ago. A deposit or withdrawal in that time
          doesn&apos;t count as a move.
        </p>
        <p>
          Saved by routing adds up what Hermes&apos;s choice of route gained you on each deposit, withdrawal and Reroute
          that landed: what the route it took was expected to pay over the next best route it checked (the
          protocol&apos;s own deposit, Jupiter or DFlow), in dollars when it was built. It compares only routes Hermes
          checked, not other apps. Hermes charges no fee, so nothing is taken off it.
        </p>
      </Section>

      <Section slug="portfolio" id="earned">
        <p>Earned is what a position is worth now minus what you paid in, network fees aside.</p>
        <Table
          head={["Route", "Where earned comes from"]}
          rows={[
            ["Kamino Lend", "Kamino's own record of your interest"],
            ["Staking tokens, Jupiter Lend, Project 0", "Your wallet's history"],
          ]}
        />
        <Callout>
          <p>
            When tokens came from another wallet or another token, Hermes says it can&apos;t tell what they cost instead of
            guessing.
          </p>
        </Callout>
      </Section>

      <Section slug="portfolio" id="yield-or-price">
        <p>
          A SOL position&apos;s dollar value moves for two reasons: the route&apos;s yield adds SOL, and SOL&apos;s own price
          moves what all of it is worth. When the dollar value drops, Since you deposited says which did what.
        </p>
        <Table
          head={["Part", "How Hermes counts it"]}
          rows={[
            ["From the yield", "What the position earned, in SOL, at SOL's price now"],
            ["From SOL's price", "What went in, at SOL's price now, minus what it was worth the hour each deposit landed"],
          ]}
        />
        <p>
          The two add up to the value now less what went in, in dollars. Example: 10 SOL deposited at $132 is $1,320. A
          year later it holds 10.5 SOL and SOL is $62, so it is worth $651. The yield added 0.5 SOL, $31 at today&apos;s
          price. SOL&apos;s price took the 10 SOL from $1,320 to $620, −$700.
        </p>
        <p>
          SOL&apos;s price at each deposit comes from SOL&apos;s deepest DEX pools on GeckoTerminal: the hourly price for the last 90 days, the daily price
          before that, for up to a year. USDC positions aren&apos;t split, since USDC holds close to $1. Kamino Lend SOL is
          left out: Kamino&apos;s record of a position has no deposit dates.
        </p>
      </Section>
      <Section slug="portfolio" id="history">
        <p>
          History, under your positions, lists every successful transaction of the wallet you connect, newest first,
          read from the chain: what left your wallet and what arrived, and when. The ones you made through Hermes
          (deposits, withdrawals, Reroutes, Pay with swaps, gifts and claims) carry their route and Hermes&apos;s tag;
          the rest are named by what moved: Swap, Received or Sent. Tap a line to open it on Solscan.
        </p>
        <p>
          Spam is left out: tokens airdropped to get your attention, and specks of SOL sent the same way. A token that
          Jupiter doesn&apos;t verify shows as its address, never the name it claims, since fake tokens copy real names.
        </p>
        <p>
          There&apos;s nothing to sign. Like a block explorer, History shows only what the chain already shows, and
          Hermes lets one visitor look up only a few wallets an hour, so nobody can use it to go through many
          wallets.
        </p>
      </Section>
    </>
  )
}
