import Link from "next/link"

import { DocTitle, LINK, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("fees")

export default function Fees() {
  return (
    <>
      <DocTitle slug="fees">
        <p>What a deposit costs, how much you can move in beta, and the SOL each route keeps back.</p>
      </DocTitle>

      <Section slug="fees" id="fees">
        <p>Hermes charges no fee today. You pay Solana network fees, and a protocol may charge its own.</p>
        <p>
          A swap also carries a small tip to Jito&apos;s validators, so it can land away from bots that trade ahead of it: the
          75th percentile of recent tips, at most 0.0001 SOL, shown before you sign. It goes to Jito&apos;s validators, never
          to Hermes. See{" "}
          <Link href="/docs/quotes#mev" className={LINK}>
            MEV protection
          </Link>
          .
        </p>
      </Section>

      <Section slug="fees" id="caps">
        <Table
          head={["Route", "Cap per deposit"]}
          rows={[
            ["SOL routes", "50 SOL"],
            ["USDC routes", "10,000 USDC"],
          ]}
        />
      </Section>

      <Section slug="fees" id="rent">
        <p>A first deposit into some protocols pays a one-time account rent in SOL, shown before you sign.</p>
        <Table
          head={["Route", "Rent on a first deposit"]}
          rows={[
            ["Kamino Lend", "About 0.03 SOL"],
            ["Kamino vault", "About 0.007 SOL"],
            ["Project 0", "About 0.0124 SOL"],
          ]}
        />
        <p>Kamino Lend and Project 0 return their rent when you take everything out.</p>
      </Section>

      <Section slug="fees" id="hold-back">
        <p>
          Each route keeps back the SOL its deposit needs for fees and the accounts it opens, so the deposit can pay for
          itself.
        </p>
        <Table
          head={["Route", "Kept back"]}
          rows={[
            ["A staking token or Jupiter Lend", "About 0.0042 SOL"],
            ["A first Kamino Lend deposit", "About 0.033 SOL"],
          ]}
        />
        <p>
          A USDC deposit needs that SOL in your wallet beside it. The deposit box shows how much you can deposit.
        </p>
      </Section>
    </>
  )
}
