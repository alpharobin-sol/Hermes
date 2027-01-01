import Link from "next/link"

import { LINK } from "@/components/docs/docs-ui"
import { Pull } from "@/components/blog/prose"
import type { PostBody } from "@/components/blog/posts"

export const body: PostBody = {
  price: (
    <>
      <p>
        <strong>What it looks like.</strong> Your staking token is backed by 1.20 SOL and the market pays 1.17. It can happen
        when many people sell at once.
      </p>
      <p>
        <strong>What helps.</strong> Time. The SOL is still in the pool, and you only take the loss if you sell. Don&apos;t put in
        money you may need on a particular day. Hermes shows what selling returns against the token&apos;s value before you
        sign.
      </p>
    </>
  ),
  wait: (
    <>
      <p>
        <strong>What it looks like.</strong> You press Withdraw on a lending market and only part of your money can leave.
        The rest is out on loan. It comes free as borrowers repay or as others deposit, and the rate rises in the
        meantime to bring that about.
      </p>
      <p>
        <strong>What helps.</strong> Look at how much can leave before you deposit, and compare it with your own amount. A
        market with 95% or more borrowed is never marked low risk on Hermes, whatever its score.
      </p>
    </>
  ),
  bug: (
    <>
      <p>
        <strong>What it looks like.</strong> Nothing, until it&apos;s used. Every protocol is a program, and a mistake in one can
        let someone take what others put in. Audits and years in use make it less likely. They don&apos;t make it impossible.
      </p>
      <p>
        <strong>What helps.</strong> Spreading. No score can see this ahead of time, so the protection is never having
        everything in one place.
      </p>
      <Pull>You can&apos;t see this one coming. You can decide how much it reaches.</Pull>
    </>
  ),
  "wrong-price": (
    <>
      <p>
        <strong>What it looks like.</strong> A protocol counts a token at a price the market wouldn&apos;t pay, and someone uses
        the difference. On 11 December 2026 Hylo lost 9.86M hyUSD this way, after two prices it used for the same token
        had drifted 13% apart.
      </p>
      <p>
        <strong>What helps.</strong> Knowing what stands behind your loan. A lending route on Hermes lists the collateral
        behind its loans. If you don&apos;t recognise half of it, take that as information.
      </p>
    </>
  ),
  hack: (
    <>
      <p>
        <strong>What it looks like.</strong> The program is fine and the team&apos;s keys are stolen, or its website is swapped for
        a copy that asks you to sign something else.
      </p>
      <p>
        <strong>What helps.</strong> Read what your wallet shows you before you approve, and type addresses you know rather
        than following links in messages. Never give anyone your recovery phrase, whoever they say they are. Past
        incidents count against a route&apos;s Safety Score.
      </p>
    </>
  ),
  rate: (
    <>
      <p>
        <strong>What it looks like.</strong> You came for 9% and a week later it&apos;s 4%. Nothing broke. Lending rates do this:{" "}
        <Link href="/blog/how-long-a-yield-lasts" className={LINK}>
          in our readings about half of them had moved more than half a point after a week
        </Link>
        .
      </p>
      <p>
        <strong>What helps.</strong> Plan on the middle of the 30-day chart, and set an alert for a drop so you don&apos;t have to
        keep checking.
      </p>
    </>
  ),
  habits: (
    <>
      <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">
        <li>Deposit an amount you could leave alone for a few weeks if you had to.</li>
        <li>Use two or three routes that don&apos;t depend on the same protocol.</li>
        <li>Turn on alerts for what you hold.</li>
        <li>Make a small deposit and a small withdrawal first, so you know the way out before you need it.</li>
      </ul>
      <p>
        If a protocol does report a problem, Hermes can stop new deposits into it at once. Withdrawals never stop on our
        side: your position stays in your own wallet&apos;s name, and Withdraw in Portfolio keeps working. The Docs keep the{" "}
        <Link href="/docs/risks" className={LINK}>
          full list of risks
        </Link>
        , and each route&apos;s page says what can go wrong with that one.
      </p>
    </>
  ),
}
