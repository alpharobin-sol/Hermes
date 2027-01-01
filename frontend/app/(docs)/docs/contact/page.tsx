import Link from "next/link"

import { Callout, DocTitle, LINK, Out, Section, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("contact")

export default function Contact() {
  return (
    <>
      <DocTitle slug="contact">
        <p>Questions, or a route you want added? Here is where to find Hermes.</p>
      </DocTitle>

      <Section slug="contact" id="channels">
        <p>
          Find Hermes on <Out href="https://x.com/Hermes_agg">X</Out> or{" "}
          <Out href="https://t.me/+I2pSaIdIykgwMDQ0">Telegram</Out>.
        </p>
        <p>
          Email{" "}
          <a href="mailto:team@hermesagg.xyz" className={LINK}>
            team@hermesagg.xyz
          </a>{" "}
          for partnerships, questions about your data or anything that shouldn&apos;t go in a public chat.
        </p>
      </Section>

      <Section slug="contact" id="security">
        <p>
          Found a security bug in the site, the app or the API? Email{" "}
          <a href="mailto:team@hermesagg.xyz?subject=Security" className={LINK}>
            team@hermesagg.xyz
          </a>{" "}
          with &quot;Security&quot; in the subject. Say what you found, how to reproduce it and what it could put at risk.
        </p>
        <p>
          Please keep it private until it is fixed, and test only with your own wallet. Never send a seed phrase or a private
          key. Hermes has no paid bug bounty today.
        </p>
      </Section>

      <Section slug="contact" id="tala">
        <p>
          In the Telegram group, Tala, Hermes&apos;s bot, welcomes new members, removes scams, posts the token&apos;s buys and answers requests for links: send /links for every Hermes link, or /app, /docs, /api, /routes or /x for one. Tala also sends{" "}
          <Link href="/docs/alerts" className={LINK}>
            alerts
          </Link>{" "}
          to anyone who links Telegram in Settings, and messages only them.
        </p>
        <Callout tone="warning">
          <p>Admins never DM first. No one from Hermes will ever ask for your seed phrase or private key.</p>
        </Callout>
      </Section>
    </>
  )
}
