import Link from "next/link"

import { Callout, DocTitle, LINK, List, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("checks")

// Keep in step with CHECKS in the API's services/intel.ts, which the admin's Intelligence page shows
const CHECKS: [string, string, string, string][] = [
  ["Live rate", "Every minute", "The APY, deposits and token value from the chain or the protocol's own API, against its 24-hour median", "A route whose source fails leaves the site. A rate far off its median is hidden until it settles"],
  ["Value", "Every 15 seconds for stake pools, every minute for the rest", "A token's or share's value jumping 0.25% or more, or falling 0.05% or more, between two readings", "Pauses new deposits, 25 points off the score, alerts within the minute"],
  ["Deposits running", "Every minute", "10% or more of the route's deposits leaving within 30 minutes", "Pauses new deposits, alerts within the minute"],
  ["Collateral", "Every minute", "Each token borrowers post behind a lending route, against its peg and the price the protocol counts", "Alerts from 0.5% of the route, pauses deposits from 5%"],
  ["Exposure", "Every 15 seconds", "Every staking token on Solana that a route holds or lends against", "Alerts or pauses the routes exposed to it (below)"],
  ["Backing", "Every 10 minutes", "What backs the token or share on chain against what holders are owed", "25 points off the score, out of Top rated, alerts"],
  ["Market terms", "Every 10 minutes", "Limits, LTVs, liquidation thresholds, fees, the withdrawal cap, the rate curve and the price feed", "Records each change, alerts followers"],
  ["Exit", "Every minute for lending, every 30 minutes for swaps", "What can be withdrawn now, and what selling a staking token loses against its value", "Warns at 95% borrowed, alerts at 5% withdrawable or a 1% sale loss"],
  ["Market price", "Every minute", "A staking token's market price against the SOL behind it (CoinGecko)", "Shown on the route from 0.5% under its value"],
  ["Trading pools", "Every 30 minutes", "A staking token's pools against SOL and dollars, against the day's high", "Alerts when they hold 35% less"],
  ["Incidents", "Every day", "DefiLlama's hacks list for the protocol and its team", "Up to 25 points off the score, named on the route"],
  ["Builds and sends", "Every transaction", "Every quote, build and send that failed, and why", "Changes how Hermes sends when the same failure repeats"],
]

export default function Checks() {
  return (
    <>
      <DocTitle slug="checks">
        <p>
          Hermes doesn&apos;t only show rates. It reads every route around the clock and acts the moment something looks wrong:
          new deposits pause, the score drops, and alerts go out. Withdrawals never stop.
        </p>
      </DocTitle>

      <Section slug="checks" id="every-check">
        <p>Every check runs on every route it applies to, from data Hermes reads itself.</p>
        <Table wide head={["Check", "How often", "What it looks for", "What Hermes does"]} rows={CHECKS} />
        <p>
          Each route&apos;s page and the app show what these checks find. How each one moves the score is on the{" "}
          <Link href="/docs/safety-score" className={LINK}>
            Safety Score
          </Link>{" "}
          page, and the alerts they send are on{" "}
          <Link href="/docs/alerts#minute" className={LINK}>
            Alerts
          </Link>
          .
        </p>
      </Section>

      <Section slug="checks" id="across-solana">
        <p>
          On 11 Dec 2026 an attacker pushed hyloSOL&apos;s value in its stake pool up 14.3% in 12 seconds and drained Hylo. Hylo
          wasn&apos;t a route on Hermes, so Hermes didn&apos;t see it. It should have: Sanctum Infinity, which Hermes routes to,
          held hyloSOL.
        </p>
        <p>So Hermes now reads every staking token on Solana that matters to its routes, every 15 seconds:</p>
        <List>
          <li>Every stake pool holding 1,000 SOL or more, across the SPL and Sanctum stake pool programs.</li>
          <li>Every token Sanctum Infinity holds, whatever its size.</li>
          <li>Every staking token posted as collateral behind a lending route.</li>
          <li>The pools of every route Hermes lists.</li>
        </List>
        <p>
          On 12 Dec 2026 that was 203 of the 1,720 stake pools on Solana, read in about a third of a second. Each pool keeps its SOL
          and its token supply in one account, so one reading gives a token&apos;s value with nothing to piece together.
        </p>
        <Callout>
          <p>
            A staking token&apos;s value moves only when its pool counts a new epoch, about every two days. A jump between two
            readings inside one epoch is the signature of the Hylo exploit.
          </p>
        </Callout>
      </Section>

      <Section slug="checks" id="exposure">
        <p>When a token jumps or falls, Hermes looks up every route exposed to it and acts there:</p>
        <Table
          head={["Route", "Exposed how", "What Hermes does"]}
          rows={[
            [
              "Sanctum Infinity (INF)",
              "Infinity holds the token and still takes it in",
              "Pauses new deposits when the token jumps inside one epoch, at any share. Infinity values each token at its pool's live value, the way Hylo did",
            ],
            ["Sanctum Infinity (INF)", "Any other move", "Alerts from 0.5% of Infinity, pauses deposits from 5%"],
            ["Lending routes", "Borrowers post the token as collateral", "Alerts from 0.5% of the route, pauses deposits from 5%"],
            ["Any route", "Below 0.5%", "Recorded for Hermes's team, no alert"],
          ]}
        />
        <p>
          A pause lasts a day after the last sign, takes 25 points off the route&apos;s score while it lasts, and goes out to
          everyone who watches or holds the route within the minute. Hermes&apos;s team can lift it once they have looked.
        </p>
      </Section>

      <Section slug="checks" id="hylo">
        <p>Hermes ran Hylo&apos;s real readings through the 15-second watch, at each of the 15 seconds a reading could fall on:</p>
        <Table
          head={["Time (UTC, 11 Dec)", "What happened"]}
          rows={[
            ["22:16:01", "hyloSOL worth 1.0894 SOL in its pool"],
            ["22:16:29", "The first of 11 flash loan transactions: 1.2309 SOL"],
            ["22:16:29 to 22:16:43", "Hermes flags the jump at its next reading, 7 seconds later on average, and pauses deposits into INF"],
            ["22:16:41", "1.2451 SOL, 14.3% up inside epoch 1112"],
            ["22:29", "Hylo pauses, after losing 9.86M hyUSD"],
          ]}
        />
        <p>
          Epoch updates, a pool catching up 10 missed epochs, small moves and one stray reading stayed quiet in the same replay.
        </p>
      </Section>

      <Section slug="checks" id="limits">
        <List>
          <li>A push that starts and ends inside one transaction leaves no reading to see. Hermes sees only what stays on chain.</li>
          <li>Tokens that aren&apos;t stake pools, such as mSOL, are read every minute through their own route instead.</li>
          <li>A pool under 1,000 SOL that no route holds or lends against isn&apos;t read.</li>
          <li>A pause protects new deposits. It can&apos;t undo a loss inside a protocol that already happened.</li>
        </List>
        <p>
          See{" "}
          <Link href="/docs/risks" className={LINK}>
            What can go wrong
          </Link>{" "}
          for the risks no check covers.
        </p>
      </Section>
    </>
  )
}
