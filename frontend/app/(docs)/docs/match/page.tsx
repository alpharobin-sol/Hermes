import Link from "next/link"

import { Callout, DocTitle, LINK, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("match")

export default function Match() {
  return (
    <>
      <DocTitle slug="match">
        <p>
          Pick Help me choose above the routes and answer three questions. Hermes shows only the routes that fit,
          best first.
        </p>
      </DocTitle>

      <Section slug="match" id="questions">
        <Table
          head={["Question", "What the answers do"]}
          rows={[
            [
              "How much risk?",
              "Low shows top rated routes only (Route score 80 or more). Moderate adds routes scoring 60 or more. Any shows every route, scored or not.",
            ],
            ["How long will you leave it?", "1 month, 6 months or 1 year. The same lengths as the quotes."],
            [
              "When might you need it back?",
              "Any day leaves out lending reserves with 95% or more borrowed or held back, where a withdrawal may have to wait. It can wait keeps them.",
            ],
          ]}
        />
        <p>
          Your answers stay on this device, and the list keeps them until you change them. A link to{" "}
          <Link href="/app?sort=match" className={LINK}>
            Compare with Help me choose
          </Link>{" "}
          opens the list ranked by your saved answers, or asks the three questions if there are none yet.
        </p>
      </Section>

      <Section slug="match" id="ranking">
        <p>
          The routes that fit are ranked by what each leaves after your time at today&apos;s APY, with the exit cost taken
          off. Over a month, a staking token&apos;s exit cost can outweigh its higher APY, so lending often comes first. Over
          a year, the higher APY usually wins.
        </p>
        <p>
          Best match marks the top route. Once you type an amount, Best after costs marks the route that leaves you the most for
          that amount, the entry cost counted too.
        </p>
        <Callout tone="warning">
          <p>A match is today&apos;s picture from today&apos;s rates. Rates move, and it is not a promise of returns.</p>
        </Callout>
      </Section>
    </>
  )
}
