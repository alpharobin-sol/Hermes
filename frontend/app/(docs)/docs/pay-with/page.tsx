import Link from "next/link"

import { Callout, DocTitle, H3, LINK, List, Section, Steps, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("pay-with")

export default function PayWithDocs() {
  return (
    <>
      <DocTitle slug="pay-with">
        <p>
          Deposit into a route with the token you already hold. SOL into a USDC route, or USDC into a SOL route, without
          swapping first in another app.
        </p>
      </DocTitle>

      <Section slug="pay-with" id="how">
        <p>
          Pick a route and type the amount in the route&apos;s own token, as for any deposit. Then pick the token you want
          to pay with under Pay with, below the amount. Hermes works out what that costs and shows it under the toggle:
          &quot;You pay about 1.599 SOL.&quot;
        </p>
        <p>
          The amount stays in the route&apos;s token, so the live quotes, any cap and what a route earns read the same as
          for a plain deposit. Only what leaves your wallet changes.
        </p>
      </Section>

      <Section slug="pay-with" id="signatures">
        <p>How many times your wallet asks depends on what the route gives you.</p>
        <Table
          head={["Route", "What you get", "Signatures"]}
          rows={[
            ["Staking tokens (JitoSOL, mSOL and the rest)", "A token in your wallet", "One"],
            ["Jupiter Lend", "A jl token in your wallet (jlUSDC, jlWSOL)", "One"],
            ["Project 0", "A position in the protocol, in your name", "One, when it fits"],
            ["Kamino Lend", "A position in the protocol, in your name", "Two"],
          ]}
        />
        <H3>One signature: the route gives you a token</H3>
        <p>
          A staking token or a jl token is a token like any other. It sits in your wallet, and Jupiter can buy it. So one
          swap pays straight from what you hold into the token the route gives you, and that swap is the deposit.
        </p>
        <H3>A position: the swap, then the deposit</H3>
        <p>
          A Kamino Lend deposit or a Project 0 deposit isn&apos;t a token in your wallet.
          It&apos;s a record in the protocol&apos;s own accounts, in your name, and only that protocol&apos;s deposit can make
          it. No swap can buy one. So Hermes swaps first, then deposits.
        </p>
        <p>
          When both fit in one transaction, you sign once. Kamino Lend&apos;s deposit doesn&apos;t fit beside a swap
          without giving up the best route or the MEV protection, so Hermes gives up neither and it takes two signatures.
        </p>
        <p>
          In one transaction Hermes pays a little more than the amount, to cover the swap&apos;s slippage, so the amount
          you typed goes in. What the swap returns above it stays in your wallet, and the review shows about how much. A
          first deposit opens your account in the protocol: the review shows its one-time rent and waits for you before you sign.
        </p>
        <p>When they don&apos;t fit, it takes two steps:</p>
        <Steps
          items={[
            <>
              The swap. What you pay becomes the route&apos;s token in your wallet: SOL becomes USDC for Kamino Lend USDC.
              You sign it.
            </>,
            <>
              The deposit. Once the swap lands, Hermes reads exactly how much arrived from the confirmed transaction and
              builds the deposit of that amount. You sign it.
            </>,
          ]}
        />
        <p>
          Why not both in one? A swap ends anywhere between its quote and its minimum, so the exact amount is known only
          once it has run. Depositing what actually landed means the deposit never asks for more than you have, and
          nothing is left behind.
        </p>
      </Section>

      <Section slug="pay-with" id="examples">
        <p>Two deposits, priced on 7 Dec 2026, when 1 SOL sold for about 62.6 USDC.</p>
        <H3>100 USDC into Kamino Lend, paid with SOL</H3>
        <List>
          <li>You type 100 and pick SOL. Hermes shows you pay about 1.599 SOL.</li>
          <li>Step I swaps the SOL to about 100 USDC, never less than the swap&apos;s minimum.</li>
          <li>Step II deposits the USDC that landed into Kamino Lend.</li>
          <li>Two signatures. Your position shows in Portfolio like any Kamino Lend deposit.</li>
        </List>
        <H3>10 USDC into Project 0, paid with SOL</H3>
        <List>
          <li>You type 10 and pick SOL. Hermes shows you pay about 0.164 SOL.</li>
          <li>One transaction swaps the SOL to USDC and deposits 10 USDC into Project 0.</li>
          <li>About 0.015 USDC, what the swap returned above its minimum, stays in your wallet.</li>
          <li>
            One signature. A first Project 0 deposit opens your account there, 0.0124 SOL of one-time rent, shown before you
            sign.
          </li>
        </List>
        <H3>1 SOL into Jito, paid with USDC</H3>
        <List>
          <li>You type 1 and pick USDC. Hermes shows you pay about 62.6 USDC.</li>
          <li>One swap turns the USDC straight into about 0.761 JitoSOL, worth about 1 SOL in Jito&apos;s pool.</li>
          <li>One signature. The JitoSOL lands in your wallet, as with a plain deposit.</li>
        </List>
      </Section>

      <Section slug="pay-with" id="review">
        <p>The review shows, before you sign:</p>
        <List>
          <li>what you pay and what you receive in the route</li>
          <li>the swap&apos;s path: the venues it goes through</li>
          <li>its minimum, price impact and slippage</li>
          <li>its cost: what the swap gives up against market prices</li>
          <li>
            MEV protection: the small Jito tip the swap carries, so bots can&apos;t trade ahead of it (
            <Link href="/docs/quotes#mev" className={LINK}>
              how it works
            </Link>
            )
          </li>
          <li>how many steps, the Safety Score and the Hermes fee (0%)</li>
        </List>
        <p>
          Hermes builds and simulates every swap, with you as the only signer, like any deposit. A swap with a price
          impact over 1% is refused: try a smaller amount.
        </p>
      </Section>

      <Section slug="pay-with" id="good-to-know">
        <List>
          <li>
            The same{" "}
            <Link href="/docs/fees#caps" className={LINK}>
              deposit limits
            </Link>{" "}
            apply as for a plain deposit, counted in the route&apos;s token.
          </li>
          <li>
            Paying with SOL keeps back SOL for the swap&apos;s accounts and fees, as much as a staking token deposit does,
            plus the route&apos;s own share for two steps (see{" "}
            <Link href="/docs/fees#hold-back" className={LINK}>
              SOL kept back
            </Link>
            ). Paying with USDC needs that SOL in your wallet too.
          </li>
          <li>Pay with works for one route at a time, not a split.</li>
          <li>
            Step II has to follow within 30 minutes of the swap. After that, deposit the tokens from the app as usual.
          </li>
          <li>
            If the swap lands more than the route takes (a cap, or the room left in a lending reserve), step II
            deposits what fits and the rest stays in your wallet.
          </li>
        </List>
        <Callout>
          <p>
            In a two-step deposit, the swapped tokens land in your wallet first. If step II fails, they wait there and the
            dialog offers to try again. If you close it, deposit them from the app as usual.
          </p>
        </Callout>
        <Callout tone="warning">
          <p>
            Prices move between the quote and the swap. The swap&apos;s minimum is the least it can land, and the swap fails
            rather than land less.
          </p>
        </Callout>
      </Section>
    </>
  )
}
