import Link from "next/link"

import { Callout, DocTitle, LINK, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("alerts")

export default function AlertsDocs() {
  return (
    <>
      <DocTitle slug="alerts">
        <p>Hear when a route you watch or hold changes, by notification, email or Telegram. No account needed.</p>
      </DocTitle>

      <Section slug="alerts" id="turn-on">
        <p>
          Tap the bell under a route to get alerts for it. Or, in{" "}
          <Link href="/app/portfolio" className={LINK}>
            Portfolio
          </Link>
          , tap Alert me about my positions: Hermes then follows your wallet, so a route joins when you deposit and leaves
          when you withdraw.
        </p>
      </Section>

      <Section slug="alerts" id="when">
        <p>
          Hermes checks every 10 minutes and sends at most one alert per route and kind a day. The minute watch, below,
          checks every minute and sends at once.
        </p>
        <Table
          head={["Signal", "When it fires"]}
          rows={[
            ["Rate drop", "The APY falls by a fifth or more, and at least half a point, in a day."],
            [
              "Better route",
              "A top rated route for the same token pays a point or more above a route you watch, or half a point above one you hold (the gap at which Portfolio proposes a Reroute).",
            ],
            ["Below value", "A staking token sells on Jupiter for 1% or more below its SOL value in its pool."],
            ["Deposits leaving", "15% or more of a route's deposits leave in a day."],
            ["Reserve full", "5% or less of a lending reserve can be withdrawn."],
            ["Score drop", "The Safety Score falls below 80."],
            [
              "Terms changed",
              "The protocol changes a route's terms: its deposit or borrow limit, what borrowers may take or where they are liquidated, a fee, the rate curve or the price feed.",
            ],
            ["Backing check failed", "Hermes's check of the chain finds less behind a token or share than holders are owed, or its value fell."],
            [
              "Pools emptying",
              "A staking token's trading pools against SOL and dollars hold 35% or more less than at their high in the last day (GeckoTerminal, through the Market check).",
            ],
          ]}
        />
      </Section>

      <Section slug="alerts" id="minute">
        <p>
          On 11 December 2026 an attacker pushed the value of hyloSOL up 14% inside one epoch, in 12 seconds, and Hylo lost
          9.86M hyUSD from its Earn Pool. Hylo paused 13 minutes after the first transaction. A day later the hacks list
          Hermes reads still did not list it. So every minute, right after it reads the rates, Hermes now checks each route
          for what that looked like, and alerts within the minute.
        </p>
        <Table
          head={["Sign", "When it fires"]}
          rows={[
            [
              "Value jump",
              "A staking token's or vault share's value rises 0.25% or more between two readings, or 4 times its largest rise in 30 days of Hermes's readings. Staking adds about 0.04% an epoch.",
            ],
            ["Value fall", "The value falls 0.05% or more, or twice its largest fall in 30 days. A token loses value only when its pool loses what backs it."],
            ["Deposits running", "10% or more of a route's deposits leave within 30 minutes, or twice its largest 30-minute fall in 30 days."],
            [
              "Collateral off its price",
              "Collateral behind a lending route's loans trades 5% or more off its peg, or the protocol values it 5% or more above the market, and it is worth 0.5% or more of the route.",
            ],
            [
              "A token it holds moved",
              "A staking token anywhere on Solana that the route holds or lends against jumps or falls: Sanctum Infinity when a token it takes in jumps inside one epoch, any route when the token is 0.5% or more of it. Read every 15 seconds.",
            ],
          ]}
        />
        <p>
          A value or outflow sign pauses new deposits into the route at once, and so does flagged collateral worth 5% or more
          of the route, or a token the route holds moving as the table says. Withdrawals never stop. A paused route leaves Top rated, loses 25 points of its Safety Score while
          the pause lasts, and says why where its deposit button was. Value, outflow and exposure pauses end a day after the
          last sign, collateral pauses an hour after the flag clears, and Hermes can lift one sooner after a look.
        </p>
        <Callout tone="note">
          <p>
            Replayed against the chain: hyloSOL&apos;s value went from 1.0894 to 1.2309 SOL at 22:16:29 UTC. Stake pools are
            now read every 15 seconds, so Hermes would have flagged it by 22:16:43 at the latest and paused deposits into
            Sanctum Infinity, which held hyloSOL, more than 12 minutes before Hylo&apos;s own pause. Every check is on{" "}
            <Link href="/docs/checks" className={LINK}>
              What Hermes checks
            </Link>
            .
          </p>
        </Callout>
        <p>
          A value read from one account on chain (a stake pool) is acted on at once. A value or deposit count built from
          several reads or an API waits for the next reading to hold it, so one reading out of step never pauses a route.
        </p>
      </Section>

      <Section slug="alerts" id="channels">
        <p>The first bell asks how Hermes should reach you.</p>
        <Table
          head={["Channel", "How it works"]}
          rows={[
            [
              "This device",
              "Notifications. Android works in Chrome. On iPhone, add Hermes to your Home Screen first (iOS 16.4 or later), or use email or Telegram.",
            ],
            [
              "Email",
              "Hermes sends a link to confirm the address, and alerts start once it is opened. Every email has a link to stop them.",
            ],
            [
              "Telegram",
              "Tap Open Telegram, then Start in the chat with Tala, the Hermes bot. Send /alerts there to see what Tala watches and /stop to end it.",
            ],
          ]}
        />
        <p>
          Each check&apos;s changes come in one email or message. Add or remove any of the three in{" "}
          <Link href="/app/settings" className={LINK}>
            Settings
          </Link>
          .
        </p>
      </Section>

      <Section slug="alerts" id="privacy">
        <p>
          Hermes keeps this device&apos;s notification address, your email address or your Telegram chat, and the routes
          you watch or hold. Never your wallet: the browser sends only which routes it holds. The{" "}
          <Link href="/docs/privacy" className={LINK}>
            Privacy policy
          </Link>{" "}
          lists everything Hermes keeps, and for how long.
        </p>
      </Section>
    </>
  )
}
