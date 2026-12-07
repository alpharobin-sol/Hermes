import Link from "next/link"

import { Callout, DocTitle, LINK, List, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("rerouting")

export default function Rerouting() {
  return (
    <>
      <DocTitle slug="rerouting">
        <p>Move a position into another route, for the same token or another. Hermes proposes, your wallet signs.</p>
      </DocTitle>

      <Section slug="rerouting" id="how">
        <p>
          Open{" "}
          <Link href="/app/portfolio" className={LINK}>
            Portfolio
          </Link>{" "}
          and tap Reroute under a position. When a top rated route for the same token pays at least half a point more
          today, Hermes proposes it right under the position. Pick the route (SOL or USDC over the list shows that
          token&apos;s routes), keep Max or type an amount, check the numbers and sign.
        </p>
      </Section>

      <Section slug="rerouting" id="steps">
        <Table
          head={["Move", "How it works"]}
          rows={[
            [
              "Staking token to staking token",
              "One swap on Jupiter and one signature. Both tokens are counted at their value in their pools, so the cost of the reroute is plain.",
            ],
            [
              "Anything with lending",
              "Two steps: the withdrawal, then the deposit of what it paid into your wallet. You sign each one.",
            ],
          ]}
        />
        <Callout>
          <p>
            If a later step fails, the funds wait in your wallet, and you can try it again or deposit them from the app.
          </p>
        </Callout>
      </Section>

      <Section slug="rerouting" id="other-token">
        <p>
          A reroute can change the token too: Kamino Lend USDC straight to JitoSOL, or JitoSOL to Jupiter Lend USDC. A token
          in your wallet (a staking token, a jl token) swaps as it is. A position in a protocol needs that protocol&apos;s
          own withdrawal out, and its own deposit in. So a move takes one to three signatures:
        </p>
        <Table
          head={["Move", "Steps"]}
          rows={[
            ["A token into a token (JitoSOL to Jupiter Lend USDC)", "One swap"],
            ["A position into a token (Kamino Lend SOL to Jupiter Lend USDC)", "Withdraw, then swap"],
            ["A token into a position (JitoSOL to Kamino Lend USDC)", "Swap, then deposit"],
            ["A position into a position (Kamino Lend SOL to Kamino Lend USDC)", "Withdraw, swap, deposit"],
          ]}
        />
        <p>
          Each step after the first is built from what the step before paid into your wallet, read from its confirmed
          transaction, within 30 minutes. Hermes refuses a reroute that would lose more than 1% at market prices. On 7 Dec,
          5 jlUSDC quoted 0.0611 JitoSOL in one swap, and 0.107 JitoSOL quoted 8.19 jlUSDC.
        </p>
        <Callout tone="warning">
          <p>
            After a reroute into another token, what you hold moves with that token&apos;s price. The year&apos;s figure
            counts today&apos;s price, and Hermes shows no days to make the cost back: the price moves the value more than
            the APY gap.
          </p>
        </Callout>
      </Section>

      <Section slug="rerouting" id="numbers">
        <p>Before you sign, Hermes shows:</p>
        <List>
          <li>what the reroute costs</li>
          <li>what the new route earns in a year at today&apos;s rates, next to the old one</li>
          <li>for the same token, how many days the higher APY takes to make the cost back</li>
        </List>
        <p>Rerouting follows the same beta caps as deposits, and is in beta.</p>
        <Callout tone="warning">
          <p>Rates move, so these numbers are today&apos;s picture, not a promise.</p>
        </Callout>
      </Section>
    </>
  )
}
