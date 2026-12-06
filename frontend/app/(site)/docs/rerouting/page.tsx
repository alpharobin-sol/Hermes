import Link from "next/link"

import { Callout, DocTitle, LINK, List, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("rerouting")

export default function Rerouting() {
  return (
    <>
      <DocTitle slug="rerouting">
        <p>Move a position into another route for the same token. Hermes proposes, your wallet signs.</p>
      </DocTitle>

      <Section slug="rerouting" id="how">
        <p>
          Open{" "}
          <Link href="/app/portfolio" className={LINK}>
            Portfolio
          </Link>{" "}
          and tap Reroute under a position to move it into another route for the same token. When a top rated route pays
          at least half a point more today, Hermes proposes it right under the position. Pick the route, keep Max or type
          an amount, check the numbers and sign.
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
            If the second step fails, the funds wait in your wallet, and you can try it again or deposit them from the app.
          </p>
        </Callout>
      </Section>

      <Section slug="rerouting" id="numbers">
        <p>Before you sign, Hermes shows:</p>
        <List>
          <li>what the reroute costs</li>
          <li>what the new route earns in a year at today&apos;s rates, next to the old one</li>
          <li>how many days the higher APY takes to make the cost back</li>
        </List>
        <p>Rerouting stays in one token, follows the same beta caps as deposits, and is in beta.</p>
        <Callout tone="warning">
          <p>Rates move, so these numbers are today&apos;s picture, not a promise.</p>
        </Callout>
      </Section>
    </>
  )
}
