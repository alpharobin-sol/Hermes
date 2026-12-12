import Link from "next/link"

import { Callout, DocTitle, LINK, List, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("checks")

// What each check looks at and what it does for you. The lines, timings and data reads behind each one are kept for
// Hermes's team on the admin's Intelligence page (owner's call, 12 Dec 2026), the way Titan's docs keep their router's
// internals to themselves. Keep in step with CHECKS in the API's services/intel.ts.
const CHECKS: [string, string, string][] = [
  ["Live rate", "The APY, deposits and token value, from the chain or the protocol's own API", "A route whose source fails leaves the site. A rate far off its usual level is hidden until it settles"],
  ["Value", "The value of every staking token and vault or lending share against its last readings", "A move no normal day makes pauses new deposits, takes 25 points off the score and alerts at once"],
  ["Deposits running", "How fast deposits leave the route", "A run pauses new deposits and alerts at once"],
  ["Collateral", "Each token borrowers post behind a lending route, in every market it lends into, against its peg and the price the protocol counts", "Alerts, and pauses deposits when the collateral is a large part of the route"],
  ["Exposure", "Every staking token on Solana that a route holds or lends against, linked to the routes exposed to it", "Alerts or pauses the routes exposed to it (below)"],
  ["Program code", "Every program a route runs on: when its code changes and who may change it", "Reviewed by Hermes's team"],
  ["Backing", "What backs the token or share on chain against what holders are owed", "25 points off the score, out of Top rated, alerts"],
  ["Market terms", "Limits, LTVs, liquidation thresholds, fees, the withdrawal cap, the rate curve and the price feed", "Records each change, alerts followers"],
  ["Exit", "What can be withdrawn now, and what selling a staking token loses against its value", "Warns at 95% borrowed, alerts at 5% withdrawable or a 1% sale loss"],
  ["Market price", "A staking token's market price against the SOL behind it (CoinGecko)", "Shown on the route from 0.5% under its value"],
  ["Trading pools", "A staking token's pools against SOL and dollars", "Alerts when they empty fast"],
  ["Incidents", "DefiLlama's hacks list for the protocol and its team", "Up to 25 points off the score, named on the route"],
  ["Builds and sends", "Every quote, build and send that failed, and why", "Hermes changes how it sends when the same failure repeats"],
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
        <Table head={["Check", "What it looks at", "What Hermes does"]} rows={CHECKS} />
        <p>
          Each route&apos;s page and the app show what these checks find. How each one moves the score is on the{" "}
          <Link href="/docs/safety-score" className={LINK}>
            Safety Score
          </Link>{" "}
          page, and the alerts they send are on{" "}
          <Link href="/docs/alerts#watch" className={LINK}>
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
        <p>So Hermes now reads more than its own routes. It watches, around the clock:</p>
        <List>
          <li>Every staking token a route holds, such as the tokens inside Sanctum Infinity.</li>
          <li>Every token borrowers post as collateral behind Kamino Lend, the Kamino vaults, Jupiter Lend and Project 0.</li>
          <li>The larger staking tokens across Solana, whether or not a route touches them yet.</li>
          <li>The code of every program a route runs on.</li>
        </List>
        <Callout>
          <p>
            A staking token&apos;s value moves only when its pool counts a new epoch, about every two days. A jump between two
            readings inside one epoch is the signature of the Hylo exploit.
          </p>
        </Callout>
      </Section>

      <Section slug="checks" id="exposure">
        <p>When a token jumps or falls, Hermes looks up every route exposed to it and acts there. The same rule holds for every protocol Hermes routes to:</p>
        <Table
          head={["Route", "Exposed how", "What Hermes does"]}
          rows={[
            [
              "Sanctum Infinity",
              "It holds the token and still takes it in",
              "Pauses new deposits when the token's value is pushed up inside one epoch, whatever its share. Infinity values each token at its pool's live value, the way Hylo did",
            ],
            [
              "Kamino Lend, Kamino vaults, Jupiter Lend, Project 0",
              "Borrowers may post the token as collateral",
              "Pauses new deposits when the token's value is pushed up inside one epoch, whatever its share. A pushed value lets borrowers take more than the token is worth",
            ],
            ["Any route", "Any other move", "Alerts when the token is a real part of the route, and pauses deposits when it is a large part"],
          ]}
        />
        <p>
          A pause lasts a day after the last sign, takes 25 points off the route&apos;s score while it lasts, and goes out at
          once to everyone who watches or holds the route. Hermes&apos;s team can lift it once they have looked.
        </p>
      </Section>

      <Section slug="checks" id="hylo">
        <p>Hermes ran Hylo&apos;s real on-chain readings through its watch:</p>
        <Table
          head={["Time (UTC, 11 Dec)", "What happened"]}
          rows={[
            ["22:16:01", "hyloSOL worth 1.0894 SOL in its pool"],
            ["22:16:29", "The first of 11 flash loan transactions: 1.2309 SOL"],
            ["Seconds later", "Hermes flags the jump and pauses deposits into Sanctum Infinity"],
            ["22:16:41", "1.2451 SOL, 14.3% up inside one epoch"],
            ["22:29", "Hylo pauses, after losing 9.86M hyUSD"],
          ]}
        />
        <p>Epoch updates, a pool catching up on missed epochs and small moves stayed quiet in the same replay.</p>
      </Section>

      <Section slug="checks" id="limits">
        <List>
          <li>A pause protects new deposits. It can&apos;t undo a loss inside a protocol that already happened.</li>
          <li>No check covers every risk. A program bug can drain a protocol before any reading shows it.</li>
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
