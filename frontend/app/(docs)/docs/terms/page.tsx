import Link from "next/link"

import { Callout, DocTitle, LINK, List, Section, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("terms")

// The date these terms last changed. Change it with the words, and say so on X and in Telegram when a change matters.
const UPDATED = "30 December 2026"

export default function Terms() {
  return (
    <>
      <DocTitle slug="terms">
        <p>
          These terms cover hermesagg.xyz, the Hermes app on the web and on phones, its API, alerts and Tala. By using
          Hermes you agree to them. Last updated {UPDATED}.
        </p>
      </DocTitle>

      <Section slug="terms" id="what">
        <p>
          Hermes shows live yields from Solana protocols side by side, rates each route with a Safety Score, and builds
          the deposit for the route you pick. You sign it in your own wallet.
        </p>
        <List>
          <li>Hermes never holds your funds or your keys. No Hermes vault or program holds money today.</li>
          <li>Hermes doesn&apos;t run the protocols. It routes to them, and it isn&apos;t partnered with them.</li>
          <li>Hermes isn&apos;t a bank, a broker, an exchange or an adviser.</li>
        </List>
      </Section>

      <Section slug="terms" id="contact">
        <p>
          To reach Hermes about these terms, email{" "}
          <a href="mailto:team@hermesagg.xyz" className={LINK}>
            team@hermesagg.xyz
          </a>
          .
        </p>
      </Section>

      <Section slug="terms" id="who">
        <List>
          <li>You must be 18 or older, and old enough where you live to agree to these terms.</li>
          <li>
            You may not use Hermes if you are on a sanctions list, or where using it, or the protocols it routes to, is
            against the law.
          </li>
          <li>
            You are responsible for knowing and following the laws that apply to you, taxes included. Some protocols set
            their own limits on who may use them, and those apply to you too. OnRe&apos;s terms, for example, don&apos;t
            allow people in the United States, Canada, the UK, the EU and EEA, Nigeria and many other countries to use ONyc,
            and give ONyc bought outside OnRe&apos;s app no right to redeem with OnRe; Perena&apos;s app isn&apos;t available in the
            United States and a number of other countries (see Routes in the Docs).
          </li>
        </List>
      </Section>

      <Section slug="terms" id="beta">
        <p>
          Hermes is in beta on Solana mainnet. Deposits use real funds, so start small. Some routes have a
          cap per deposit:{" "}
          <Link href="/docs/fees#caps" className={LINK}>
            Fees and limits
          </Link>{" "}
          lists today&apos;s limits.
        </p>
        <p>
          Features change. Hermes may pause deposits, a route or the whole app at any time, for example while a source is
          down. Withdrawals from Portfolio stay open while Hermes runs.
        </p>
      </Section>

      <Section slug="terms" id="wallet">
        <List>
          <li>Your keys stay in your wallet. Hermes never asks for your seed phrase or private key, and no one from Hermes will.</li>
          <li>
            Hermes builds each transaction and simulates it before you sign. Your wallet shows it to you. Read what the
            dialog and your wallet show before you approve.
          </li>
          <li>
            Once you sign and the network confirms it, a transaction is final. Hermes can&apos;t reverse it, cancel it or
            get funds back.
          </li>
          <li>You are responsible for your wallet, your device and everything you sign.</li>
        </List>
      </Section>

      <Section slug="terms" id="protocols">
        <p>
          Your deposit goes into a protocol run by others, such as Jito, Marinade, Kamino, Jupiter, Project 0 or Sanctum.
          Its programs and its own terms apply to your position. Hermes doesn&apos;t control them and can&apos;t undo what
          they do.
        </p>
        <p>
          Your position lives in the protocol, not with Hermes, so you can also reach it in the protocol&apos;s own app.
          Hermes may stop listing a route at any time. Your position stays where it is.
        </p>
      </Section>

      <Section slug="terms" id="information">
        <p>
          Rates, the Safety Score, Top rated, Best quote, Match and alerts are information from live data. They are not
          financial, investment, legal or tax advice, and not a recommendation for you.
        </p>
        <List>
          <li>An APY is today&apos;s rate, and it changes. Best APY means the highest current APY among the routes shown.</li>
          <li>Hermes doesn&apos;t promise any return.</li>
          <li>
            The Safety Score measures what live data can show. It doesn&apos;t cover program bugs or a sudden depeg.{" "}
            <Link href="/docs/safety-score" className={LINK}>
              Safety Score
            </Link>{" "}
            explains each part.
          </li>
          <li>Sources can be wrong or late. Hermes shows where each number comes from so you can check it.</li>
          <li>
            Market prices, price history, pools and holder counts come from Pyth, Jupiter and GeckoTerminal and from Hermes's own reads of the chain. They
            bear no responsibility for any financial decision you make with them.
          </li>
        </List>
      </Section>

      <Section slug="terms" id="risks">
        <p>Every route can lose money. You may lose some or all of what you deposit.</p>
        <List>
          <li>A staking token can trade below its value.</li>
          <li>A program can have a bug or be hacked.</li>
          <li>A lending reserve can be fully borrowed, so a withdrawal waits.</li>
          <li>Rates can fall, and prices in dollars move.</li>
        </List>
        <p>
          <Link href="/docs/risks" className={LINK}>
            What can go wrong
          </Link>{" "}
          has more.
        </p>
      </Section>

      <Section slug="terms" id="fees">
        <p>
          Hermes charges no fee today. You pay Solana&apos;s network fees, any one-time account rent a protocol needs, and
          what the protocol itself takes, such as a vault&apos;s share of the interest or a swap&apos;s price impact. The
          deposit dialog shows these before you sign.
        </p>
        <p>
          If Hermes ever charges a fee or receives a referral reward, it will say so in Docs and on the route in the
          deposit dialog, before you sign.
        </p>
      </Section>

      <Section slug="terms" id="fair-use">
        <List>
          <li>Don&apos;t attack, overload or probe Hermes, or try to get around its limits.</li>
          <li>Don&apos;t use Hermes to break the law, move stolen funds or evade sanctions.</li>
          <li>Don&apos;t pretend to be Hermes, its team or Tala.</li>
          <li>In the Telegram group, Tala removes scams and spam, and may mute or ban.</li>
        </List>
      </Section>

      <Section slug="terms" id="brand">
        <p>
          The Hermes name, logo and site are Hermes&apos;s.{" "}
          <Link href="/brand" className={LINK}>
            Brand
          </Link>{" "}
          says how you may use the name and logo. The code is public to read, under the LICENSE file in the repository.
          Protocol names and logos belong to their owners and appear only to name their routes.
        </p>
      </Section>

      <Section slug="terms" id="liability">
        <p>
          Hermes is provided as it is, while it is available. As far as the law allows, Hermes makes no promise that it
          is free of errors, that a rate, score or quote is right, or that a transaction will do what you expect.
        </p>
        <p>
          As far as the law allows, Hermes is not liable for any loss of funds, profit or data that comes from using
          Hermes, from a protocol, wallet, network or other service, or from a transaction you sign.
        </p>
        <Callout>
          <p>Where the law doesn&apos;t allow these limits, they apply as far as it does. Nothing here takes away rights the law says you can&apos;t give up.</p>
        </Callout>
      </Section>

      <Section slug="terms" id="app-stores">
        <p>
          Hermes for Android is the Hermes app for Android phones and the Solana Seeker. You may get it from the Solana
          dApp Store or from the releases of Hermes&apos;s hermes-android repository on GitHub. These terms are its end user license.
        </p>
        <List>
          <li>
            These terms are between you and Hermes. Solana Mobile, Inc. and its affiliates, who run the Solana dApp
            Store, are not a party to them, and have no responsibility or liability to you for Hermes for Android.
          </li>
          <li>
            As far as the law allows, Solana Mobile makes no promise about Hermes for Android and is not liable for any
            loss of any kind that comes from it. The limits under No promises, limited liability apply to Solana Mobile
            as they apply to Hermes.
          </li>
          <li>Questions or complaints about the app come to Hermes, not to Solana Mobile.</li>
        </List>
      </Section>

      <Section slug="terms" id="changes">
        <p>
          Hermes may change these terms. The date at the top says when they last changed. When a change matters, Hermes
          will say so on X and in Telegram before it takes effect. Using Hermes after that means you accept the new terms.
        </p>
        <p>
          You can stop using Hermes at any time. Hermes may change or stop any part of itself. For questions about these
          terms,{" "}
          <Link href="/docs/contact" className={LINK}>
            Contact
          </Link>{" "}
          lists where to ask. The{" "}
          <Link href="/docs/privacy" className={LINK}>
            Privacy policy
          </Link>{" "}
          says what Hermes keeps.
        </p>
      </Section>
    </>
  )
}
