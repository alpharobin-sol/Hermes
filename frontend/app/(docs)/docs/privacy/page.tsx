import Link from "next/link"

import { C, Callout, DocTitle, LINK, List, Out, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("privacy")

// The date this policy last changed. If Hermes starts collecting anything new, change this page first, and bump
// CONSENT_VERSION in lib/consent.ts when it touches the cookie banner's answer.
const UPDATED = "2 January 2027"

export default function Privacy() {
  return (
    <>
      <DocTitle slug="privacy">
        <p>
          What Hermes keeps about you, why, and for how long. It covers hermesagg.xyz, the Hermes app on the web and on
          phones, its API, alerts and Tala. Last updated {UPDATED}.
        </p>
      </DocTitle>

      <Section slug="privacy" id="short">
        <List>
          <li>
            Hermes has no accounts. It never asks for your name, your keys or your seed phrase. A developer who buys an
            API key gives an app name, and may give an email address.
          </li>
          <li>
            Hermes keeps your wallet&apos;s public address with each transaction it builds for you, and what the chain
            says happened to it. Portfolio&apos;s History reads the connected wallet&apos;s transactions from the chain, which
            Solana shows anyone, and marks the ones Hermes built. One visitor can look up only 5
            wallets an hour; to count that, Hermes keeps a hash of your IP address in memory for an hour, never on
            disk.
          </li>
          <li>
            Hermes also keeps what you do in the app with your wallet&apos;s address: the routes and tokens you look
            at, the amounts you type, the quotes you ask for. On the website only if you accept analytics. In the
            Android app until you turn Analytics off in its Settings, and there an amount you type only as its band
            (1, 10, 100 and so on), never the number itself.
          </li>
          <li>
            The rest is for the alerts you turn on, and counts of deposits per route and of how many wallets use Hermes,
            which name no wallet.
          </li>
          <li>
            A protocol Hermes routes to can read counts and amounts of the transactions Hermes built into it. Wallet
            addresses only where Hermes has turned that on for the protocol.
          </li>
          <li>Hermes doesn&apos;t sell data, show ads or follow you across other sites.</li>
        </List>
      </Section>

      <Section slug="privacy" id="keeps">
        <p>About you, Hermes&apos;s database holds only this.</p>
        <Table
          head={["What", "Why", "Kept until"]}
          rows={[
            [
              "Notification address",
              "This device's address and keys from your browser's push service, to send alerts here",
              "You turn alerts off, or your browser drops them",
            ],
            [
              "Email address",
              "To send email alerts",
              "You stop them, from the link in any alert email or in Settings. An address never confirmed goes after a day",
            ],
            [
              "Telegram chat id",
              "So Tala can send your alerts",
              "You send /stop, press Unlink in Settings, or block Tala. A link never opened goes after a day",
            ],
            [
              "Routes you watch or hold",
              "To know which alerts to send. Only the routes, never your wallet",
              "The alerts they belong to stop",
            ],
            [
              "Alerts sent",
              "Which device, address or chat got which alert, so the same one goes out at most once a day",
              "30 days",
            ],
            [
              "Your wallet address",
              "Your wallet's public address on Solana, with when Hermes first and last saw it, once Hermes builds a transaction for it, or once you connect it in the app while analytics is on (after Accept All on the website, unless you turn it off in the Android app). It isn't tied to a name, an email or a person",
              "400 days after it was last active, and as long as a transaction for it is kept",
            ],
            [
              "Your transactions",
              "Each transaction Hermes builds for your wallet: the route, the kind (deposit, withdrawal, Reroute, a claim link's gift or claim), the amount asked for and its dollar value at Jupiter's price then, what Hermes's choice of route saved against the next best route it checked (for a deposit, a withdrawal or a Reroute), the signature your browser or the Android app reports, whether the website or the Android app asked for it, and what the chain shows (whether it landed and was finalized, the time, the fee, and what moved in and out of your wallet). When one never lands, where it stopped and why: you declined it, your wallet app failed to sign or send it, or the network refused it, with the reason given (addresses and amounts taken out), your wallet app's name and the kind of screen. Hermes's team can also read, for a wallet in these records, what it holds in each route right now, from the chain as Portfolio reads it; that read isn't stored. Kept for every wallet, with or without analytics, as Hermes's record of what it routed. Those that reached the chain show in Portfolio's History for the wallet's address, with only what Solana already shows publicly",
              "2 years",
            ],
            [
              "What you do in the app",
              "On the website only after Accept All, in the Android app until you turn Analytics off in its Settings: where your visit came from (the site that linked you, its domain alone, any ref and UTM tags in the link, and the page you landed on, without anything after ? or #), the app pages you open, the token, sort, view and route you pick, the amounts you type (from the Android app only as their band: 0.1, 1, 10, 100 and so on), your Match answers, opening a route's details, the quotes you ask for and the dialogs you close, the alerts you turn on, and your wallet connecting or disconnecting (with your wallet app's name on the website). Each comes with a random id for the visit and, once you connect, your wallet's address. Never a balance, a key or anything else you type",
              "400 days",
            ],
            [
              "Pipeline counts",
              "How many app events and transactions Hermes received, refused and checked each day, and why any were refused. They name no wallet",
              "90 days",
            ],
            [
              "Usage counts",
              "Deposits, withdrawals and Reroutes per day, route and token, with amounts, to see how Hermes is used. They name no wallet",
              "Kept",
            ],
            [
              "Wallet counts",
              "How many different wallets used Hermes each day, and how many connected, built, deposited, withdrew or rerouted, with how often. Each wallet goes through a keyed hash into a count that keeps no wallet or hash and can't give one back",
              "400 days. A running total since counting began is kept",
            ],
            [
              "Android app installs",
              "From version 1.0.3, a keyed hash of the random id the app makes the first time it opens, with its version and when it first and last opened, to count installs. It isn't tied to your wallet, your name or anything you do in the app, and uninstalling the app ends the id. Turn Analytics off in the app's Settings and later opens aren't counted",
              "400 days after the app last opened",
            ],
            [
              "Android phones per day",
              "How many different phones used the Android app each day. Each phone's IP address and client go through a keyed hash into a count that keeps no IP or hash and can't give one back",
              "400 days. A running total since counting began is kept",
            ],
            [
              "Transaction fingerprints",
              "A hash of each transaction Hermes builds (its programs and instructions) and the quote of the swap in it, then a hash of its signature, to count it once when it lands on chain",
              "2 hours if it never lands. The signature hash, a week",
            ],
            [
              "Swap fills",
              "How far each swap Hermes built landed from its quote, and how your browser sent it (Jito, the network or your wallet), counted per day, pair, size and venue. They name no wallet or transaction",
              "90 days",
            ],
            [
              "Swap landings",
              "Whether each swap Hermes built landed, how it was sent, the fee levels it was built at, and how many seconds it took from the send to your browser seeing it land, counted per day. Your browser reports the seconds with the signature. They name no wallet or transaction",
              "90 days",
            ],
            [
              "How sends went",
              "For each transaction Hermes built, how each step went in your browser or the Android app (signed, refused by the network's test run, taken by Jito, sent by your wallet, landed or not), the reason given with addresses and amounts taken out, whether it was the website or the Android app, how it was sent, your wallet app's name (such as Phantom) and the kind of screen (a phone, a phone in desktop mode, a tablet or a computer), counted per day. Which steps of a build were reported is kept with the build until it is counted. They name no wallet or transaction",
              "90 days",
            ],
            [
              "Public API keys",
              "For teams that use the public API: the app's or team's name, the key's limit, a hash of the key (never the key) and when it was last used. A key made on the API page's free form, before it closed on 18 December 2026, also keeps the email address that got its code and the app's website if one was given. Free keys are no longer made there",
              "Until the key is revoked, then kept as revoked. The email address and website go 90 days after it is revoked",
            ],
            [
              "API key payments",
              "For each paid key bought or renewed: the app's name, an email address if you give one, the amount and what it was paid in (USDC or $HERMES), the payment's reference, and once it lands the transaction's signature and the wallet that paid, which the chain shows to anyone. The key itself is kept only as a hash",
              "An order never paid goes after a day. A paid one is kept 2 years, as a record of the payment",
            ],
            [
              "Pay per call (x402)",
              "Calls paid with x402 are counted per day and endpoint like any other call, as paid calls. Hermes keeps no wallet, payment or signature for them",
              "90 days",
            ],
            [
              "Public API calls",
              "Calls per day, key and endpoint (or MCP tool), to see how the API is used. With each count, where the calls came from: the domain of the website that made them or shows a badge (such as example.com, never the page's full address), the kind of client (a browser, curl, Python, an AI agent), the name an AI agent gives itself when it connects, or Hermes's own pages. No IP, no query or tool arguments, no answer",
              "90 days",
            ],
            [
              "Public API callers",
              "How many different callers used the API each day, in all and by where they came from. Each caller's IP address and client go through a keyed hash into a count that keeps no IP or hash and can't give one back",
              "90 days",
            ],
            [
              "Webhooks",
              "A team's webhook address, the events and routes it follows, its signing secret (encrypted), its last answer and which events it was sent",
              "Until the team deletes it. Sent events, 30 days",
            ],
            [
              "Partner keys",
              "For a protocol Hermes routes to: its name, its protocols, whether wallet-level detail is on, and for each key its limit, a hash of the key (never the key) and when it was last used",
              "Until Hermes removes the partner. A revoked key is kept as revoked",
            ],
            [
              "Partner API calls and exports",
              "Calls per day, key and endpoint, and each CSV a partner downloaded with its filters and row count. No IP and no answer",
              "Calls 400 days, exports 2 years",
            ],
          ]}
        />
        <p>
          The rate history Hermes records every 10 minutes, its record of each route&apos;s market terms and their changes,
          the swap depth it quotes every 30 minutes, which chains of steps fit one transaction, its uptime record (a
          mark every 5 minutes the API runs, with how many routes had a live rate, kept 90 days) and its watch&apos;s
          record (each sign it saw on a route, on a staking token anywhere on Solana or in a protocol&apos;s program code,
          the reading against its normal, and whether it paused deposits, kept 90 days) are about routes, tokens,
          protocols and Hermes itself, not people. So are the records behind the Solana activity page: the addresses of
          the pools it tracks with their DEX and tokens, and a log of each read from the market data sources and the chain (what was asked
          for, what came back and any error, kept 30 days). The market figures themselves are kept in memory only.
        </p>
        <p>
          The Solana activity page and each route&apos;s globe place validators&apos; stake in a country from the public
          network address each validator announces on Solana. Those addresses are read in memory and never stored. Hermes
          never places you, your IP address or your wallet on a map, and the globe reads nothing about where you are.
        </p>
      </Section>

      <Section slug="privacy" id="passes">
        <p>
          Some requests carry your wallet address, because the answer depends on it. Hermes uses it for that request and
          doesn&apos;t store it, except for the transactions it builds, recorded as above. It also adds it to the
          day&apos;s wallet count above, which keeps no wallet.
        </p>
        <Table
          head={["Request", "What happens", "Held"]}
          rows={[
            ["Portfolio", "Reads what your wallet holds in each route", "In memory for a minute, so a refresh doesn't read the chain again"],
            ["Wallet name", "Looks up your wallet's SNS or AllDomains name", "In memory for an hour"],
            [
              "SOL kept back",
              "Checks which accounts a deposit would open that your wallet already holds, so Max keeps back no rent for them",
              "In memory for 15 seconds",
            ],
            [
              "Deposits and withdrawals",
              "Builds each deposit, withdrawal or Reroute for your wallet to sign",
              "Recorded with your wallet's address as a transaction (above)",
            ],
            [
              "Your IP address",
              "Counts requests to stop floods, caps email sign-ups, and goes into the day's counts of API callers and Android phones (above), which keep no IP",
              "In memory only, never saved to the database",
            ],
            [
              "An AI agent's name",
              "When an agent connects to the MCP server, the name it gives (such as Claude or Cursor) is held under a keyed hash of its IP address and client, so its later calls count under that name",
              "In memory for an hour",
            ],
          ]}
        />
      </Section>

      <Section slug="privacy" id="logs">
        <p>
          The API logs each request&apos;s method and path, with wallet addresses and codes taken out, and no IP address.
          When a request fails, the log can name the wallet it was for, so the fault can be fixed. Cloudflare, which runs the
          API and serves the site, keeps its own request logs under its policy.
        </p>
      </Section>

      <Section slug="privacy" id="device">
        <p>
          Hermes keeps your settings in your browser: the theme, your wallet&apos;s name, Match answers, Getting started,
          how the sidebar is folded and alerts. With your OK, Cloudflare
          Web Analytics counts visits, and the app sends Hermes what you do in it (above), with a random id for the visit
          kept in your browser until you close the tab. The{" "}
          <Link href="/docs/cookies" className={LINK}>
            Cookie policy
          </Link>{" "}
          lists each one and how to change your answer.
        </p>
        <p>
          The claim links you make (Claim links in Docs) are kept in your browser only, each with its key, so you can copy
          one again or take it back. The key sits after the # in the link, which browsers never send to a server, and
          Hermes never receives it: only the link wallet&apos;s public address. The claim page wipes the key from the
          address bar once it has read it. Hermes records the gift under your wallet and the claim under the wallet that
          claims it, like any transaction it builds, and the chain shows your wallet sending to the link wallet.
        </p>
        <p>
          The Hermes app for Android keeps the routes you follow, today&apos;s alerts, your Match answers and how far
          Getting started got on the phone. About every 15 minutes it reads Hermes&apos;s public route data and notifies
          you from the phone itself, so for the phone&apos;s own notifications no push service and no server holds your
          list. With email or Telegram alerts on, the app sends the address or the Telegram link and the routes you
          follow or hold, as the site does, and Hermes keeps and deletes them the same way. When you connect a wallet, the app sends its address to Hermes to read what it
          holds and to build the deposits and withdrawals you ask for, the same reads and builds as the site. Hermes keeps it
          with the transactions it builds for it and, while Analytics is on, with what you do in the app (below), as the site does. The phone keeps the address while the wallet is connected, so the home screen widget
          can show your positions, and sends it to Hermes for that read about every 30 minutes. Disconnect forgets it.
          For each transaction it builds, the app reports how the send went (sent by your wallet, landed or not, and the
          reason given) and whether the screen is a phone or a tablet: the same counts as the site&apos;s, with no wallet
          app name, address or transaction.
        </p>
        <p>
          The Android app also sends Hermes what you do in it, the same events as the website (above), with your
          wallet&apos;s address once you connect: the screens you open, the token, sort, view and route you pick, the
          amounts you type, your Match answers, the quotes you ask for and the review screens you leave, and the alerts
          you turn on. An amount you type goes out only as its band, the power of ten at or below it (25 SOL is sent as
          10), never the number itself. It never sends your wallet app&apos;s name. Each comes with a random id for the visit, kept in the
          app&apos;s memory and renewed after 30 idle minutes. Apps have no cookies, so the app asks nothing first:
          Analytics in its Settings turns this off, and the app then sends none of it.
        </p>
        <p>
          Each time it opens, the app asks hermesagg.xyz whether a newer build of its own code is out, with the
          app&apos;s version, the platform, the ids of the build it runs and the one it shipped with, and a random id the
          app made the first time it opened. Nothing about you or your wallet goes with it. Hermes counts installs from
          it, keeping only a keyed hash of that id (above). When one is out, the app downloads its
          files from GitHub, where Hermes keeps them, checks each against the fingerprint Hermes published, and runs it
          from the next time it opens. Like any request, these show your IP address to Vercel and GitHub.
        </p>
      </Section>

      <Section slug="privacy" id="telegram">
        <p>
          Tala reads messages in the Hermes group to remove scams and spam, and to answer requests for links and the keywords admins set (Tala keeps the keywords and their replies, never who asked). Each removal counts as a strike, held in
          memory for a week. When Tala removes, mutes or bans someone, the log notes their Telegram id and name, kept 7
          days.
        </p>
        <p>
          When Tala&apos;s answers are on, Tala answers questions in the group without being tagged. A question you post
          in the group, or a message that mentions or replies to Tala, goes to Anthropic&apos;s Claude with your first
          name, and Claude decides whether to reply. Messages that reply to or tag another member are not sent. Hermes
          keeps no copy. Telegram&apos;s own privacy policy covers the group.
        </p>
        <p>
          In the group&apos;s buys topic, Tala posts every buy of the token the admins set up: the amount, about what it
          cost, the buyer&apos;s wallet address shortened, and the transaction, all public on the chain. Tala reads them
          from the chain and keeps nothing about the buyer.
        </p>
      </Section>

      <Section slug="privacy" id="partners">
        <p>
          A protocol Hermes routes to can get a key to the partner API, which reads Hermes&apos;s records of the
          transactions it built into or out of that protocol, and nothing about any other protocol.
        </p>
        <List>
          <li>
            By default, counts and amounts: how many deposits, withdrawals and Reroutes, in which token, for how much, on
            which day, and whether they landed. A count of distinct wallets from 1 to 4 in a day, a token or a route
            shows as &quot;fewer than 5&quot;.
          </li>
          <li>
            Where Hermes has turned on wallet-level detail for that protocol, each record also carries the wallet address
            and the transaction&apos;s signature, both already public on Solana.
          </li>
          <li>
            What you do in the app reaches a protocol only as counts for its routes (route opens, quotes asked for), from
            visitors who allowed analytics. Never your events one by one, never with your wallet.
          </li>
          <li>Wallets Hermes marks as its own or as test wallets, and transactions never signed, are left out.</li>
        </List>
        <p>
          Hermes decides who gets a key, can turn one off at any time, and records each change and each download in its
          audit log.
        </p>
      </Section>

      <Section slug="privacy" id="services">
        <p>Hermes runs on these services. Each sees only what its job needs.</p>
        <Table
          head={["Service", "What it does for Hermes"]}
          rows={[
            ["Cloudflare", "Runs the API, serves the site and counts visits with your OK"],
            ["Vercel", "Tells the Android app when an update is out"],
            ["GitHub", "Holds the files of the Android app's updates, which the app downloads"],
            ["Supabase", "Holds the database, in the United States (Oregon)"],
            ["Resend", "Sends alert emails: your address and the email"],
            [
              "PayAI",
              "Checks and settles API calls paid per call with x402, and pays their network fee: it sees the signed USDC or $HERMES payment and the call it pays for",
            ],
            ["Telegram", "Carries Tala's messages"],
            ["Push services", "Google, Apple or Mozilla, whichever your browser uses: carry notifications to this device"],
            [
              "Solana RPCs",
              "Solana RPC providers read the chain. Your browser reads your balances through one, and the API reads a wallet's history through one for what Portfolio says it earned",
            ],
            [
              "Jupiter",
              "Your browser asks it for swap quotes and prices. The API asks it to build swaps for your wallet and reads Jupiter Lend positions, and the price of $HERMES for its page and for the buys Tala posts",
            ],
            [
              "DFlow",
              "A second swap router. The API asks it for the price of each swap your wallet would sign, with no wallet, and when its route pays out more, asks it to build that swap for your wallet's address",
            ],
            [
              "Perena",
              "The API reads USD*'s price and APY from Perena's vault on Solana for the Perena USD* route, and asks Perena's API for the APY only when the vault has no older price to measure it from. No wallet or other data about you goes to it: Hermes builds Perena deposits and withdrawals itself, from your wallet's public address, with Perena's own code",
            ],
            ["DexScreener", "Lists the pools of $HERMES for its page and for the buys Tala posts. No wallet or other data about you goes to it"],
            [
              "DB-IP",
              "The API downloads its free country database once a month to place validators' public network addresses in a country. Nothing about you goes to it",
            ],
            [
              "Jito",
              "Your browser sends it the swaps you sign, to land them away from front-running. The API reads Jito's recent tips to price each swap's tip",
            ],
            [
              "Protocol APIs",
              "Kamino and others. The API asks them to build deposits and withdrawals for your wallet, and reads your Kamino positions for Portfolio and for the SOL a deposit keeps back",
            ],
            [
              "DEX Screener and GeckoTerminal",
              "GeckoTerminal: pool volume, price history and token flags; DEX Screener: the $HERMES page's pools. For the route pages, the price check, Portfolio and the Android app, and the pools on the Solana activity page. No wallet or other data about you goes to them",
            ],
            ["Anthropic", "Writes Tala's answers, when they are on"],
          ]}
        />
        <p>
          A service your browser talks to directly also sees your IP address. Your wallet app runs under its own privacy
          policy.
        </p>
      </Section>

      <Section slug="privacy" id="public">
        <Callout tone="warning">
          <p>
            Every transaction you sign is public on Solana, with your wallet address, for good. Anyone can see it, and no
            one can delete it, Hermes included.
          </p>
        </Callout>
        {/* The two addresses break where they must, so they never run off a phone */}
        <p className="[overflow-wrap:anywhere]">
          Every transaction Hermes builds names one of two Hermes accounts, so anyone reading the chain can tell Hermes
          built it, the way DefiLlama counts what Hermes routes. A swap carries <C>jitodontfront1111111111Hermes11111111111111</C>
          on its Jito tip. Everything else carries <C>HermesAgg11111111111111111111111111111111111</C> on a transfer of 0
          SOL from your wallet to itself, which moves nothing and costs no fee. Neither account holds anything, signs or
          receives anything. They add no information about you beyond what the transaction already shows.
        </p>
      </Section>

      <Section slug="privacy" id="choices">
        <Table
          head={["To", "Do this"]}
          rows={[
            [
              "Delete your alert data",
              "Turn off all alerts in Settings. It deletes this device's notification address, your email address and your Telegram link. The record of alerts already sent goes after 30 days.",
            ],
            ["Stop one channel", "Use the link in any alert email, or send /stop to Tala."],
            [
              "Stop analytics",
              "Turn Analytics off in Settings or in Cookie settings at the foot of any page. It stops Cloudflare's visit counts from the next page and stops the app sending Hermes what you do in it. In the Android app, turn Analytics off in its Settings. Transactions Hermes builds for you are still recorded.",
            ],
            ["Clear this device", "Clear this site's data in your browser."],
            [
              "Remove an API key",
              "Email team@hermesagg.xyz from the address the key was made with. Hermes revokes it, and its email address and website go 90 days later.",
            ],
            [
              "Ask about your data",
              <>
                Email{" "}
                <a key="email" href="mailto:team@hermesagg.xyz" className={LINK}>
                  team@hermesagg.xyz
                </a>{" "}
                to ask what Hermes keeps or to have something deleted. With no accounts, the email address, Telegram chat or wallet address you used is how Hermes finds your data.
              </>,
            ],
          ]}
        />
        <p>Hermes isn&apos;t for anyone under 18, and doesn&apos;t knowingly keep data about children.</p>
      </Section>

      <Section slug="privacy" id="changes">
        <p>
          If Hermes starts collecting anything new, this page changes first, and the cookie banner asks again where your
          answer applies. The date at the top says when it last changed. The{" "}
          <Link href="/docs/terms" className={LINK}>
            Terms of service
          </Link>{" "}
          cover using Hermes. <Out href="https://developers.cloudflare.com/web-analytics/data-metrics/data-origin-and-collection/">Cloudflare&apos;s page on what Web Analytics collects</Out>{" "}
          says more about visit counts.
        </p>
      </Section>
    </>
  )
}
