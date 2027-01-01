import Link from "next/link"

import { LINK, Table } from "@/components/docs/docs-ui"
import { Pull } from "@/components/blog/prose"
import type { PostBody } from "@/components/blog/posts"

const year = (amount: number, apy: number) => (amount * apy) / 100
const month = (amount: number, apy: number) => amount * ((1 + apy / 100) ** (1 / 12) - 1)
const money = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export const body: PostBody = {
  pace: (
    <>
      <p>
        Your car says 60 miles an hour. That doesn&apos;t mean you&apos;ll cover 60 miles in the next hour. It means you would if
        you kept this up. An APY works the same way. It takes how fast a route is earning now and stretches it over a
        year.
      </p>
      <Pull>An APY is a speed. What you earn is the distance.</Pull>
      <p>
        It also assumes that what you earn goes back to work and earns too. That is the difference from an APR, which
        leaves compounding out. At 5% the two are almost the same. At 20%, an APR paid daily is an APY of about 22%. So
        compare APY with APY. Hermes shows every rate as an APY.
      </p>
    </>
  ),
  window: (
    <>
      <p>
        Every APY is worked out from something that already happened, and routes don&apos;t all look back as far. On Hermes
        each one uses the same window as the protocol&apos;s own app:
      </p>
      <Table
        head={["Route", "What the APY covers"]}
        rows={[
          ["Jito", "The last epoch, a little over a day"],
          ["Sanctum Infinity, Jupiter, Helius", "The last ten epochs"],
          ["Marinade", "14 days"],
          ["Lending", "Today's rate"],
        ]}
      />
      <p>
        A two-week average and today&apos;s lending rate are different kinds of number. When a lending market jumps, the whole
        jump is in the APY at once. When a staking token has one good epoch, most of it is averaged away. If two routes
        look close, open their 30-day charts and compare the lines.
      </p>
    </>
  ),
  money: (
    <>
      <p>Percentages get abstract. Here is what 1,000 USDC would earn if a rate held.</p>
      <Table
        head={["APY", "In a month", "In a year"]}
        rows={[3, 5, 8, 12].map((apy) => [`${apy}%`, money(month(1000, apy)), money(year(1000, apy))])}
      />
      <p>
        On 1,000 USDC, the step from 5% to 8% is about {money(month(1000, 8) - month(1000, 5))} a month. That may well be
        worth having. It also tells you how much extra risk it makes sense to take for it.
      </p>
      <p>
        For a SOL route the yield is paid in SOL. 5% on 10 SOL is half a SOL after a year, whatever SOL costs by then.
      </p>
    </>
  ),
  out: (
    <>
      <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">
        <li>
          <strong>The cost of getting out.</strong> Selling a staking token back costs a little. Spread over a year it
          hardly matters. Over a week it can be more than you earned.
        </li>
        <li>
          <strong>Whether you can leave.</strong> A lending market can show a high rate because it is nearly all lent
          out, and then you wait.
        </li>
        <li>
          <strong>Rewards that end.</strong> Part of a rate can be a bonus with a fixed budget.
        </li>
        <li>
          <strong>Risk.</strong> Nothing in the number says what could go wrong. 5% from one route and 5% from another
          can be very different deals.
        </li>
      </ul>
      <p>
        That&apos;s why Hermes puts a{" "}
        <Link href="/docs/safety-score" className={LINK}>
          Safety Score
        </Link>{" "}
        next to every APY, and shows what a deposit leaves after costs over a month, six months and a year. Read the two
        together. Either one alone can mislead you.
      </p>
    </>
  ),
}
