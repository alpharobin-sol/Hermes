import { Callout, DocTitle, List, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("quotes")

export default function Quotes() {
  return (
    <>
      <DocTitle slug="quotes">
        <p>Type an amount and every route quotes it at once, so you see what each would leave you.</p>
      </DocTitle>

      <Section slug="quotes" id="how">
        <p>
          Quotes refresh every 15 seconds. Each row shows what the deposit leaves you over 1 month, 6 months or 1 year at
          today&apos;s APY, after the entry cost and the exit cost. Pick the length with 1M, 6M and 1Y over the routes.
        </p>
      </Section>

      <Section slug="quotes" id="costs">
        <List>
          <li>
            The entry cost is the price impact, or the gap between what you pay and what the tokens are worth in their
            pool.
          </li>
          <li>
            The exit cost is what selling a staking token back to SOL loses against its pool value at today&apos;s price:
            the sale of 10 tokens from the token&apos;s swap depth (below). Lending leaves at face value, so it has none.
          </li>
        </List>
        <Callout>
          <p>
            The shorter the time, the more the costs weigh. A staking token with a high exit cost can leave you with less
            after a month than you put in, and still come out ahead after a year.
          </p>
        </Callout>
      </Section>

      <Section slug="quotes" id="best-quote">
        <p>
          Best quote marks the route that leaves you the most over the length you picked. Switch 1M, 6M or 1Y over the
          routes to see another length.
        </p>
        <Callout tone="warning">
          <p>APY is today&apos;s rate. It changes, and it is not a promise of returns.</p>
        </Callout>
      </Section>

      <Section slug="quotes" id="swaps">
        <p>
          A staking token deposit, a withdrawal back to SOL and a Reroute between staking tokens are swaps. Hermes takes
          them from Jupiter&apos;s router and puts the transaction together itself, so it can check it before your wallet
          sees it.
        </p>
        <Table
          head={["What Hermes does", "Why"]}
          rows={[
            ["Makes your wallet the fee payer and the only signer", "No one else can approve anything in it."],
            ["Simulates it before you sign", "A swap that would fail never reaches your wallet."],
            ["Sets slippage from Jupiter's live estimate, never above 0.5%", "The tighter the limit, the less a trade ahead of yours can take."],
            ["Caps the priority fee at 0.001 SOL", "So the SOL Hermes keeps back for fees is always enough."],
          ]}
        />
        <p>
          Swap depth, on each staking token&apos;s route page and under the picked route on a laptop, shows what a swap costs
          at six sizes from 0.1 to 10,000, buying the token with SOL and selling it back, against the token&apos;s value in
          its pool. Hermes quotes it on Jupiter every 30 minutes.
        </p>
        <p>
          Jupiter also offers swaps through its own sender and other venues. On 7 December 2026, for all ten staking tokens
          at 1 and 10 SOL each way, they gave no more than Jupiter&apos;s router, and some of them need a second signer. Hermes
          checks again before it adds one.
        </p>
      </Section>
    </>
  )
}
