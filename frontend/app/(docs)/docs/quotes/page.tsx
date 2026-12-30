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
          Best quote marks the route that leaves you the most over the length you picked, out of every route for the
          token. It always shows, even under Top rated when it isn&apos;t top rated: check its Safety Score before you pick
          it. Switch 1M, 6M or 1Y over the routes to see another length.
        </p>
        <Callout tone="warning">
          <p>APY is today&apos;s rate. It changes, and it is not a promise of returns.</p>
        </Callout>
      </Section>

      <Section slug="quotes" id="swaps">
        <p>
          A staking token deposit, a withdrawal back to SOL and a Reroute between staking tokens are swaps. Hermes asks
          two routers, Jupiter and DFlow, for each swap your wallet would sign and builds whichever pays out more. Both
          reach Solana&apos;s pools (Orca, Raydium, Meteora and the rest). Hermes puts the transaction together itself,
          so it can check it before your wallet sees it, whichever router won. The review names it: &ldquo;Jupiter via
          Meteora&rdquo; or &ldquo;DFlow via Manifest&rdquo;. When the other router would have paid less, the review says how
          much: Next best route, &ldquo;DFlow, 0.02% less&rdquo;. When both pay the same, it says nothing.
        </p>
        <Table
          head={["What Hermes does", "Why"]}
          rows={[
            ["Makes your wallet the fee payer and the only signer", "No one else can approve anything in it."],
            ["Simulates it before you sign", "A swap that would fail never reaches your wallet."],
            [
              "Keeps slippage tight, never above 0.5%",
              "The tighter the limit, the less a trade ahead of yours can take.",
            ],
            ["Caps the priority fee at 0.0002 SOL", "About ten times what its swaps pay, so the SOL kept back for fees stays small and always enough."],
          ]}
        />
        <p>
          Swap depth, on each staking token&apos;s route page and under the picked route (Details on a phone), shows what a swap costs
          at six sizes from 0.1 to 10,000, buying the token with SOL and selling it back, against the token&apos;s value in
          its pool, quoted on Jupiter through the day.
        </p>
      </Section>

      <Section slug="quotes" id="mev">
        <p>
          A swap can be sandwiched: someone who sees it before it lands buys just ahead of it and sells right after, so
          your swap fills at the worst price its slippage allows. The slippage limit caps that loss. Hermes also keeps your
          swap away from the people who would do it.
        </p>
        <Table
          head={["What Hermes does", "Why"]}
          rows={[
            [
              "Adds Jito's DontFront marker to every swap",
              "Jito's block engine, through which most Solana blocks are built, refuses any bundle that puts a trade in front of a swap carrying it.",
            ],
            [
              "Adds a small tip for Jito's validators",
              "So the swap can go through Jito as a bundle of one: it lands only through Jito's auction, and a swap that would fail doesn't land at all.",
            ],
            [
              "Has your wallet sign the swap without sending it",
              "Hermes runs the network's test run, then sends the signed swap from your browser to Jito. It never passes through Hermes's servers.",
            ],
          ]}
        />
        <p>
          The tip is set from what Jito&apos;s recent bundles paid to land, at most 0.0001 SOL. It goes to Jito&apos;s validators, not to Hermes, and the review shows it as MEV protection before you
          sign. On 7 December 2026 it ran from about 0.000003 to 0.0001 SOL.
        </p>
        <List>
          <li>
            If Jito hasn&apos;t landed your swap quickly, Hermes sends it the usual way too, so a slow auction never costs
            you the swap. The marker stays in it.
          </li>
          <li>If Jito can&apos;t be reached, the swap goes the usual way at once.</li>
          <li>
            On Android, wallet apps that connect through Mobile Wallet Adapter send the swap themselves, since a signature
            handed back to the page can get lost. The swap still carries the marker and the tip, and the review shows only
            the tip.
          </li>
        </List>
        <Callout>
          This lowers the risk. It doesn&apos;t remove it. The marker works only in Jito&apos;s block engine, and Jito
          doesn&apos;t promise it. A validator that runs its own private mempool sees whatever reaches it while it leads, so the
          slippage limit stays your backstop. Direct deposits and lending deposits aren&apos;t swaps, so they have no price to
          move and carry no tip.
        </Callout>
      </Section>
    </>
  )
}
