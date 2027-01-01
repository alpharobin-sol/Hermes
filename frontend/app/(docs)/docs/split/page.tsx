import { Callout, DocTitle, List, Section, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("split")

export default function SplitDocs() {
  return (
    <>
      <DocTitle slug="split">
        <p>Spread one deposit evenly across the routes with the highest Safety Scores for a token.</p>
      </DocTitle>

      <Section slug="split" id="how">
        <p>
          Turn on Split, the toggle beside the amount (over the deposit card on phones). Hermes spreads the amount evenly
          across the two or three routes with the highest Safety Scores for that token, in the order the app
          shows them.
        </p>
        <p>
          Each part is an ordinary deposit: Hermes builds and simulates every one, your wallet signs them all in one
          approval, and they are sent one after another.
        </p>
      </Section>

      <Section slug="split" id="good-to-know">
        <List>
          <li>Each part shows in Portfolio like any deposit, with Withdraw, Reroute and alerts for your positions.</li>
          <li>A split uses top rated routes when the token has two or more. When it has fewer, it uses the best-scoring routes with a Safety Score of 60 or more and no high risk, and the card says so. The toggle shows where there are two such routes.</li>
          <li>Where a route has a deposit cap, the whole split stays within it. Each part pays its own network fee.</li>
          <li>
            If a part doesn&apos;t land, its share stays in your wallet. Try it again from the same dialog, or deposit it into
            one route.
          </li>
        </List>
        <Callout tone="warning">
          <p>Spreading a deposit means one route&apos;s bad day reaches part of it, not all. It doesn&apos;t remove any route&apos;s risk.</p>
        </Callout>
      </Section>
    </>
  )
}
