import Link from "next/link"

import { Callout, DocTitle, LINK, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("safety-score")

export default function SafetyScore() {
  return (
    <>
      <DocTitle slug="safety-score">
        <p>
          Every route gets a Safety Score from 0 to 100, worked out from live data. The higher the score, the less risk
          Hermes found. It never means no risk.
        </p>
      </DocTitle>

      <Section slug="safety-score" id="reading">
        <Table
          head={["Score", "What it means"]}
          rows={[
            ["80 or more", "Low risk. The route can be Top rated."],
            ["60 to 79", "Moderate risk."],
            ["Under 60", "High risk. Read what can go wrong before you deposit."],
            ["Not scored", "Hermes doesn't have enough history for the route yet."],
          ]}
        />
        <p>
          A lending reserve with 95% or more borrowed is at least moderate risk, whatever its score, since withdrawals may
          have to wait.
        </p>
      </Section>

      <Section slug="safety-score" id="looks-at">
        <p>The score asks the questions you would ask before you deposit:</p>
        <Table
          head={["Question", "What Hermes looks at"]}
          rows={[
            ["How big is it?", "How much is deposited in the route."],
            ["How long has it run?", "How long the protocol has held deposits."],
            ["Are people leaving?", "How much has left the route lately."],
            ["Can I get out?", "How much of a lending reserve is free to withdraw, or what selling a staking token returns against its value."],
            ["Is it backed?", "Whether what's behind a token or share covers what its holders are owed."],
            ["Has anything gone wrong?", "Hacks of the protocol or its team, and signs of trouble Hermes sees on chain right now."],
          ]}
        />
        <p>
          Open Why next to any score to see how the route did on each, and where each number came from.
        </p>
      </Section>

      <Section slug="safety-score" id="market">
        <p>
          Beside the score, each route shows its market today: room left to deposit, what borrowers may take, withdrawal
          caps and the protocol&apos;s cut, with every recent change to those terms. Lending routes also show the
          collateral behind their loans. It sits under the picked route on a computer, in Details on a phone, and on every
          route page.
        </p>
      </Section>

      <Section slug="safety-score" id="top-rated">
        <p>
          Top rated routes score 80 or more and are low risk. The app opens on them, and the route with the best APY or
          the best quote always shows beside them, marked when it isn&apos;t top rated.
        </p>
      </Section>

      <Section slug="safety-score" id="limits">
        <Callout tone="warning">
          <p>
            The score can&apos;t see a smart contract bug before it is used, or a sudden depeg or attack. Read{" "}
            <Link href="/docs/risks" className={LINK}>
              What can go wrong
            </Link>{" "}
            and turn on{" "}
            <Link href="/docs/alerts" className={LINK}>
              alerts
            </Link>{" "}
            for the routes you hold.
          </p>
        </Callout>
      </Section>
    </>
  )
}
