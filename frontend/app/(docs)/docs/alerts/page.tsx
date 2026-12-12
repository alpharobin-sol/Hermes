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
          Hermes sends at most one alert per route and kind a day. The watch, below, sends at once.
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

      <Section slug="alerts" id="watch">
        <p>
          On 11 December 2026 an attacker pushed the value of hyloSOL up 14% inside one epoch, in 12 seconds, and Hylo lost
          9.86M hyUSD from its Earn Pool. Hylo paused 13 minutes after the first transaction. A day later the hacks list
          Hermes reads still did not list it. So Hermes now watches every route around the clock for what that looked like,
          and alerts at once.
        </p>
        <Table
          head={["Sign", "When it fires"]}
          rows={[
            ["Value jump", "A staking token's or vault share's value rises more than any normal day moves it. Staking adds about 0.04% an epoch."],
            ["Value fall", "The value falls. A token loses value only when its pool loses what backs it."],
            ["Deposits running", "A route's deposits leave far faster than they normally do."],
            ["Collateral off its price", "Collateral behind a lending route's loans trades well off its peg, or the protocol values it above the market."],
            ["A token it holds moved", "A staking token anywhere on Solana that the route holds or lends against jumps or falls."],
          ]}
        />
        <p>
          A sign pauses new deposits into the route at once when it is serious enough. Withdrawals never stop. A paused route
          leaves Top rated, loses 25 points of its Safety Score while the pause lasts, and says why where its deposit button
          was. A pause ends a day after the last sign, or sooner once the flag clears, and Hermes can lift one after a look.
        </p>
        <Callout tone="note">
          <p>
            Replayed against Hylo&apos;s real readings, Hermes flagged hyloSOL&apos;s jump seconds after the first transaction
            and paused deposits into Sanctum Infinity, which held hyloSOL, more than 12 minutes before Hylo&apos;s own pause.
            Every check is on{" "}
            <Link href="/docs/checks" className={LINK}>
              What Hermes checks
            </Link>
            .
          </p>
        </Callout>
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
