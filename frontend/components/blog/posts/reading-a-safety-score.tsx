import Link from "next/link"

import { LINK, Table } from "@/components/docs/docs-ui"
import { Pull } from "@/components/blog/prose"
import type { PostBody } from "@/components/blog/posts"

export const body: PostBody = {
  asks: (
    <>
      <p>Each question is one you&apos;d ask yourself if you had the time and the data:</p>
      <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">
        <li>
          <strong>How big is it?</strong> A large pool takes more to shake.
        </li>
        <li>
          <strong>How long has it run?</strong> A protocol that has held money for years has survived more attempts on it.
        </li>
        <li>
          <strong>Are people leaving?</strong> Others may know something before you do.
        </li>
        <li>
          <strong>Can I get out?</strong> For lending, how much is free to withdraw. For a staking token, what selling it
          really returns.
        </li>
        <li>
          <strong>Is it backed?</strong> Whether what sits behind a token covers what its holders are owed.
        </li>
        <li>
          <strong>Has anything gone wrong?</strong> Past hacks, and signs of trouble on chain right now.
        </li>
      </ul>
      <p>The answers make one number, so you can compare a staking token with a lending market at a glance.</p>
      <Table
        head={["Score", "What it means"]}
        rows={[
          ["80 or more", "Low risk. The route can be Top rated."],
          ["60 to 79", "Moderate risk."],
          ["Under 60", "High risk. Read what can go wrong first."],
          ["Not scored", "There isn't enough history yet."],
        ]}
      />
    </>
  ),
  moves: (
    <>
      <p>
        The score is worked out from live data, so it changes when the route does. If a large part of a market&apos;s deposits
        leaves, the score falls with it. When things settle, it can come back.
      </p>
      <p>
        On 31 December 2026 Jupiter Lend&apos;s USDC market held 35% less than the day before, and its Safety Score was as low
        as 16. The market was still open and paying. The score was telling you that something large had just happened, and
        to look before you deposit.
      </p>
      <Pull>A falling score is a reason to look. It isn&apos;t a verdict.</Pull>
      <p>
        So read the score together with its history. One that has held above 80 for two months says something that one
        good reading can&apos;t.
      </p>
    </>
  ),
  cant: (
    <>
      <p>Some things don&apos;t show in the data until they happen, and no score will warn you of them:</p>
      <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">
        <li>A bug in a program that nobody has found yet.</li>
        <li>A sudden attack.</li>
        <li>A token that loses its price within minutes.</li>
        <li>Anything a company does off chain and doesn&apos;t report.</li>
      </ul>
      <p>
        A score of 95 doesn&apos;t rule any of these out. It means the things that can be measured look good. This is why we
        say low risk and never say safe.
      </p>
    </>
  ),
  use: (
    <>
      <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">
        <li>Start with the score, then look at the rate. It&apos;s much harder to do it the other way round.</li>
        <li>Open Why. Two routes can both score 70, one because it&apos;s new and the other because money is hard to get out.</li>
        <li>Spread a larger amount over two or three routes, so one surprise doesn&apos;t reach all of it.</li>
        <li>Turn on alerts for what you hold, and you&apos;ll hear when a score falls.</li>
      </ul>
      <p>
        The full explanation is in the Docs under{" "}
        <Link href="/docs/safety-score" className={LINK}>
          Safety Score
        </Link>
        , and{" "}
        <Link href="/blog/what-can-go-wrong" className={LINK}>
          What can go wrong
        </Link>{" "}
        covers the risks it can&apos;t measure.
      </p>
    </>
  ),
}
