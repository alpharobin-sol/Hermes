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
          Each position has Withdraw and Reroute under it. Portfolio shows the Project 0 accounts Hermes opens. Deposits
          made in Project 0&apos;s own app show there.
        </p>
        <p>
          Values are in US dollars at CoinGecko&apos;s prices for SOL, USDC and USDT, or Jupiter&apos;s for a token
          CoinGecko doesn&apos;t answer for; Portfolio names which. Under the total, the move over 24 hours counts prices
          only: what you hold now at today&apos;s prices against the prices a day ago. A deposit or withdrawal in that time
          doesn&apos;t count as a move.
        </p>
      </Section>

      <Section slug="portfolio" id="earned">
        <p>Earned is what a position is worth now minus what you paid in, network fees aside.</p>
        <Table
          head={["Route", "Where earned comes from"]}
          rows={[
            ["Kamino Lend", "Kamino's own record of your interest"],
            ["Kamino vaults", "Kamino's record of your vault deposits and withdrawals"],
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
    </>
  )
}
