import Link from "next/link"

import { DocTitle, LINK, List, Section, Table, docMetadata } from "@/components/docs/docs-ui"
import { YieldAPI, type SolReservePartKind, type YieldRoute } from "@/lib/api/yield-api"

export const metadata = docMetadata("fees")

// Rent and hold-backs follow the network's rent, so they come live from the API (kept an hour), never typed in
export const revalidate = 3600

// A part (0.000754 reads 0.00075) and a hold-back as the app keeps it back (to 0.0001 SOL)
const sol = (value: number) => `${value.toLocaleString("en-US", { maximumSignificantDigits: 2 })} SOL`
const total = (value: number) => `${value.toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL`
const part = (route: YieldRoute | undefined, kind: SolReservePartKind) =>
  route?.solReserveParts?.find((item) => item.kind === kind)?.sol ?? null
const LIVE_MISSING = "Shown before you sign"

export default async function Fees() {
  const routes = await YieldAPI.getRoutes(undefined, { revalidate: 3600 }).catch(() => [] as YieldRoute[])
  const byId = (id: string) => routes.find((route) => route.id === id)
  const staking = routes.filter((route) => route.category === "liquid-staking" && route.solReserve != null)
  const stakingReserve = staking.length ? Math.max(...staking.map((route) => route.solReserve!)) : null
  const tokenAccount = part(staking[0], "token-account")
  const swapAccount = part(staking[0], "swap-account")
  const kaminoRent = part(byId("kamino-usdc"), "protocol-accounts")
  const project0Rent = part(byId("project0-usdc"), "protocol-accounts")
  const reserveRow = (label: string, route: YieldRoute | undefined): [string, string, string] | null =>
    route?.solReserve != null
      ? [label, total(route.solReserve), route.solReserveOpen != null ? total(route.solReserveOpen) : LIVE_MISSING]
      : null
  const stakingOpen = staking.length && staking.every((route) => route.solReserveOpen != null) ? Math.max(...staking.map((route) => route.solReserveOpen!)) : null
  const reserveRows = [
    stakingReserve != null ? ["A staking token", total(stakingReserve), stakingOpen != null ? total(stakingOpen) : LIVE_MISSING] : null,
    reserveRow("Jupiter Lend SOL", byId("jupiter-lend-sol")),
    reserveRow("Kamino Lend SOL", byId("kamino-sol")),
    reserveRow("Jupiter Lend USDC", byId("jupiter-lend-usdc")),
    reserveRow("Kamino Lend USDC", byId("kamino-usdc")),
    reserveRow("Project 0 USDC", byId("project0-usdc")),
  ].filter((row): row is [string, string, string] => row !== null)
  const jito = byId("jito")

  return (
    <>
      <DocTitle slug="fees">
        <p>What a deposit costs, how much you can move in beta, and the SOL each route keeps back.</p>
      </DocTitle>

      <Section slug="fees" id="fees">
        <p>Hermes charges no fee today. You pay Solana network fees, and a protocol may charge its own.</p>
        <p>
          A swap also carries a small tip to Jito&apos;s validators, so it can land away from bots that trade ahead of it, set from
          what recent tips paid, at most 0.0001 SOL, shown before you sign. It goes to Jito&apos;s validators, never
          to Hermes. See{" "}
          <Link href="/docs/quotes#mev" className={LINK}>
            MEV protection
          </Link>
          .
        </p>
        <p>
          Every other transaction Hermes builds ends with a transfer of 0 SOL from your wallet to itself, naming a Hermes
          account. It moves nothing and adds no fee: it lets anyone, DefiLlama included, count on chain what Hermes routes.
          See{" "}
          <Link href="/docs/privacy#public" className={LINK}>
            The blockchain is public
          </Link>
          .
        </p>
      </Section>

      <Section slug="fees" id="caps">
        <Table
          head={["Route", "Hermes cap per deposit"]}
          rows={[
            ["SOL routes", "None"],
            ["USDC routes", "None"],
            ["JupUSD route", "10,000 JupUSD"],
          ]}
        />
        <p>A deposit can still be turned down before you sign:</p>
        <List>
          <li>A protocol has its own limit, and the deposit is larger than the room left under it.</li>
          <li>A swap that large would move the price by more than 1%.</li>
        </List>
        <p>
          A large deposit into a small lending route can lower its rate once it lands. The review says so when yours is 10%
          or more of what the route holds.
        </p>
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
            ["Project 0", project0Rent != null ? sol(project0Rent) : LIVE_MISSING],
          ]}
        />
        <p>
          Every account a deposit opens for you comes back when you take everything out: Hermes closes the emptied account in
          the same transaction and its rent lands in your wallet, with nothing to close by hand. That holds for Kamino Lend
          and Project 0, and for your staking token&apos;s or jl token&apos;s own account
          {tokenAccount != null ? ` (${sol(tokenAccount)})` : ""}. Until 11 December 2026 a staking token&apos;s account stayed
          open after a full exit.
        </p>
      </Section>

      <Section slug="fees" id="hold-back">
        <p>Max on a SOL deposit keeps back what the deposit can need besides the amount, counted for your wallet:</p>
        <List>
          <li>
            The account a first deposit opens: your staking token&apos;s or jl token&apos;s account
            {tokenAccount != null ? ` (${sol(tokenAccount)})` : ""}, or the protocol&apos;s account above. Nothing when your
            wallet already holds it.
          </li>
          <li>
            A wrapped SOL account a swap opens and closes again in the same transaction
            {swapAccount != null ? ` (${sol(swapAccount)})` : ""}.
          </li>
          <li>
            The network fee at its ceiling: the base fee, a priority fee Hermes caps at 0.0002 SOL, and Jito&apos;s tip, at
            most 0.0001 SOL. Hermes&apos;s swaps paid 0.000018 to 0.000026 SOL in all on 11 December 2026.
          </li>
        </List>
        {reserveRows.length > 0 ? (
          <Table head={["Route", "First deposit", "Account already open"]} rows={reserveRows} />
        ) : (
          <p>The deposit box shows how much each route keeps back.</p>
        )}
        <p>
          What isn&apos;t spent stays in your wallet, and pays the fee when you withdraw: a withdrawal back to SOL opens the
          same kind of wrapped SOL account. Each route&apos;s details list the parts under What a deposit costs: the picked
          route&apos;s column on a computer, Details on a phone or tablet.
        </p>
        <p>
          For example, on 11 December 2026 a wallet holding 0.01744 SOL put 0.0146 SOL into Jito with Max, when Max kept back
          0.0028 SOL for every wallet. Its JitoSOL account took 0.00075 SOL and the network fee and Jito&apos;s tip 0.000007
          SOL.
          {jito?.solReserve != null && jito.solReserveOpen != null
            ? ` Now Max keeps back ${total(jito.solReserve)} for a first Jito deposit and ${total(jito.solReserveOpen)} once the JitoSOL account is open.`
            : ""}
        </p>
        <p>A USDC deposit needs its route&apos;s SOL in your wallet beside it.</p>
      </Section>

      <Section slug="fees" id="direct">
        <p>
          Measured on 11 December 2026, against depositing straight into each protocol at the same moment. Hermes charges
          nothing on top.
        </p>
        <Table
          head={["", "Through Hermes", "In the protocol directly"]}
          rows={[
            [
              "Staking tokens you get for SOL",
              "The more of the pool and Jupiter, at no Hermes fee",
              "The pool's own rate: 0.09% fewer JitoSOL, 0 to 0.1% fewer for the others",
            ],
            ["Network fee for a deposit", "0.000018 to 0.000026 SOL (4 swaps)", "Jito pool deposits 0.000016 to 0.00005 SOL, Kamino 0.000015 to 0.00003 SOL"],
            ["Account rent", "The same: the network sets it", "The same"],
          ]}
        />
        <p>
          Each staking token trades a little under its pool value on Jupiter, so buying it there gets more of it than the
          pool mints for the same SOL. For JitoSOL and mSOL, where Hermes can deposit into the protocol too, it quotes both
          and builds whichever gives more. A pool&apos;s own instant withdrawal paid at most 0.01% more than Jupiter, where it was
          open at all, so withdrawals stay on Jupiter.
        </p>
      </Section>
    </>
  )
}
