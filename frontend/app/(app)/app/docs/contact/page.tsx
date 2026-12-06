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
      </Section>

      <Section slug="contact" id="herald">
        <p>
          In the Telegram group, Herald, Hermes&apos;s bot, welcomes new members and removes scams. He also sends{" "}
          <Link href="/app/docs/alerts" className={LINK}>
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
