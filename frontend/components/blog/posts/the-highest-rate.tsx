import Link from "next/link"

import { LINK } from "@/components/docs/docs-ui"
import { Pull } from "@/components/blog/prose"
import type { PostBody } from "@/components/blog/posts"

export const body: PostBody = {
  why: (
    <>
      <p>
        Rates on the same token tend to sit near each other. If one USDC market pays 4% and another pays 5%, people move
        and the gap closes. So when one sits at 15%, something is keeping others from taking it. It is usually one of
        these:
      </p>
      <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">
        <li>Nearly everything is borrowed. The market pays up because it&apos;s short of money, and you may have to wait to leave.</li>
        <li>People have just left. The same loans now rest on a smaller pool.</li>
        <li>Part of it is a reward with an end date.</li>
        <li>The risk is bigger, and people who looked closely want to be paid for it.</li>
        <li>It&apos;s small. One large deposit can bring a rate like that down, and it could be yours.</li>
      </ul>
    </>
  ),
  example: (
    <>
      <p>
        On 30 October 2026 Kamino Lend&apos;s USDC rate read 20.31%. The day before it was 4.41%. It was the highest daily
        reading of the ten routes we studied that quarter, and on a list sorted by APY it would have been at the top.
      </p>
      <p>
        What the list wouldn&apos;t have said is that 11% of the market&apos;s deposits had left that same day. By the next day the
        rate was 3.94%, lower than before it all started.
      </p>
      <Pull>It was the top rate for one day.</Pull>
      <p>
        At that rate, 1,000 USDC earns about 50 cents in a day. We went through every day like it in{" "}
        <Link href="/blog/when-deposits-leave" className={LINK}>
          When deposits leave, the rate goes up
        </Link>
        .
      </p>
    </>
  ),
  checks: (
    <>
      <p>
        <strong>1. Was it this high last week?</strong> Open the 30-day chart. A line that has sat at 7% for a month says
        more than a spike to 15%.
      </p>
      <p>
        <strong>2. What are deposits doing?</strong> Switch the same chart to Deposits. Rising or flat is fine. A sharp drop
        beside a sharp rise in the rate is the pattern to avoid.
      </p>
      <p>
        <strong>3. How much can leave right now?</strong> A lending route shows what is free to withdraw. If that is less
        than you plan to put in, assume you&apos;ll be waiting at some point.
      </p>
      <p>
        <strong>4. What does the Safety Score say?</strong> Under 60 is high risk, 60 to 79 is moderate, and 80 or more is
        low. If the top rate has a low score, open Why and read which part pulled it down.
      </p>
      <p>It takes a couple of minutes, and everything you need is on the route&apos;s page.</p>
    </>
  ),
  fine: (
    <>
      <p>
        High rates aren&apos;t always a trap. Demand to borrow can stay strong for weeks. A newer route can pay more while it
        builds a track record. You may simply decide that a risk is worth it for part of what you have.
      </p>
      <p>
        The point is to decide. Work out what the extra is paying you for, put in an amount you could leave there if the
        exit slowed down, and set an alert so you hear when something changes. Then the highest rate might well be the
        best one for you.
      </p>
      <p>
        This is also why Hermes opens on Top rated. The best APY always shows beside it, marked when it isn&apos;t top rated,
        so you can see what you&apos;d gain and what you&apos;d be accepting.
      </p>
    </>
  ),
}
