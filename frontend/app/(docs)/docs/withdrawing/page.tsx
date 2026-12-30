import Link from "next/link"

import { Callout, DocTitle, H3, LINK, Out, Section, Steps, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("withdrawing")

export default function Withdrawing() {
  return (
    <>
      <DocTitle slug="withdrawing">
        <p>Take your funds out from Portfolio, in your own wallet, the same way you put them in.</p>
      </DocTitle>

      <Section slug="withdrawing" id="how">
        <Steps
          items={[
            <>
              Open{" "}
              <Link href="/app/portfolio" className={LINK}>
                Portfolio
              </Link>{" "}
              and tap Withdraw under a position.
            </>,
            "Type an amount or tap Max.",
            "Pick the token you get: the route's own, or another.",
            "Check what you get.",
            "Sign in your wallet.",
          ]}
        />
      </Section>

      <Section slug="withdrawing" id="sol-for-fees">
        <p>
          Solana takes a small fee in SOL for every transaction, from the wallet that signs it. With Hermes that is always
          your wallet, so a withdrawal needs a little SOL in it, even when you take out USDC.
        </p>
        <Table
          head={["Withdrawal", "SOL it needs at the start"]}
          rows={[
            ["A staking token back to SOL", "About 0.0008 SOL: the fee, and a wrapped SOL account the swap opens and closes again, so that part comes back"],
            ["Into USDC", "The fee, and about 0.0008 SOL for your USDC account if the wallet doesn't have one yet"],
            ["Lending", "The fee, usually under 0.0001 SOL"],
          ]}
        />
        <Callout>
          <p>
            Keep about 0.001 SOL in your wallet while you hold a position. Max on a deposit keeps that back for you, but
            spending your SOL elsewhere later can leave none. If your wallet has too little, Portfolio says so, and Hermes
            tells you how much to send before anything is signed. Nothing moves until you add it.
          </p>
        </Callout>
      </Section>

      <Section slug="withdrawing" id="by-route">
        <Table
          head={["Route", "What happens"]}
          rows={[
            [
              "Staking tokens",
              "Swap back to SOL on Jupiter at the market price. Hermes shows what the tokens are worth in their pool, so you see the exit cost before you sign.",
            ],
            [
              "Lending",
              "Kamino Lend, Jupiter Lend, Project 0 and the Nysa RWA Prime vault pay your USDC or SOL back. Only part of a reserve can leave at once when most of it is lent out, and Hermes shows how much can leave right now.",
            ],
            [
              "Hastra PRIME",
              "Sells your PRIME for USDC on Jupiter, with what it's worth at Hastra's price shown beside what you get. Selling all of it closes the PRIME account and returns its rent.",
            ],
            [
              "OnRe ONyc",
              "Sells your ONyc for USDC on Jupiter, with what it's worth at OnRe's NAV shown beside what you get. ONyc bought outside OnRe's own app can't be redeemed with OnRe.",
            ],
            [
              "Perena USD*",
              "Pays your USD* back in USDC through Perena's vault, at its price less a 0.05% fee. Only the USDC the vault holds itself can leave at once, so a large withdrawal may have to wait.",
            ],
          ]}
        />
        <Callout>
          <p>
            Taking everything out closes the account your first deposit opened and returns its rent in the same transaction,
            with nothing to close by hand: your staking token&apos;s or jl token&apos;s account, or your Kamino Lend or Project
            0 account. The withdrawal shows it as Account rent back.
          </p>
        </Callout>
        <p>
          A route Hermes no longer offers, such as a USDT route or the Steakhouse USDC vault, withdraws the same way from
          Portfolio.
        </p>
      </Section>

      <Section slug="withdrawing" id="other-token">
        <p>
          Under You get, pick the token you want: SOL from a USDC route, or USDC from a SOL route. Hermes withdraws and swaps
          it for you, and you sign each step in your own wallet.
        </p>
        <Table
          head={["Route", "What happens", "Signatures"]}
          rows={[
            [
              "Staking tokens and Jupiter Lend",
              "One Jupiter swap from the token in your wallet straight into the one you picked. A jl token is redeemed on the way.",
              "One",
            ],
            [
              "Kamino Lend, Project 0",
              "The protocol's own withdrawal pays the route's token, and a Jupiter swap sells it for the one you picked. Both in one transaction when they fit, else two steps.",
              "One when it fits, else two",
            ],
          ]}
        />
        <p>
          When the withdrawal and the swap fit in one transaction, you sign once. The swap sells all but a hair (0.01%) of
          what the withdrawal pays out, so a rounding unit can&apos;t make it fail. That hair stays in your wallet, and the
          review shows it. When they don&apos;t fit, it takes two steps: the withdrawal, then the swap of exactly what
          arrived. The review says how many signatures to expect before you start.
        </p>
        <p>On 7 Dec, 0.04 JitoSOL quoted 3.27 USDC in one swap, 0.05% under its pool value.</p>
        <H3>What it costs</H3>
        <p>
          Hermes counts what leaves at its value (a staking token at its pool value, a jl token at its share rate, a lent
          token at face) against what lands, both at Jupiter&apos;s prices, and shows the difference as the cost. It
          refuses a withdrawal that would lose more than 3%. Jupiter&apos;s own price impact isn&apos;t shown for these: it
          reads a jl token against a price that lags its share rate.
        </p>
        <Callout>
          <p>
            In two steps, if step 2 fails, the route&apos;s token waits in your wallet. Try step 2 again, or keep it. Step 2
            must follow step 1 within 30 minutes.
          </p>
        </Callout>
      </Section>

      <Section slug="withdrawing" id="elsewhere">
        <p>In-app withdrawals are in beta. You can also withdraw in each protocol&apos;s own app:</p>
        <Table
          head={["Route", "Where"]}
          rows={[
            ["Kamino", <Out key="k" href="https://app.kamino.finance">app.kamino.finance</Out>],
            ["Jupiter Lend", <Out key="j" href="https://jup.ag/lend/earn">jup.ag/lend/earn</Out>],
            ["Project 0", <Out key="p" href="https://app.0.xyz">app.0.xyz</Out>],
            ["Staking tokens", <Out key="s" href="https://jup.ag">Jupiter</Out>],
          ]}
        />
      </Section>
    </>
  )
}
