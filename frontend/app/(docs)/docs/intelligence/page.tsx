import Link from "next/link"

import { Callout, DocTitle, LINK, List, Out, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("intelligence")

const COINGECKO = "https://www.coingecko.com/en/api/?utm_source=hermes&utm_medium=referral"
const GECKOTERMINAL = "https://www.geckoterminal.com/?utm_source=hermes&utm_medium=referral"

export default function Intelligence() {
  return (
    <>
      <DocTitle slug="intelligence">
        <p>
          The{" "}
          <Link href="/intelligence" className={LINK}>
            Solana activity
          </Link>{" "}
          page shows two things on a globe: where Solana&apos;s stake runs, country by country, and how the pools Hermes tracks are
          trading. A route&apos;s Details in the app shows the same for that route. CoinGecko supplies the market data. Hermes works
          out the rest, and every figure says which.
        </p>
      </DocTitle>

      <Section slug="intelligence" id="stake">
        <p>
          Every validator announces a public network address. Hermes places each address in a country with DB-IP&apos;s free
          country database, then adds up the stake behind the validators in each country. The globe raises and brightens each
          country by its share.
        </p>
        <List>
          <li>All of Solana: every validator with stake, from Solana&apos;s own list of vote accounts.</li>
          <li>
            One route: a staking route that runs its own validators (Jito, Marinade, jupSOL, hSOL) shows only the validators its
            pool stakes with, weighted by what it stakes with each.
          </li>
          <li>
            Sanctum Infinity holds other staking tokens rather than validators, and lending routes hold none, so they show
            Solana&apos;s stake on this page and their token&apos;s markets in the app.
          </li>
        </List>
        <Callout>
          <p>
            A country here is where a validator&apos;s server is hosted, not who runs it. A server rented in a data centre counts
            where the data centre is, and an address can be placed in the wrong country. Stake with no public address, or one the
            database can&apos;t place, is shown as unplaced.
          </p>
        </Callout>
      </Section>

      <Section slug="intelligence" id="markets">
        <p>
          The markets globe is abstract. Each ring is a DEX, each bead a pool sized by its liquidity, and a line joins the same
          pair of tokens in two pools. Nothing on it is a place, and Hermes never places a person or a wallet on a map.
        </p>
        <p>The pools are Hermes&apos;s tracked dataset, not all of Solana:</p>
        <List>
          <li>The pools behind Hermes&apos;s routes: SOL, USDC and each staking token Hermes routes to.</li>
          <li>The deepest and most traded Solana pools, from CoinGecko&apos;s onchain data.</li>
          <li>Newly created pools that already hold real liquidity.</li>
        </List>
        <p>
          A pool joins only when CoinGecko lists both of its tokens and it holds $100,000 or more ($25,000 for a pool of a token
          Hermes routes to). Pools of unlisted tokens can report liquidity that isn&apos;t there: on 15 Dec 2026, two unlisted
          pools claimed $1.86 billion and $881 million.
        </p>
        <p>
          Filter by DEX or token, and pick 24 hours, 7 days or 30 days. The tables list the deepest pools, the most traded, the
          fastest growing and the newest, and each token&apos;s price and changes from CoinGecko.
        </p>
      </Section>

      <Section slug="intelligence" id="formulas">
        <p>Figures marked CoinGecko are CoinGecko&apos;s. Figures marked Hermes are worked out like this:</p>
        <Table
          head={["Figure", "How it is worked out"]}
          rows={[
            ["Share of stake", "A country's stake divided by all the stake Hermes could place"],
            ["Top 3 countries", "The three largest shares added together"],
            ["Volume, 24 hours", "CoinGecko's rolling 24-hour volume for each pool, added up"],
            ["Volume, 7 or 30 days", "Each pool's daily volume over the last 7 or 30 full UTC days, added up"],
            ["Change, 24 hours", "The last full UTC day against the day before"],
            ["Change, 7 or 30 days", "The last 7 or 30 full days against the 7 or 30 before"],
            ["Liquidity, 24 hours", "Liquidity now against Hermes's own reading closest to 24 hours ago"],
            ["Daily turnover", "Average daily volume over the window, divided by liquidity now"],
            ["Top 5 pools hold", "The five deepest pools' liquidity divided by all tracked liquidity"],
            ["DEX concentration", "The Herfindahl index of each DEX's share of liquidity: 10,000 means one DEX holds it all"],
            ["Fastest growing", "Pools whose volume grew most against the period before, from $25,000, $100,000 or $250,000 traded"],
          ]}
        />
        <List>
          <li>A change needs both periods covered. A pool too new for the earlier period shows no change, never 0%.</li>
          <li>
            A change across all pools shows only when half of them or more have the history. Otherwise the page says how many do.
          </li>
          <li>A missing reading shows as a dash, never as zero, and nothing divides by zero.</li>
        </List>
      </Section>

      <Section slug="intelligence" id="limits">
        <List>
          <li>It is a reading of the market, not a forecast, and none of it is advice.</li>
          <li>
            Liquidity has no 7 or 30 day change: CoinGecko gives liquidity now, and Hermes keeps its own readings for a day only.
          </li>
          <li>Pools outside the tracked dataset are not counted, so a token can trade more than the page shows.</li>
          <li>
            When CoinGecko or the chain doesn&apos;t answer, the page says the figures are stale or partial and when they were
            last read, rather than filling the gap.
          </li>
          <li>
            Nothing here changes a route&apos;s Safety Score. The{" "}
            <Link href="/docs/safety-score" className={LINK}>
              Safety Score
            </Link>{" "}
            and{" "}
            <Link href="/docs/market-check" className={LINK}>
              Market check
            </Link>{" "}
            are what Hermes judges a route on.
          </li>
        </List>
      </Section>

      <Section slug="intelligence" id="sources">
        <List>
          <li>
            Pools, liquidity, volume and prices: <Out href={COINGECKO}>CoinGecko</Out> and its onchain data from{" "}
            <Out href={GECKOTERMINAL}>GeckoTerminal</Out>. Kept in memory and refreshed within the day, never stored or passed on
            through Hermes&apos;s public API.
          </li>
          <li>Validators and their stake: Solana&apos;s own list of vote accounts and the network&apos;s list of nodes.</li>
          <li>
            Countries: <Out href="https://db-ip.com">IP Geolocation by DB-IP</Out>, its free country database (CC BY 4.0).
          </li>
          <li>Country shapes: Natural Earth (public domain).</li>
        </List>
      </Section>
    </>
  )
}
