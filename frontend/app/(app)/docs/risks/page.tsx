import Link from "next/link"

import { DocTitle, LINK, List, Section, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("risks")

export default function Risks() {
  return (
    <>
      <DocTitle slug="risks">
        <p>Every route carries risk. These are the ones to know before you deposit.</p>
      </DocTitle>

      <Section slug="risks" id="risks">
        <List>
          <li>A staking token can trade below its SOL value for a while. Selling then means taking less.</li>
          <li>A bug in a protocol&apos;s program could lose funds. The Safety Score does not measure this.</li>
          <li>A lending reserve can be fully borrowed. Withdrawals then wait until borrowers repay or new deposits arrive.</li>
          <li>A protocol or its team can be hacked. Past incidents lower the score.</li>
          <li>Rates move. Today&apos;s APY can fall.</li>
        </List>
      </Section>

      <Section slug="risks" id="stay-informed">
        <p>
          Turn on{" "}
          <Link href="/docs/alerts" className={LINK}>
            alerts
          </Link>{" "}
          for a route, or for your positions, to hear when its rate drops, its token trades below its value, deposits
          leave, its score falls or its reserve fills up.
        </p>
        <p>The deposit dialog repeats what can go wrong for each route before you sign.</p>
      </Section>
    </>
  )
}
