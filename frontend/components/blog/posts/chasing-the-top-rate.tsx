import Link from "next/link"

import { LINK, Table } from "@/components/docs/docs-ui"
import { Bars, Figure, Pull } from "@/components/blog/prose"
import type { PostBody } from "@/components/blog/posts"
import { STAKING, USDC_LENDING, chase, hold } from "@/lib/research"

const pct = (v: number) => `${v.toFixed(2)}%`
const USDC_FROM = 2 // 25 October, the first day Project 0 has a reading
const free = chase(STAKING, 1, 0)
const cheap = chase(STAKING, 1, 0.0005)
const dear = chase(STAKING, 1, 0.001)
const held = [...STAKING].map((r) => ({ name: r.name, earned: hold(r) })).sort((a, b) => b.earned - a.earned)
const usdcHeld = [...USDC_LENDING].map((r) => ({ name: r.name, earned: hold(r, USDC_FROM) })).sort((a, b) => b.earned - a.earned)
const usdcFree = chase(USDC_LENDING, 1, 0, USDC_FROM)
const usdcCheap = chase(USDC_LENDING, 1, 0.0005, USDC_FROM)

export const body: PostBody = {
  data: (
    <>
      <p>
        The idea is simple and very tempting: keep your money in whatever pays the most today. When another route takes
        the lead, move. We wanted to know what that would have earned over ten real weeks.
      </p>
      <p>
        We used Hermes&apos;s daily readings from 23 October to 31 December 2026, and two groups where moving is easy: five
        staking tokens, and three USDC lending markets. Each morning our pretend deposit looked at the day before&apos;s rates
        and moved to the top one if it wasn&apos;t there already. Every day it earned that day&apos;s rate.
      </p>
      <p>
        We ran it three ways: with moves that cost nothing, with a cost of 0.05% of the balance a move, and with 0.10%.
        Then we compared it with picking one route on day one and leaving it alone.
      </p>
    </>
  ),
  staking: (
    <>
      <p>
        INF led on most days. Following the leader meant {free.moves} moves in 70 days. With free moves it earned{" "}
        {free.earned.toFixed(3)}%, and holding INF from the first day earned {held[0].earned.toFixed(3)}%. On 100 SOL that
        is a difference of less than a hundredth of a SOL.
      </p>
      <p>Then add what a move costs.</p>
      <Figure
        title="What 100 SOL earned in 70 days"
        note="Daily moves to the highest of five staking tokens, against holding one. Worked out from the rates Hermes read each day. A day without a reading earns the last rate read."
      >
        <Bars
          max={1.1}
          groups={[
            {
              bars: [
                { label: "Follow the top rate, moves are free", value: free.earned, text: `${free.earned.toFixed(2)} SOL` },
                { label: `Hold ${held[0].name}`, value: held[0].earned, text: `${held[0].earned.toFixed(2)} SOL`, strong: true },
                { label: `Hold ${held[held.length - 1].name}, the lowest of the five`, value: held[held.length - 1].earned, text: `${held[held.length - 1].earned.toFixed(2)} SOL` },
                { label: "Follow the top rate, 0.05% a move", value: cheap.earned, text: `${cheap.earned.toFixed(2)} SOL` },
                { label: "Follow the top rate, 0.10% a move", value: dear.earned, text: `${dear.earned.toFixed(2)} SOL` },
              ],
            },
          ]}
        />
      </Figure>
      <Pull>Once moves cost something, holding the worst of the five beat chasing the best.</Pull>
      <p>
        Those costs are ordinary. On 1 January 2027, selling one of these tokens back to SOL cost between 0.08% and
        0.16% of its value, going by the quotes on Hermes.
      </p>
    </>
  ),
  usdc: (
    <>
      <p>
        USDC rates differ far more, so chasing should have more to win. Project 0 paid the most on most days. Following
        the leader took {usdcFree.moves} moves in 68 days and earned {pct(usdcFree.earned)} with free moves, against {pct(usdcHeld[0].earned)}{" "}
        for staying in Project 0.
      </p>
      <Table
        head={["68 days in USDC", "Moves", "Earned"]}
        rows={[
          ...usdcHeld.map((r) => [`Hold ${r.name}`, "0", pct(r.earned)]),
          ["Follow the top rate, free", String(usdcFree.moves), pct(usdcFree.earned)],
          ["Follow the top rate, 0.05% a move", String(usdcCheap.moves), pct(usdcCheap.earned)],
        ]}
      />
      <p>
        Chasing was late. By the time the top rate showed up in one day&apos;s reading, the next day&apos;s was often lower. On 30
        October Kamino Lend read 20.31%. Our deposit moved in on the 31st and got 3.94%.
      </p>
      <p>
        Chasing did beat both larger markets, with free moves and, by a little, at 0.05%. So the gain came from being in
        Project 0. Moving around added nothing to it. Project 0 was also by far the smallest of the three. It never
        held more than 8M USDC in these weeks, while Jupiter Lend never held less than 250M. A rate that leads week after
        week is usually paying you for something, and size is one of the things to check.
      </p>
    </>
  ),
  cost: (
    <>
      <p>
        You can work this out before any move. Take what the move costs and divide it by the extra rate. The answer is
        how long the new rate has to hold before you&apos;re even.
      </p>
      <Table
        head={["Extra rate", "0.05% to move", "0.10% to move"]}
        rows={[0.25, 0.5, 1, 3].map((extra) => [extra === 1 ? "1 point" : `${extra} points`, ...[0.05, 0.1].map((cost) => `${Math.round((cost / extra) * 365)} days`)])}
      />
      <p>
        Half a point more at 0.10% takes 73 days to pay back. Among the five staking tokens the lead changed hands
        five times in ten weeks.
      </p>
    </>
  ),
  use: (
    <>
      <p>
        Pick a route you&apos;re comfortable leaving alone, and move for a reason that will still be true next month. Good
        ones are a Safety Score that has dropped, a gap that has stayed open for weeks, or a fee that changed.
      </p>
      <p>
        When you do want to compare two routes, Hermes&apos;s <Link href="/docs/rerouting" className={LINK}>Reroute</Link> shows what a
        move costs before you sign it.
      </p>
    </>
  ),
  limits: (
    <>
      <p>
        The test is kind to chasing in one way: moves happen at once, with no waiting for a market to have room. It is
        unkind in another: it looks once a day, and someone watching every hour could react sooner, and would pay for
        more moves.
      </p>
      <p>
        We also only know afterwards that INF was the best one to hold, which is why the lowest of the five is in the
        chart too.
      </p>
      <p>
        Ten weeks is short, and a quarter where the lead changes for good would favour moving. We used the rates routes
        quoted, and what a wallet really received can differ a little. None of this is a forecast.
      </p>
    </>
  ),
}
