import { Table } from "@/components/docs/docs-ui"
import { Bars, Figure, Pull } from "@/components/blog/prose"
import { RateChart } from "@/components/blog/rate-chart"
import type { PostBody } from "@/components/blog/posts"
import { DAYS, LENDING, ROUTES, STAKING, changes, median, readings, researchRoute, shareWithin, type ResearchRoute } from "@/lib/research"

const GAPS = [
  { days: 1, label: "A day later" },
  { days: 7, label: "A week later" },
  { days: 30, label: "30 days later" },
]
const bars = (routes: ResearchRoute[]) =>
  GAPS.map(({ days, label }) => {
    const share = shareWithin(changes(routes, days), 0.5)
    return { label, value: share, text: `${Math.round(share * 100)}%`, strong: days === 7 }
  })
const moved = (r: ResearchRoute, days: number) => median(changes([r], days)).toFixed(2)

export const body: PostBody = {
  data: (
    <>
      <p>
        When you deposit you see one number, today&apos;s APY. What you earn is the run of numbers that comes after it. So
        the useful question is how far the rate usually drifts from the one you saw.
      </p>
      <p>
        We took Hermes&apos;s daily readings of ten routes from 23 October to 31 December 2026: five staking tokens and five
        lending markets. For every day we looked at the rate one day, seven days and 30 days later, and measured the gap
        in points. From 5% to 5.5% is half a point.
      </p>
    </>
  ),
  result: (
    <>
      <p>
        Staking rates barely moved. Seven days on, half of them were within 0.09 points of where they had been. For
        lending the middle move was 0.49 points, and one in ten was over 2.
      </p>
      <Figure title="Share of rates still within half a point" note="Every pair of days with a reading on both: 285 pairs for staking and 283 for lending at seven days, 180 and 178 at 30 days. The pairs overlap, so they aren't independent.">
        <Bars
          max={1}
          groups={[
            { title: "Staking tokens", bars: bars(STAKING) },
            { title: "Lending markets", bars: bars(LENDING) },
          ]}
        />
      </Figure>
      <Pull>A staking rate is close to a fact. A lending rate is a snapshot.</Pull>
      <p>
        Most of the drift in lending shows up inside the first week. Going from seven days to 30 took the share within
        half a point from 51% to 46%, a small step after the first one.
      </p>
    </>
  ),
  picture: (
    <>
      <p>Here are two routes on the same scale. One is a staking token, the other a large USDC market.</p>
      <Figure title="Ten weeks of rates, on one scale" note="The middle reading of each day. The hatched band is 1 to 3 December, when Hermes has no reading.">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 md:gap-6">
          {["jupiter", "jupiter-lend-usdc"].map((id) => {
            const r = researchRoute(id)
            return <RateChart key={id} name={r.name} days={DAYS} apy={r.apy} max={16} height={220} />
          })}
        </div>
      </Figure>
      <p>
        The difference comes from who pays. Staking rewards are set by the network and change slowly. Lending interest
        is set by how much is borrowed at that moment, and one large loan or withdrawal can move it.
      </p>
    </>
  ),
  routes: (
    <>
      <p>The middle move after a week and after 30 days, with the lowest and highest rate each route showed.</p>
      <Table
        head={["Route", "Typical rate", "Lowest", "Highest", "Moved in 7 days", "In 30 days"]}
        wide
        rows={ROUTES.map((r) => {
          const all = readings(r.apy)
          return [r.name, `${median(all).toFixed(2)}%`, `${Math.min(...all).toFixed(2)}%`, `${Math.max(...all).toFixed(2)}%`, moved(r, 7), moved(r, 30)]
        })}
      />
      <p>
        Jupiter Lend SOL was the steady one among the lending markets. INF was the least steady of the staking tokens,
        with a dip to 3.64% in late October.
      </p>
    </>
  ),
  use: (
    <>
      <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">
        <li>For a staking token, today&apos;s rate is a fair guide to the next month.</li>
        <li>For a lending market, look at the 30-day line first and today&apos;s number second. Plan on the middle of that line.</li>
        <li>A gap of a tenth of a point between two staking tokens is about the size of a normal week&apos;s move, so let something else decide.</li>
      </ul>
      <p>Every route on Hermes has its 7, 30 and 90-day chart beside it, and you can ask for an alert when a rate drops.</p>
    </>
  ),
  limits: (
    <>
      <p>
        Staking APYs are averages by design. Marinade&apos;s covers 14 days, and Sanctum&apos;s, Jupiter&apos;s and Helius&apos;s cover
        ten epochs. An average moves more slowly than what is under it, so part of the calm is in how the number is
        made. JitoSOL&apos;s covers one epoch and was nearly as calm, which suggests most of it is real.
      </p>
      <p>Ten weeks can&apos;t show what happens when the network changes its rewards, or in a market crash.</p>
    </>
  ),
}
