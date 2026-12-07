import Link from "next/link"

import { Callout, DocTitle, H3, LINK, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("routes")

export default function Routes() {
  return (
    <>
      <DocTitle slug="routes">
        <p>Every route Hermes lists is one it can deposit into. There are three kinds.</p>
      </DocTitle>

      <Section slug="routes" id="types">
        <H3>Liquid staking</H3>
        <p>
          You swap SOL for a staking token, such as JitoSOL or mSOL. It stays in your wallet, and each token is worth a
          little more SOL every few days. The yield comes from Solana&apos;s staking rewards. To get out, you swap back to
          SOL at the market price.
        </p>
        <H3>Lending</H3>
        <p>
          You lend SOL or USDC to borrowers through Kamino Lend, Jupiter Lend or Project 0 (formerly marginfi). The
          yield is the interest borrowers pay, so it moves as they borrow more or less. You withdraw at the protocol
          whenever the reserve has room.
        </p>
        <p>
          USDT routes are off Hermes for now. If you hold one, it still shows in{" "}
          <Link href="/app/portfolio" className={LINK}>
            Portfolio
          </Link>
          , where you can withdraw it.
        </p>
        <Callout tone="warning">
          <p>A rate far above the others usually means nearly everything is borrowed, so getting out may wait.</p>
        </Callout>
        <H3>Lending vault</H3>
        <p>
          A Kamino vault lends your USDC across several Kamino reserves. Its curator picks the reserves and how much goes
          to each: Steakhouse Financial for the Steakhouse USDC vault. You hold vault shares, staked in Kamino for your
          wallet, and they grow as interest comes in. The vault takes a share of the interest as its fee, and its APY on
          Hermes is after that fee.
        </p>
      </Section>

      <Section slug="routes" id="deposits">
        <p>
          Hermes builds each deposit through the protocol itself or through a Jupiter swap, whichever gives you more. The
          deposit dialog shows every path it checked.
        </p>
      </Section>

      <Section slug="routes" id="pay-with">
        <p>
          You can pay for a deposit with another token you hold: SOL into a USDC route, or USDC into a SOL route. Pick it
          under Pay with, below the amount. The amount stays in the route&apos;s token, so the live quotes, the cap and
          what a route earns read the same. Hermes works out what to pay and shows it before you review.
        </p>
        <Table
          head={["Route", "How it is paid", "Signatures"]}
          rows={[
            ["Staking tokens, Jupiter Lend", "One Jupiter swap straight into the token the route gives you", "One"],
            [
              "Kamino Lend, Kamino vaults, Project 0",
              "A Jupiter swap into the route's token, then the deposit of what landed",
              "Two",
            ],
          ]}
        />
        <p>
          The review shows what you pay, what you receive, the swap&apos;s path, its minimum, price impact, slippage and
          cost. Every swap is built and simulated by Hermes, with you as the only signer, like any deposit.
        </p>
        <Callout>
          <p>
            In a two-step deposit, the swapped tokens land in your wallet first. If the second step fails, they wait there
            and the dialog offers to try again. If you close it, deposit them as usual.
          </p>
        </Callout>
        <p>
          Paying with SOL keeps back a little more SOL than a plain deposit, for the swap&apos;s accounts and fees. Paying
          with USDC still needs a little SOL in the wallet for them.
        </p>
      </Section>

      <Section slug="routes" id="apy">
        <p>
          Each APY matches what the protocol&apos;s own app shows, over the same window. The last line of a route&apos;s Why
          names its window.
        </p>
        <Table
          head={["Routes", "APY window"]}
          rows={[
            ["Jito, Binance, JPool, BlazeStake", "The last epoch"],
            ["Sanctum Infinity, Jupiter, Drift, Helius, Bybit", "The last 10 epochs, Sanctum's window"],
            ["Marinade", "14 days"],
            ["Lending", "Today's rate"],
          ]}
        />
        <p>Three apps show their rate another way:</p>
        <Table
          head={["App", "Shows", "Hermes shows"]}
          rows={[
            ["Binance", "An APR, which reads lower for the same rate", "Every rate as an APY"],
            ["BlazeStake", "An estimate", "What bSOL earned"],
            ["Kamino", "Extra rewards beside the supply APY", "The supply APY"],
          ]}
        />
      </Section>

      <Section slug="routes" id="picked">
        <p>
          On a laptop or desktop, the route you pick opens between the list and the deposit panel. It shows four numbers
          (today&apos;s APY and its rank, the Safety Score, what is deposited, and the exit cost or what can leave now), a
          chart and why the route scores what it does.
        </p>
        <p>
          The chart shows the route&apos;s APY or its deposits over 7, 30 or 90 days, from Hermes&apos;s own readings every
          10 minutes. Each point is the middle reading of an hour, 6 hours or a day, so one odd reading doesn&apos;t make a
          spike. A gap means Hermes has no reading for that stretch. A route Hermes started reading recently shows only
          the days it has.
        </p>
        <p>On phones, Why under the route shows the score, and the route&apos;s own page shows the rest.</p>
      </Section>

      <Section slug="routes" id="route-pages">
        <p>
          Every route has its own page.{" "}
          <Link href="/routes" className={LINK}>
            Routes
          </Link>{" "}
          lists them by token, and each page (for example{" "}
          <Link href="/routes/jitosol" className={LINK}>
            JitoSOL
          </Link>
          ) shows its live APY, its Safety Score part by part, what can go wrong, how to get out and the other routes for
          the same token. Launch app there opens Hermes on that route.
        </p>
      </Section>
    </>
  )
}
