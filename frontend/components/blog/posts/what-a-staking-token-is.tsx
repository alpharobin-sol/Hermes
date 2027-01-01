import Link from "next/link"

import { LINK, Table } from "@/components/docs/docs-ui"
import { Pull } from "@/components/blog/prose"
import type { PostBody } from "@/components/blog/posts"

export const body: PostBody = {
  share: (
    <>
      <p>
        Staking SOL yourself means choosing a validator, locking your SOL behind it and waiting for an epoch to end
        before you can move it again. A staking pool does this for a crowd. People put SOL in, the pool stakes it, and
        everyone gets a token that stands for their share.
      </p>
      <p>
        That token is yours. It sits in your wallet, you can send it, and you can sell it at any time. JitoSOL, mSOL,
        jupSOL, hSOL and INF all work this way.
      </p>
    </>
  ),
  grow: (
    <>
      <p>
        Say a pool holds 1,000 SOL and has handed out 1,000 tokens. Each token is worth 1 SOL. Over a year the pool earns
        50 SOL in rewards. It now holds 1,050 SOL and there are still 1,000 tokens, so each one is worth 1.05 SOL.
      </p>
      <Pull>You have the same number of tokens. Each one is worth more.</Pull>
      <p>
        This is why your wallet shows the same number of JitoSOL month after month, and why one JitoSOL costs more than
        one SOL. That gap is all the rewards since the pool began. It also means that someone who joins today doesn&apos;t
        get last year&apos;s rewards: they pay today&apos;s price for the token and earn from here.
      </p>
      <p>
        The rewards are paid in as each epoch ends, a little over a day apart. Nothing lands in your wallet, so there&apos;s
        nothing to claim and nothing to put back to work. That happens inside the pool.
      </p>
    </>
  ),
  dollars: (
    <>
      <p>
        A staking token grows against SOL. If you hold 10 SOL worth of it for a year at 5%, you have about 10.5 SOL
        worth. What that is in dollars depends on SOL.
      </p>
      <p>
        If SOL falls by a third, you&apos;re down in dollars and still up in SOL. Staking suits someone who wants to hold SOL
        anyway. If what you want is steady dollars, look at the USDC routes, which have risks of their own.
      </p>
    </>
  ),
  leave: (
    <>
      <p>There are two ways out.</p>
      <Table
        head={["Way out", "How long", "What you get"]}
        rows={[
          ["Sell the token for SOL", "Seconds", "The market price, usually a little under its value"],
          ["Unstake with the pool", "An epoch or more", "Its full value, less any fee the pool takes"],
        ]}
      />
      <p>
        Hermes uses the first, since it&apos;s open right away. On 1 January 2027 selling one of the five tokens cost between
        0.08% and 0.16% of its value. At 5% a year that is one to two weeks of yield, so staking for a few days rarely
        pays.
      </p>
      <p>
        In a rush for the exit the gap can widen. The SOL is still in the pool, and the token can trade below it for a
        while. People who have to sell that day take less.
      </p>
    </>
  ),
  choose: (
    <>
      <p>The rates are close together, so the rate alone is a weak reason to pick one. These matter more:</p>
      <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">
        <li>How much SOL the pool holds, and how long it has run.</li>
        <li>What selling a normal amount returns against the token&apos;s value.</li>
        <li>How steady its rate has been. Over ten weeks in late 2026, jupSOL stayed between 5.00% and 5.50%, while INF ranged from 3.64% to 5.95%.</li>
      </ul>
      <p>
        Hermes puts all of this beside each token, with a Safety Score.{" "}
        <Link href="/docs/routes" className={LINK}>
          Routes
        </Link>{" "}
        in the Docs explains how each kind works, and the{" "}
        <Link href="/routes" className={LINK}>
          list of live routes
        </Link>{" "}
        has today&apos;s numbers.
      </p>
    </>
  ),
}
