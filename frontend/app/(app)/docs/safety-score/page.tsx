import { Callout, DocTitle, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("safety-score")

export default function SafetyScore() {
  return (
    <>
      <DocTitle slug="safety-score">
        <p>Every route gets a score from 0 to 100, built from live data.</p>
      </DocTitle>

      <Section slug="safety-score" id="parts">
        <p>Four parts, 25 points each.</p>
        <Table
          head={["Part", "Points", "What it measures"]}
          rows={[
            ["Size", "25", "How much is deposited."],
            ["Track record", "25", "How long the protocol has held deposits."],
            ["Outflows", "25", "How much left in the last 30 days."],
            [
              "Exit",
              "25",
              "How easily you can get out. For lending, how much of the reserve is borrowed. For staking tokens, what selling 10,000 tokens returns against their value in the pool.",
            ],
          ]}
        />
      </Section>

      <Section slug="safety-score" id="deductions">
        <Table
          head={["Deduction", "What it takes off"]}
          rows={[
            ["Validator spread", "Up to 10 points when one validator holds most of the stake."],
            [
              "Incidents",
              "Up to 25 points for a hack of the protocol or its team in the last three years, less when the funds were returned.",
            ],
          ]}
        />
      </Section>

      <Section slug="safety-score" id="top-rated">
        <p>
          Top rated routes score 80 or more. Open Why next to any Safety Score to see each part, what it measured and where
          the number came from.
        </p>
        <p>
          A route whose deposit history has no source yet shows Not scored until Hermes has two weeks of its own: Project 0
          for now.
        </p>
      </Section>

      <Section slug="safety-score" id="limits">
        <Callout tone="warning">
          <p>The score does not cover smart contract bugs or a sudden depeg.</p>
        </Callout>
      </Section>
    </>
  )
}
