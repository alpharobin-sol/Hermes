import { Table } from "@/components/docs/docs-ui"
import { Bars, Figure, Pull } from "@/components/blog/prose"
import { RateChart } from "@/components/blog/rate-chart"
import type { PostBody } from "@/components/blog/posts"
import { DAYS, LENDING, STAKING, USDC_LENDING, depositsAgainstRate, outflowDays, researchRoute } from "@/lib/research"

const short = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
const days = outflowDays(USDC_LENDING)
const kamino = researchRoute("kamino-usdc")

export const body: PostBody = {
  data: (
    <>
      <p>
        Hermes reads every route through the day and keeps the history. We took ten routes that it has read since late
        October: five staking tokens, two SOL lending markets and three USDC ones. For each we used one reading a day,
        the middle one, for the rate and for what was deposited.
      </p>
      <p>
        That gives 67 days between 23 October and 31 December 2026, and 65 for Project 0, which starts on 25 October.
        There is no reading for 1 to 3 December, so nothing is measured across that gap.
      </p>
      <p>
        Then we asked one thing. On the days money left a route, what did its rate do?
      </p>
    </>
  ),
  why: (
    <>
      <p>
        A lending market sets its rate by how much of its money is borrowed. When most of it sits idle, borrowing is
        cheap. When nearly all of it is out on loan, the rate climbs steeply, to bring in new deposits and to push
        borrowers to repay.
      </p>
      <p>
        Now picture a large depositor leaving. The loans stay the same and the pool behind them shrinks, so the share
        that is borrowed jumps. Nobody borrowed more. The rate goes up because someone left.
      </p>
      <Pull>The rate goes up because someone left.</Pull>
      <p>
        The readings fit that. We compared each day&apos;s change in deposits with the same day&apos;s change in the rate. A
        score of minus 1 would mean they always move in opposite directions, and 0 that they have nothing to do with
        each other. Four of the five lending markets came out between minus 0.55 and minus 0.67.
      </p>
      <Figure
        title="How strongly the rate rose when deposits fell"
        note="Correlation of the daily change in deposits with the daily change in the rate, shown without its minus sign. 65 pairs of days a route, 63 for Project 0. Jupiter Lend SOL is the exception at 0.09."
      >
        <Bars max={1} groups={[{ bars: LENDING.map((r) => ({ label: r.name, value: Math.abs(depositsAgainstRate(r)), text: Math.abs(depositsAgainstRate(r)).toFixed(2), strong: Math.abs(depositsAgainstRate(r)) > 0.5 })) }]} />
      </Figure>
    </>
  ),
  days: (
    <>
      <p>
        On 14 days one of the three USDC markets lost 5% or more of its deposits against the day before. On 12 of them
        its rate was higher that day.
      </p>
      <Table
        head={["Day", "Route", "Deposits", "Rate before", "Rate that day"]}
        wide
        rows={days.map((d) => [short(d.day), d.route.name, `${(d.fell * 100).toFixed(1)}%`, `${d.from.toFixed(2)}%`, `${d.to.toFixed(2)}%`])}
      />
      <p>
        The two exceptions were both Kamino Lend, on 5 and 10 December. Borrowers can repay on the same day that
        depositors leave, and then the share on loan hardly changes.
      </p>
    </>
  ),
  three: (
    <>
      <p>
        <strong>30 October.</strong> Kamino Lend lost 11% of its USDC and Jupiter Lend lost 12%. Kamino&apos;s rate went from
        4.41% to 20.31%, the highest in our readings. A day later it was 3.94%. Anyone who moved in for the 20% had it
        for about a day.
      </p>
      <p>
        <strong>11 December.</strong> Kamino Lend went from 148M USDC to 90M, a fall of 39%. The rate went from 1.67% to
        9.92%, held above 8% for three days, and was 4.19% on the fourth. The deposits didn&apos;t come back before the end of
        the year.
      </p>
      <p>
        <strong>31 December.</strong> Jupiter Lend fell from 388M USDC to 254M and its rate rose from 4.14% to 6.51%.
      </p>
      <Figure title="Kamino Lend USDC, day by day" note="The middle reading of each day. The hatched band is 1 to 3 December, when Hermes has no reading. Point at the line, or use the arrow keys, to read a day.">
        <RateChart name="Kamino Lend USDC" days={DAYS} apy={kamino.apy} max={24} />
      </Figure>
      <p>We don&apos;t know who left on any of these days or why, so we don&apos;t name a cause.</p>
    </>
  ),
  staking: (
    <>
      <p>
        A staking token&apos;s yield comes from the network&apos;s rewards, shared out by stake. A smaller pool earns less in
        total, and each token still earns about the same.
      </p>
      <p>
        The clearest case is hSOL. On 26 November its deposits fell 42% in a day. Its rate was 5.03% before and 5.05%
        after. Across all five staking tokens the same comparison gave between minus {Math.abs(Math.min(...STAKING.map(depositsAgainstRate))).toFixed(2)} and plus{" "}
        {Math.max(...STAKING.map(depositsAgainstRate)).toFixed(2)}, which is close to nothing.
      </p>
    </>
  ),
  use: (
    <>
      <p>When a lending rate is far above where it was last week, look at the deposits before you look at the rate.</p>
      <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">
        <li>Deposits down and the rate up: you&apos;d be taking the place of someone who left. Find out how much can be withdrawn right now.</li>
        <li>Deposits steady and the rate up: more people want to borrow. That can last longer.</li>
        <li>Either way, expect the high rate to be short. In this set the spikes lasted one to three days.</li>
      </ul>
      <p>
        On Hermes, pick a route and switch its chart from APY to Deposits. The Safety Score asks the same question for
        you (Are people leaving?), and you can set an alert for deposits leaving a route you hold.
      </p>
    </>
  ),
  limits: (
    <>
      <p>
        This is ten weeks and five lending markets, and one day, 30 October, gives two of the 14 rows. A quiet quarter
        could look different. Two things moving together also doesn&apos;t prove that one caused the other, though here the
        way a lending market sets its rate explains it.
      </p>
      <p>
        One reading a day also hides what happened within the day. A rate can touch a high for an hour and never show up
        here.
      </p>
    </>
  ),
}
