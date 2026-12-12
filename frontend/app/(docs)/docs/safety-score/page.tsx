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
            [
              "Backing",
              "25 points while Hermes's check of the chain finds less behind a token or share than its holders are owed, or its value fell in the last 30 days. A check between a new epoch and the pool's update waits instead of failing.",
            ],
            [
              "Watch",
              "25 points while Hermes's watch pauses new deposits into the route: its value jumped or fell more than it ever does, deposits ran, collateral behind its loans lost its price, or a staking token it holds or lends against moved anywhere on Solana. See What Hermes checks.",
            ],
            ["Validator spread", "Up to 10 points when one validator holds most of the stake."],
            [
              "Incidents",
              "Up to 25 points for a hack of the protocol or its team in the last three years, less when the funds were returned.",
            ],
          ]}
        />
      </Section>

      <Section slug="safety-score" id="market">
        <p>
          Beside the score, each route shows its market today, read from the chain or the protocol every 10 minutes. It
          sits under the picked route on a laptop or desktop, in Details on a phone, and on every route page.
        </p>
        <Table
          head={["Term", "What it tells you"]}
          rows={[
            ["Room to deposit", "What is left under the reserve's, vault's or pool's deposit limit. A lending deposit larger than the room gets no quote."],
            ["Borrowers' highest LTV", "The most borrowers may take against the collateral that gets the best terms, and where they are liquidated."],
            ["Borrow limit", "The most borrowers can take from the reserve."],
            ["Withdrawal cap", "The most that can leave the reserve in a period, and what is left in this one."],
            ["The cut", "The share of interest or staking rewards the protocol, vault or pool keeps. The APY is already after it."],
          ]}
        />
        <p>
          Hermes records every change to these terms, and to the rate curve, fees and price feed, with its date, the value
          before and the value after. The route lists the last 90 days, and anyone following it gets an alert.
        </p>
        <p>
          Lending routes also show what backs the loans: the collateral borrowers have posted where it can back the
          reserve&apos;s loans, how much of each, its price on the market and the price the protocol counts it at, read every
          minute. A market that counts collateral above what the market pays can lend more than it covers, which is how
          Hylo&apos;s two prices for hyloSOL cost it on 11 December. Hermes flags collateral 5% or more off its peg or
          valued 5% or more above the market. On 12 December it flagged hyUSD in Project 0&apos;s market: about $88,000
          posted, trading near $0.77 while Project 0 last counted it at $0.998.
        </p>
        <p>The backing check, the first deduction above, runs on the same reads:</p>
        <Table
          head={["Route", "What Hermes checks"]}
          rows={[
            ["Stake pools", "The SOL in its validators and reserve adds up to the pool's total, every validator is updated for the epoch, and no more tokens exist than the pool counts."],
            ["Marinade", "Its stake, the SOL cooling down and its reserve, less unstake tickets, back every mSOL at its price."],
            ["Sanctum Infinity", "The SOL value it records for each staking token it holds adds up to its total."],
            ["Kamino Lend", "The reserve's vault holds what it reports as free to withdraw."],
            ["Kamino vaults", "What the vault holds and has lent backs its shares at the share price."],
            ["Every route", "The value of the token or share never falls. A fall means a loss was spread over holders."],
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
          <p>
            The score does not cover smart contract bugs, or a depeg or attack that starts and ends between two readings a
            minute apart.
          </p>
        </Callout>
      </Section>
    </>
  )
}
