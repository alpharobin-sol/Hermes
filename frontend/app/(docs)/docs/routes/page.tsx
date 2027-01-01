import Link from "next/link"

import { Callout, DocTitle, H3, LINK, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("routes")

export default function Routes() {
  return (
    <>
      <DocTitle slug="routes">
        <p>Every route Hermes lists is one it can deposit into. There are two kinds.</p>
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
          You lend SOL, USDC or JupUSD to borrowers through Kamino Lend, Jupiter Lend or Project 0 (formerly marginfi).
          The yield is the interest borrowers pay, so it moves as they borrow more or less. You withdraw at the protocol
          whenever the reserve has room.
        </p>
        <p>
          JupUSD is Jupiter&apos;s stablecoin, and Hermes routes it to Jupiter Lend, where you get jlJupUSD in your wallet.
          It pays you back in JupUSD, so its price against $1 is a risk of its own: Hermes reads it every minute and warns
          before a deposit when it trades 0.5% or more under. You don&apos;t need to hold JupUSD: pay with SOL or USDC
          and Hermes swaps into the route in the same transaction.
        </p>
        <Callout tone="warning">
          <p>A rate far above the others usually means nearly everything is borrowed, so getting out may wait.</p>
        </Callout>
        <H3>Lending vaults</H3>
        <p>
          A curator spreads your USDC across several Kamino reserves and picks how much goes to each. Hermes routes to
          Nysa&apos;s RWA Prime vault, whose borrowers post tokenized real-world assets (USDY, nOPAL, sUSDai) as
          collateral. You hold vault shares, which grow as interest comes in. Withdraw from Portfolio whenever the
          reserves have room.
        </p>
        <p>
          A curator can also pay a reward into the vault. Hermes counts it in the APY while it lasts, says how much of the
          APY it is and when it runs out at today&apos;s pace, and counts it only until then when it works out what a
          deposit leaves over 1 month, 6 months or a year.
        </p>
        <H3>Private credit</H3>
        <p>
          Hastra PRIME earns from home equity lines of credit that Figure makes on its Provenance blockchain. Your USDC
          becomes wYLDS, one for one, and is staked in the PRIME pool in the same transaction, so PRIME lands in your
          wallet. PRIME is worth a little more wYLDS each time Hastra posts a new price from a Chainlink feed. To get out,
          Hermes sells PRIME for USDC on Jupiter from Portfolio. Hastra also redeems PRIME for wYLDS at once, and wYLDS for
          USDC on request.
        </p>
        <p>
          The loans are off chain: borrowers who don&apos;t repay, or a fault at Figure or on Provenance, could lower what
          PRIME is worth. Hastra can pause the pool and freeze accounts.
        </p>
        <H3>Reinsurance</H3>
        <p>
          OnRe ONyc earns from reinsurance that OnRe, a reinsurer licensed in Bermuda, writes: the premiums it collects and
          the return on the collateral held behind them. Your USDC buys ONyc at its NAV, from OnRe&apos;s own program or on
          the market when that gives more, and ONyc lands in your wallet. It is worth a little more USDC each day. To get
          out, Hermes sells ONyc for USDC on Jupiter from Portfolio.
        </p>
        <p>
          A large insured loss, such as a major hurricane, could lower what ONyc is worth. Its collateral is held off chain,
          which Hermes can&apos;t check, and OnRe can pause its program.
        </p>
        <Callout tone="warning">
          OnRe&apos;s terms don&apos;t allow people in many countries to use ONyc, among them the United States, Canada, the
          UK, every EU and EEA country, Australia, Nigeria and South Africa. ONyc bought outside OnRe&apos;s own app carries
          no right to redeem it with OnRe, so you get out by selling it on the market. Check{" "}
          <a href="https://docs.onre.finance/legal/onyc-excluded-jurisdictions" target="_blank" rel="noopener noreferrer">
            OnRe&apos;s list of excluded countries
          </a>{" "}
          and its{" "}
          <a href="https://docs.onre.finance/legal/open-access-interface-terms-of-use" target="_blank" rel="noopener noreferrer">
            terms
          </a>{" "}
          before you deposit.
        </Callout>
        <H3>Yield stablecoins</H3>
        <p>
          Perena USD* is a share of Perena&apos;s USD* vault. Your USDC goes into the vault at its share price, through
          Perena&apos;s own program, and USD* lands in your wallet. It is worth a little more USDC each day as the vault
          earns: Perena puts the USDC into delta-neutral positions on exchanges, lending and tokenized assets. To get out,
          withdraw from Portfolio: the vault pays USDC at its price, less a 0.05% fee.
        </p>
        <p>
          Much of what backs USD* sits in positions Perena runs off chain, which Hermes can&apos;t check, so a loss there, or
          an exchange failing, could lower what USD* is worth. Only the USDC the vault holds itself can leave at once, a
          small part of it, so a large withdrawal may wait until Perena brings funds back. Perena can pause its vault.
        </p>
        <Callout tone="warning">
          Perena&apos;s app isn&apos;t available in the United States and a number of other countries, among them Russia,
          Iran, North Korea, Venezuela and several in Africa. Check{" "}
          <a href="https://perena.gitbook.io/perena/regional-availability" target="_blank" rel="noopener noreferrer">
            Perena&apos;s regional availability
          </a>{" "}
          before you deposit.
        </Callout>
        <H3>Routes Hermes no longer offers</H3>
        <p>
          Hermes no longer offers Binance (BNSOL), Drift (dSOL), Bybit (bbSOL), JPool (JSOL), BlazeStake (bSOL), the
          Steakhouse USDC vault, or any USDT route. If you hold one through Hermes, it still shows in{" "}
          <Link href="/app/portfolio" className={LINK}>
            Portfolio
          </Link>
          , where you can withdraw it. Withdrawals never stop.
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
            ["Jito", "The last epoch"],
            ["Sanctum Infinity, Jupiter, Helius", "The average of the last 10 finished epochs, Sanctum's window"],
            ["Marinade", "14 days"],
            ["Lending", "Today's rate"],
          ]}
        />
        <p>
          An epoch&apos;s APY is what the token&apos;s value grew in that epoch, compounded over a year of epochs as long as
          that one. Epochs run about 25 to 26 hours, and Hermes reads when each one began from the chain, so every APY is
          measured over how long its epochs really lasted. If Hermes has no reading for one of the 10 epochs, it leaves
          that epoch out and the Why line says so: &quot;over 9 of the last 10 epochs&quot;.
        </p>
        <p>
          Kamino&apos;s app lists extra rewards beside the supply APY. Hermes shows the supply APY, and every rate as an APY.
        </p>
      </Section>

      <Section slug="routes" id="picked">
        <p>
          On a laptop or desktop, the route you pick opens between the list and the deposit panel. It shows four numbers
          (today&apos;s APY and its rank, the Safety Score, what is deposited, and the exit cost or what can leave now), a
          chart and why the Safety Scores what it does.
        </p>
        <p>
          The chart shows the route&apos;s APY, its deposits or its Safety Score over 7, 30 or 90 days, from Hermes&apos;s own
          readings every 10 minutes. Each point is the middle reading of an hour, 6 hours or a day (the lowest score, for
          the Safety Score), so one odd reading doesn&apos;t make a spike. A hatched band means Hermes has no reading for
          that stretch. A route Hermes started reading recently shows only the days it has. Drag along the line to read
          any point: the number over the chart follows, with its move since the range began.
        </p>
        <p>
          Under the line, pins mark what happened to the route, and What happened lists them: a sign from Hermes&apos;s
          watch (a square when it paused deposits, a triangle when it sent an alert), a change to the route&apos;s terms,
          and its Safety Score leaving or rejoining Top rated or moving 10 points or more. Tap a pin or a row to see it on
          the line. So a move in the APY can be traced to what caused it, or to nothing Hermes saw.
        </p>
        <p>
          On phones and tablets, tap Details beside Into on the deposit card. The same view opens inside the card: the
          four numbers, the chart, why the Safety Scores what it does, the route on the market and its terms today. Tap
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
          Each page also shows the route on the market. For a staking token: what it sells for against the
          SOL behind it in its pool, its worst close in a year under its own earlier high, what holding it earned in SOL
          and how many wallets hold it. For a USDC or JupUSD route: the stablecoin against $1, since the route pays you back in it, and
          Hermes warns before a deposit when it trades 0.5% or more under. The Hermes app for Android shows the same.
        </p>
      </Section>
    </>
  )
}
