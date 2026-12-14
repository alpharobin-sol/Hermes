import Link from "next/link"

import { Callout, DocTitle, LINK, Out, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("cookies")

export default function Cookies() {
  return (
    <>
      <DocTitle slug="cookies">
        <p>Hermes uses cookies to remember your settings and, with your OK, to count visits. Here is each one, and why.</p>
      </DocTitle>

      <Section slug="cookies" id="cookies">
        <p>Hermes sets one cookie of its own, and a second while the app is in private beta.</p>
        <Table
          head={["Cookie", "What it does", "Kept for"]}
          rows={[
            ["hermes_consent", "Remembers your answer to the cookie banner, so Hermes asks once.", "12 months"],
            ["hermes_access", "Private beta only: keeps a pass Hermes signed when you entered your access code (never the code), so the app opens in this browser without asking again. Each code works in one browser. It goes away at launch.", "30 days"],
          ]}
        />
        <p>
          They go only to hermesagg.xyz. The requests your browser makes to the Hermes API, to Jupiter for swap quotes and
          to a Solana RPC to read your wallet carry no cookies.
        </p>
        <p>Your wallet runs its own code in your browser, under its own policy.</p>
      </Section>

      <Section slug="cookies" id="device">
        <p>
          Cookie rules treat your browser&apos;s storage like cookies. Hermes keeps these there, for things you set
          yourself. They stay on this device, and Hermes reads them only here.
        </p>
        <Table
          head={["What", "Why"]}
          rows={[
            ["Theme", "Night or Aurora, your pick in Settings."],
            ["Your wallet's name", "The wallet you connected (for example Phantom), so it reconnects when you come back. Never your keys."],
            ["Match answers", "So the app opens on your matches."],
            ["Getting started", "Which steps are done, and whether you closed the checklist."],
            ["Sidebar", "Whether the sidebar in Docs or the admin is folded to icons, and which of its groups are closed."],
            [
              "Alerts",
              "The routes this device watches or holds, and the codes Hermes knows your email or Telegram link by.",
            ],
            [
              "Visit id (with your OK)",
              "Only after Accept All: a random id for this visit, kept for the tab until you close it or leave it 30 minutes, so Hermes can tell one visit's steps apart. With it, a note that this tab already said your wallet connected, so a reload doesn't say it twice.",
            ],
            [
              "Alert worker",
              "In the app, a small script your browser keeps so it can show alerts while Hermes is closed. It only shows notifications, and nothing reaches it until you turn alerts on.",
            ],
          ]}
        />
        <p>
          These are needed for Hermes to work the way you set it, so they don&apos;t wait on the banner. For alerts,
          Hermes&apos;s server keeps what{" "}
          <Link href="/docs/alerts#privacy" className={LINK}>
            Alerts
          </Link>{" "}
          lists. Never your wallet.
        </p>
      </Section>

      <Section slug="cookies" id="analytics">
        <p>
          With your OK, Vercel Web Analytics counts visits: the page, the page that linked to it, the country and city, and the
          browser and device type. It sets no cookies of its own and stores nothing on your device. It tells visits apart
          by a code made from each request, dropped after 24 hours.
        </p>
        <p>
          Before a visit is counted, Hermes takes out of the address anything that could carry a code, such as the links in
          alert emails. <Out href="https://vercel.com/docs/analytics/privacy-policy">Vercel&apos;s analytics privacy page</Out>{" "}
          says more.
        </p>
        <p>
          With your OK, the app also sends Hermes what you do in it, with your wallet&apos;s address once you connect: the
          pages you open, the token, sort and route you pick, the amounts you type, the quotes you ask for. The{" "}
          <Link href="/docs/privacy#keeps" className={LINK}>
            Privacy policy
          </Link>{" "}
          lists each one and how long Hermes keeps it.
        </p>
        <Callout>
          <p>
            Deny All keeps analytics off. Nothing else on Hermes changes: the transactions Hermes builds for you are
            recorded either way, as the Privacy policy says.
          </p>
        </Callout>
      </Section>

      <Section slug="cookies" id="choice">
        <p>Hermes asks before analytics run. Deny All is one tap, like Accept All.</p>
        <Table
          head={["When", "What happens"]}
          rows={[
            [
              "Change your mind",
              "Cookie settings at the foot of every page opens your choices again. Settings has the same switch, under Analytics.",
            ],
            ["After 12 months", "Hermes asks again."],
            ["When this policy changes", "If Hermes starts collecting anything new, it asks again before it does."],
            [
              "Global Privacy Control",
              "If your browser sends it, Hermes takes it as a no and doesn't ask. You can still turn analytics on yourself.",
            ],
          ]}
        />
        <p>
          Clearing this site&apos;s cookies and data in your browser removes everything on this page from your device. For
          questions,{" "}
          <Link href="/docs/contact" className={LINK}>
            Contact
          </Link>{" "}
          lists where to ask.
        </p>
      </Section>
    </>
  )
}
