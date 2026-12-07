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

      <Section slug="withdrawing" id="by-route">
        <Table
          head={["Route", "What happens"]}
          rows={[
            [
              "Staking tokens",
              "Swap back to SOL on Jupiter at the market price. Hermes shows what the tokens are worth in their pool, so you see the exit cost before you sign.",
            ],
            [
              "Lending and the Kamino vault",
              "Kamino Lend, Jupiter Lend, Project 0 and the Kamino vault pay your USDC, USDT or SOL back. Only part of a reserve can leave at once when most of it is lent out, and Hermes shows how much can leave right now.",
            ],
          ]}
        />
        <Callout>
          <p>
            Taking everything out of Kamino Lend, Project 0 or Jupiter Lend closes the account and returns the one-time
            rent you paid on your first deposit.
          </p>
        </Callout>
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
              "Kamino Lend, the Steakhouse vault, Project 0",
              "The protocol's own withdrawal pays the route's token into your wallet. Once it lands, Hermes reads how much arrived from the confirmed transaction and builds the swap of that.",
              "Two",
            ],
          ]}
        />
        <p>
          On 7 Dec, 0.04 JitoSOL quoted 3.27 USDC in one swap, 0.05% under its pool value. 1 SOL out of Kamino Lend SOL
          quoted 62.18 USDC: the withdrawal, then a swap.
        </p>
        <H3>What it costs</H3>
        <p>
          Hermes counts what leaves at its value (a staking token at its pool value, a jl token at its share rate, a lent
          token at face) against what lands, both at Jupiter&apos;s prices, and shows the difference as the cost. It
          refuses a withdrawal that would lose more than 3%. Jupiter&apos;s own price impact isn&apos;t shown for these: it
          reads a jl token against a price that lags its share rate.
        </p>
        <Callout>
          <p>
            If step 2 fails, the route&apos;s token waits in your wallet. Try step 2 again, or keep it. Step 2 must follow
            step 1 within 30 minutes.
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
