import Link from "next/link"

import { Callout, DocTitle, LINK, Section, Steps, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("quick-start")

export default function QuickStart() {
  return (
    <>
      <DocTitle slug="quick-start">
        <p>Pick a route, type an amount and sign the deposit in your own wallet.</p>
      </DocTitle>

      <Section slug="quick-start" id="steps">
        <Steps
          items={[
            <p key="token">Pick a token: SOL, USDC or JupUSD.</p>,
            <p key="route">
              Pick a route. Top rated shows routes with a Safety Score of 80 or more, plus the token&apos;s best APY (or best
              quote once you type an amount) when that route isn&apos;t top rated, with a line under the list saying so.
              Switch to All routes to see the rest,
              or sort by{" "}
              <Link href="/docs/match" className={LINK}>
                Match
              </Link>{" "}
              to answer three questions and see the routes that fit you.
            </p>,
            <p key="amount">
              Type an amount. Every route{" "}
              <Link href="/docs/quotes" className={LINK}>
                quotes it live
              </Link>
              , and the best quote is marked.
            </p>,
            <p key="sign">Review the deposit and sign it in your wallet.</p>,
          ]}
        />
        <Callout tone="warning">
          <p>Hermes is in beta on mainnet. Deposits use real funds, so start small.</p>
        </Callout>
        <p>
          <Link href="/app" className={LINK}>
            Launch app ↗
          </Link>
        </p>
      </Section>

      <Section slug="quick-start" id="getting-started">
        <p>
          The first time you open the app, Getting started walks you through four steps: connect your wallet, learn the
          Safety Score with a short tour of the page, make a small deposit and turn on alerts.
        </p>
        <p>
          Each step shows about how long it takes on your device and ticks itself once you have done it. Close it for now
          or hide it for good. Settings brings it back.
        </p>
      </Section>
    </>
  )
}
