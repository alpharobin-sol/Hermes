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
        <p>
          You can also pay with another token you hold, SOL into a USDC route or USDC into a SOL route. See{" "}
          <Link href="/docs/pay-with" className={LINK}>
            Paying with another token
          </Link>
          .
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
        <p>
          On phones and tablets, tap Details beside Into on the deposit card. The same view opens inside the card: the
          four numbers, the chart, why the route scores what it does, the route on the market and its terms today. Tap
          it again to close it. Once you type an amount, the same Details sits under the list of routes.
        </p>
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
        <p>
          Each page also shows the route on the market, from CoinGecko. For a staking token: what it sells for against the
          SOL behind it in its pool, its worst close in a year under its own earlier high, what holding it earned in SOL
          and how many wallets hold it. For a USDC route: USDC against $1, since the route pays you back in USDC, and
          Hermes warns before a deposit when it trades 0.5% or more under. The Hermes app for Android shows the same.
        </p>
      </Section>
    </>
  )
}
