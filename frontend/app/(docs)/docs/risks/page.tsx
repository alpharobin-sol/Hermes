import Link from "next/link"

import { DocTitle, LINK, List, Section, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("risks")

export default function Risks() {
  return (
    <>
      <DocTitle slug="risks">
        <p>Every route carries risk. These are the ones to know before you deposit.</p>
      </DocTitle>

      <Section slug="risks" id="risks">
        <List>
          <li>A staking token can trade below its SOL value for a while. Selling then means taking less.</li>
          <li>A bug in a protocol&apos;s program could lose funds. The Safety Score does not measure this.</li>
          <li>
            A protocol can count a token at a price the market doesn&apos;t pay. Hylo valued hyloSOL at two prices that drifted
            13% apart in one epoch and lost 9.86M hyUSD on 11 December 2026. A lending market that counts its collateral
            above the market can lend more than the collateral covers.
          </li>
          <li>A lending reserve can be fully borrowed. Withdrawals then wait until borrowers repay or new deposits arrive.</li>
          <li>A protocol or its team can be hacked. Past incidents lower the score.</li>
          <li>Rates move. Today&apos;s APY can fall.</li>
        </List>
      </Section>

      <Section slug="risks" id="stay-informed">
        <p>
          Turn on{" "}
          <Link href="/docs/alerts" className={LINK}>
            alerts
          </Link>{" "}
          for a route, or for your positions, to hear when its rate drops, its token trades below its value, deposits
          leave, its score falls or its reserve fills up.
        </p>
        <p>
          Each route&apos;s page says what can go wrong with it. The deposit dialog keeps to what is true right now: a
          reserve nearly all borrowed, little that can leave, or a recent incident.
        </p>
      </Section>
      <Section slug="risks" id="pauses">
        <p>
          When a protocol reports a problem, Hermes can stop new deposits into its routes at once, or into every route.
          A line under the header says why, and the route shows it in place of the deposit button. A paused route
          leaves Top rated until it opens again.
        </p>
        <p>
          Hermes also pauses a route on its own, within the minute, when its{" "}
          <Link href="/docs/alerts#minute" className={LINK}>
            minute watch
          </Link>{" "}
          sees the token&apos;s value jump or fall, deposits run, or collateral behind its loans lose its price, and when a
          staking token the route holds or lends against moves anywhere on Solana. Every check is on{" "}
          <Link href="/docs/checks" className={LINK}>
            What Hermes checks
          </Link>
          .
        </p>
        <p>
          Withdrawals never stop. Your funds stay in the protocol, in your own wallet&apos;s name, and Withdraw in{" "}
          <Link href="/docs/portfolio" className={LINK}>
            Portfolio
          </Link>{" "}
          keeps working. A route Hermes no longer lists still shows in your Portfolio, with the reason, so you can take
          your funds out.
        </p>
      </Section>
    </>
  )
}
