import Link from "next/link"

import { Callout, DocTitle, LINK, Out, Section, Steps, Table, docMetadata } from "@/components/docs/docs-ui"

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
