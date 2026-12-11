import Link from "next/link"

import { DocTitle, LINK, List, Section, Table, docMetadata } from "@/components/docs/docs-ui"
import { YieldAPI, type SolReservePartKind, type YieldRoute } from "@/lib/api/yield-api"

export const metadata = docMetadata("fees")

// Rent and hold-backs follow the network's rent, so they come live from the API (kept a minute), never typed in
export const revalidate = 60

// A part (0.000754 reads 0.00075) and a hold-back as the app keeps it back (to 0.0001 SOL)
const sol = (value: number) => `${value.toLocaleString("en-US", { maximumSignificantDigits: 2 })} SOL`
const total = (value: number) => `${value.toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL`
const part = (route: YieldRoute | undefined, kind: SolReservePartKind) =>
  route?.solReserveParts?.find((item) => item.kind === kind)?.sol ?? null
const LIVE_MISSING = "Shown before you sign"

export default async function Fees() {
  const routes = await YieldAPI.getRoutes(undefined, { revalidate: 60 }).catch(() => [] as YieldRoute[])
  const byId = (id: string) => routes.find((route) => route.id === id)
  const staking = routes.filter((route) => route.category === "liquid-staking" && route.solReserve != null)
  const stakingReserve = staking.length ? Math.max(...staking.map((route) => route.solReserve!)) : null
  const tokenAccount = part(staking[0], "token-account")
  const swapAccount = part(staking[0], "swap-account")
  const kaminoRent = part(byId("kamino-usdc"), "protocol-accounts")
  const vaultRent = part(byId("steakhouse-usdc"), "protocol-accounts")
  const project0Rent = part(byId("project0-usdc"), "protocol-accounts")
  const reserveRow = (label: string, route: YieldRoute | undefined): [string, string] | null =>
    route?.solReserve != null ? [label, total(route.solReserve)] : null
  const reserveRows = [
    stakingReserve != null ? ["A staking token", total(stakingReserve)] : null,
    reserveRow("Jupiter Lend SOL", byId("jupiter-lend-sol")),
    reserveRow("Kamino Lend SOL", byId("kamino-sol")),
    reserveRow("Jupiter Lend USDC", byId("jupiter-lend-usdc")),
    reserveRow("Kamino Lend USDC", byId("kamino-usdc")),
    reserveRow("Project 0 USDC", byId("project0-usdc")),
    reserveRow("Steakhouse USDC", byId("steakhouse-usdc")),
  ].filter((row): row is [string, string] => row !== null)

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
        <p>
          A first deposit into some protocols opens an account of yours there, paid once in SOL as rent and shown before you
          sign. The network sets the rent, so these follow it.
        </p>
        <Table
          head={["Route", "Rent on a first deposit"]}
          rows={[
            ["Kamino Lend", kaminoRent != null ? sol(kaminoRent) : LIVE_MISSING],
            ["Kamino vault", vaultRent != null ? sol(vaultRent) : LIVE_MISSING],
            ["Project 0", project0Rent != null ? sol(project0Rent) : LIVE_MISSING],
          ]}
        />
        <p>Kamino Lend and Project 0 return their rent when you take everything out.</p>
      </Section>

      <Section slug="fees" id="hold-back">
        <p>
          Max on a SOL deposit keeps back the SOL a first deposit into the route can need, so the deposit can pay for itself.
          It is made of:
        </p>
        <List>
          <li>
            The account a first deposit opens: your staking token&apos;s or jl token&apos;s account
            {tokenAccount != null ? ` (${sol(tokenAccount)})` : ""}, or the protocol&apos;s account above. Its rent stays
            yours.
          </li>
          <li>
            A wrapped SOL account a swap opens and closes again in the same transaction
            {swapAccount != null ? ` (${sol(swapAccount)})` : ""}.
          </li>
          <li>
            The network fee at its ceiling: the priority fee, which Hermes caps at 0.001 SOL, and Jito&apos;s tip, at most
            0.0001 SOL. A fee is usually far less.
          </li>
        </List>
        {reserveRows.length > 0 ? (
          <Table head={["Route", "For a first deposit now"]} rows={reserveRows} />
        ) : (
          <p>The deposit box shows how much each route keeps back.</p>
        )}
        <p>
          What isn&apos;t spent stays in your wallet, and pays the fee when you withdraw: a withdrawal back to SOL opens the
          same kind of swap account. Under Max, the deposit box lists the parts (What&apos;s in it).
        </p>
        <p>
          For example, on 11 December 2026 a wallet holding 0.01744 SOL put 0.0146 SOL into Jito with Max. Its JitoSOL
          account took 0.00075 SOL, the network fee and Jito&apos;s tip 0.000007 SOL, and 0.0021 SOL stayed in the wallet.
        </p>
        <p>
          A USDC deposit needs its route&apos;s SOL in your wallet beside it. A second deposit opens no accounts, so it spends
          less, and more of what Max keeps back stays in your wallet.
        </p>
      </Section>
    </>
  )
}
