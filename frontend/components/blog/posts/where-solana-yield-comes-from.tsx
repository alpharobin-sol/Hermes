import Link from "next/link"

import { LINK, Table } from "@/components/docs/docs-ui"
import { Pull } from "@/components/blog/prose"
import type { PostBody } from "@/components/blog/posts"

export const body: PostBody = {
  staking: (
    <>
      <p>
        Solana pays the people who help run it. Validators check transactions and produce blocks, and holders stake
        their SOL behind them. In return the network issues new SOL, every epoch, to those who staked. An epoch is a
        little over a day.
      </p>
      <p>
        A staking token such as JitoSOL or mSOL pools this for you. You swap SOL for the token, the pool stakes the SOL,
        and the rewards stay inside the pool. Each token is then worth a little more SOL than it was.
      </p>
      <p>
        This is the steadiest yield on Hermes, because the network&apos;s own rules set it and they change slowly. In late
        2026 the five staking tokens we list mostly paid close to 5%. What can go wrong is mostly in the token: it can
        trade for less than the SOL behind it, or its program can have a bug.
      </p>
    </>
  ),
  lending: (
    <>
      <p>
        On Kamino Lend, Jupiter Lend and Project 0 you lend your SOL or USDC, and borrowers pay interest on it. They put
        up something worth more than the loan, and the program can sell that if its value falls too far.
      </p>
      <p>
        The rate follows demand. When people want to borrow, for a trade or to avoid selling what they hold, it goes up.
        When the market is quiet, your USDC sits there and earns little. Between late October and the end of December
        2026 Kamino Lend&apos;s USDC rate was as low as 1.67% and as high as 20.31%.
      </p>
      <p>
        You take two risks here. The collateral can fall faster than it can be sold, and the pool can be so fully lent
        that you wait to get your money out.
      </p>
      <Pull>If nobody borrows, nobody pays you.</Pull>
      <p>
        A lending vault is the same thing with a manager in front. A curator spreads your USDC across several lending
        markets, and you hold shares in the result.
      </p>
    </>
  ),
  "off-chain": (
    <>
      <p>Some routes bring in income from outside crypto. You hold a token, and the work happens elsewhere.</p>
      <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">
        <li>Hastra PRIME earns from home equity loans. Homeowners pay the interest.</li>
        <li>OnRe ONyc earns from reinsurance. Insurers pay a premium to pass on part of their risk.</li>
        <li>Perena USD* earns partly on chain and partly from trading positions held at exchanges.</li>
      </ul>
      <p>
        These can pay more than staking and depend less on how busy Solana is. They ask for more trust. The loans, the
        insurance contracts and the exchange accounts sit where a blockchain can&apos;t show them, so you rely on a company
        and its reports. Borrowers can stop paying, and a large hurricane can cost a reinsurer a great deal. Some of
        these routes also aren&apos;t open to people in every country, so read their terms first.
      </p>
    </>
  ),
  rewards: (
    <>
      <p>
        Sometimes a protocol or a curator adds money on top of a rate to bring people in. There&apos;s nothing wrong with
        taking it. It does run out, and the rate goes back to what it was without it.
      </p>
      <p>
        When a vault on Hermes carries a reward like this, the route says how much of the APY it is and when it runs out
        at today&apos;s pace. Take the reward off the number and ask whether you&apos;d still want the route.
      </p>
    </>
  ),
  ask: (
    <>
      <Table
        head={["Who pays", "What it follows", "What can stop it"]}
        rows={[
          ["The network", "Solana's staking rewards", "Little, and slowly"],
          ["Borrowers", "How much is borrowed", "A quiet market, or a full one"],
          ["A business", "Its loans, premiums or trades", "Losses you can't see on chain"],
          ["A reward", "The budget behind it", "The budget running out"],
        ]}
      />
      <p>
        Before you deposit, finish this sentence: I&apos;m being paid by this person, for this. If you can&apos;t, keep reading
        before you sign anything.{" "}
        <Link href="/docs/routes" className={LINK}>
          Routes
        </Link>{" "}
        in the Docs goes through every kind, one by one.
      </p>
    </>
  ),
}
