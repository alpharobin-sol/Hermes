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
            [
              "Sets slippage from Jupiter's live estimate, or from what its own swaps really filled at (below), never above 0.5%",
              "The tighter the limit, the less a trade ahead of yours can take.",
            ],
            ["Caps the priority fee at 0.0002 SOL", "About ten times what its swaps pay, so the SOL kept back for fees stays small and always enough."],
          ]}
        />
        <p>
          Swap depth, on each staking token&apos;s route page and under the picked route (Details on a phone), shows what a swap costs
          at six sizes from 0.1 to 10,000, buying the token with SOL and selling it back, against the token&apos;s value in
          its pool. Hermes quotes it on Jupiter every 30 minutes.
        </p>
        <p>
          Jupiter also offers swaps through its own sender and other venues. On 7 December 2026, for all ten staking tokens
          at 1 and 10 SOL each way, they gave no more than Jupiter&apos;s router, and some of them need a second signer. Hermes
          checks again before it adds one.
        </p>
      </Section>

      <Section slug="quotes" id="learning">
        <p>
          Hermes measures every swap it builds. When the transaction lands, Hermes reads what reached your wallet and
          compares it with the quote. It counts the gap in basis points by day, pair (SOL to JitoSOL), size and the venues
          the swap went through, and how it was sent: through Jito, Jito then the network after 20 seconds, the network, or
          your wallet. It keeps only those counts, never your wallet or the transaction.
        </p>
        <p>
          A swap the network refuses before it goes out, because its price moved past the slippage limit, counts too. Sizes
          are under $10, $10 to $100, $100 to $1,000, $1,000 to $10,000 and over $10,000.
        </p>
        <Table
          head={["What Hermes has seen", "The slippage it sets"]}
          rows={[
            ["Fewer than 20 landed swaps for that pair and size", "Jupiter's live estimate, never above 0.5%"],
            [
              "20 or more, and under 2% refused for slippage",
              "The most that 95 in 100 of them fell short, plus 0.05%, between 0.1% and 0.5%",
            ],
            [
              "Too few at that size",
              "The same pair's larger sizes, when they have enough. A larger swap falls short at least as much",
            ],
            ["2% or more refused", "Jupiter's estimate again, until refusals fall"],
          ]}
        />
        <p>
          It counts the last 30 days, so a pair that changes is learned again. A limit set too loose leaves room for a
          trade ahead of yours, and one set too tight gets swaps refused. Hermes watches both and shows its reasons as
          plain counts, never a model it can&apos;t explain.
        </p>
        <p>
          The same counts rank routes on what lands. Once a pair and size has 20 landed swaps, a swap counts at its
          quote less what those swaps fell short on average. That decides two things: whether your deposit goes straight
          into the protocol or through a Jupiter swap, and which route is Best quote. Say a Jupiter swap into JitoSOL quotes
          0.02% more than Jito&apos;s stake pool, but Hermes&apos;s last 20 or more such swaps landed 0.04% short. Hermes
          builds the stake pool deposit. When the venues the swap goes through have 20 landed swaps of their own, their
          average is used.
        </p>
        <p>
          How swaps land sets their fees. Your browser tells Hermes how each swap went out and how many seconds it took
          to land, and Hermes counts whether each one landed. Both fees stay under their caps: 0.0001 SOL for the tip and
          0.0002 SOL for the priority fee.
        </p>
        <Table
          head={["The fee", "Normally", "Raised when, over the last 7 days"]}
          rows={[
            [
              "Jito tip",
              "The 75th percentile of tips that landed lately",
              "More than 1 in 10 of at least 20 swaps sent through Jito at that tip needed the network after 20 seconds, or never landed. Then the 95th percentile",
            ],
            [
              "Priority fee",
              "Jupiter's high level",
              "More than 1 in 20 of at least 20 swaps sent through the network or your wallet never landed, or 9 in 10 took over 30 seconds. Then Jupiter's very high level",
            ],
          ]}
        />
        <p>
          Hermes judges a fee only on swaps sent at the lower level. Once they age out of the 7 days, it tries the lower
          level again. That way it pays more only while the lower level keeps failing.
        </p>
      </Section>

      <Section slug="quotes" id="sends">
        <p>
          Hermes also learns from sends that fail. Your browser tells Hermes how each send went: whether your wallet
          signed it, whether the network&apos;s test run refused it, whether Jito took it, whether your wallet&apos;s own
          send worked, and how it ended. With it go the reason the wallet, the network or Jito gave, the way it was sent,
          your wallet app&apos;s name (Phantom, Solflare) and the kind of screen: a phone, a phone in desktop mode, a tablet
          or a computer. Hermes takes addresses and amounts out of the reason and keeps a count per day. Never your
          wallet&apos;s address or the transaction.
        </p>
        <p>From those counts Hermes changes how every browser sends, for everyone, within a minute.</p>
        <Table
          head={["What Hermes sees", "What it changes"]}
          rows={[
            [
              "More than half of the last 10 sends to Jito were refused or got no answer, the latest too, with at least 10 in 6 hours",
              "Swaps go straight to the network, still after its test run. 1 swap in 5 still tries Jito, and the first one Jito takes turns it back on. The review stops saying MEV protection while it lasts",
            ],
            [
              "A wallet app's own send failed more than 1 in 10 times on one kind of screen, at least twice in 5 or more sends over 7 days",
              "That wallet signs only there, and Hermes sends the signed transaction itself, again every few seconds until it lands. The Android wallet connection keeps its own send",
            ],
            [
              "The network's test run can't find the transaction's blockhash",
              "Your browser's network node may be a moment behind. The test run is tried twice more, 1.5 seconds apart, before it counts as refused. Nothing is sent by a refused one",
            ],
          ]}
        />
        <p>
          Only a report tied to a transaction Hermes built counts toward these changes, once per transaction and step,
          so made-up reports can&apos;t steer them. Before this, a swap waited up to 45 seconds while Jito&apos;s nine
          regions failed to answer, and a wallet&apos;s failing send was worked around only after it failed for you.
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
          The tip is what Jito&apos;s recent bundles paid to land (the 75th percentile), at least 0.000001 SOL and at most
          0.0001 SOL. It goes to Jito&apos;s validators, not to Hermes, and the review shows it as MEV protection before you
          sign. On 7 December 2026 it ran from about 0.000003 to 0.0001 SOL.
        </p>
        <List>
          <li>
            If Jito hasn&apos;t landed your swap within 20 seconds, Hermes sends it the usual way too, so a slow auction
            never costs you the swap. The marker stays in it.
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
