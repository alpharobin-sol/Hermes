import {
  Gift,
  ArrowDownToLine,
  ArrowLeftRight,
  Bell,
  BookOpen,
  Braces,
  Cookie,
  Gauge,
  Globe2,
  Handshake,
  Lock,
  MessageCircle,
  Radar,
  Receipt,
  Rocket,
  Route,
  Scale,
  ScanSearch,
  Shuffle,
  ShieldCheck,
  SlidersHorizontal,
  Split,
  TriangleAlert,
  Wallet,
  type LucideIcon,
} from "lucide-react"

// Docs: one page per topic, in groups, the way Aave's docs are laid out. The sidebar, the "On this page" list, search,
// Previous and Next, the overview's cards and every page's title come from here, so a page and its section headings
// change in one place. Each page's own file holds its words.

export type DocSection = { id: string; title: string }

export type DocPage = {
  // The path under /docs, "" for the overview
  slug: string
  title: string
  // One line for cards and search
  summary: string
  // One or two sentences for search engines and link previews
  description: string
  icon: LucideIcon
  sections: DocSection[]
  // More words search should find this page by
  keywords?: string
}

export type DocGroup = { title: string; pages: DocPage[] }

export const DOC_GROUPS: DocGroup[] = [
  {
    title: "Introduction",
    pages: [
      {
        slug: "",
        title: "Overview",
        summary: "What Hermes is and how it works",
        description:
          "How Hermes works: live Solana yield routes side by side, a Safety Score on each, and deposits you sign in your own wallet.",
        icon: BookOpen,
        sections: [
          { id: "what-hermes-is", title: "What Hermes is" },
          { id: "get-familiar", title: "Get familiar with Hermes" },
          { id: "quick-links", title: "Quick links" },
        ],
        keywords: "non-custodial live rates beta",
      },
      {
        slug: "quick-start",
        title: "Quick start",
        summary: "Your first deposit in four steps",
        description: "Pick a token and a route, type an amount, and sign the deposit in your own wallet. Start small: Hermes is in beta on mainnet.",
        icon: Rocket,
        sections: [
          { id: "steps", title: "Four steps" },
          { id: "getting-started", title: "Getting started in the app" },
        ],
        keywords: "first deposit wallet checklist tour connect",
      },
    ],
  },
  {
    title: "Routes and rates",
    pages: [
      {
        slug: "routes",
        title: "Routes",
        summary: "Every kind of route and its APY",
        description:
          "The kinds of route Hermes deposits into, how each deposit is built, and the window behind every APY.",
        icon: Route,
        sections: [
          { id: "types", title: "Route types" },
          { id: "deposits", title: "How deposits are built" },
          { id: "apy", title: "Where each APY comes from" },
          { id: "picked", title: "The route you pick" },
          { id: "route-pages", title: "Route pages" },
        ],
        keywords: "jitosol msol inf jupsol hsol staking token kamino jupiter lend project 0 marginfi epoch apr chart history removed usdt",
      },
      {
        slug: "quotes",
        title: "Live quotes",
        summary: "What a deposit leaves after costs",
        description: "Type an amount and every route quotes it live: what it leaves over 1 month, 6 months or 1 year after entry and exit costs.",
        icon: Gauge,
        sections: [
          { id: "how", title: "How quotes work" },
          { id: "costs", title: "Entry and exit costs" },
          { id: "best-quote", title: "Best quote" },
          { id: "swaps", title: "Swaps and slippage" },
          { id: "learning", title: "Learning from every swap" },
          { id: "sends", title: "Learning from every send" },
          { id: "mev", title: "MEV protection" },
        ],
        keywords: "price impact horizon 1m 6m 1y swap depth slippage jupiter mev sandwich jito front-running tip failed transaction wallet error",
      },
      {
        slug: "match",
        title: "Match",
        summary: "Routes that fit your risk and time",
        description: "Answer three questions about risk, time and access, and Hermes shows the routes that fit, ranked by what each leaves.",
        icon: SlidersHorizontal,
        sections: [
          { id: "questions", title: "The three questions" },
          { id: "ranking", title: "How matches are ranked" },
        ],
        keywords: "quiz best match sort",
      },
      {
        slug: "split",
        title: "Top rated split",
        summary: "One deposit across top rated routes",
        description: "Spread one deposit evenly across the two or three highest scoring top rated routes, signed in one approval.",
        icon: Split,
        sections: [
          { id: "how", title: "How a split works" },
          { id: "good-to-know", title: "Good to know" },
        ],
        keywords: "spread diversify",
      },
      {
        slug: "pay-with",
        title: "Paying with another token",
        summary: "Deposit with the token you hold",
        description:
          "Pay for a deposit with another token you hold: SOL into a USDC route, or USDC into a SOL route. One signature or two, and why.",
        icon: ArrowLeftRight,
        sections: [
          { id: "how", title: "How it works" },
          { id: "signatures", title: "One signature or two" },
          { id: "examples", title: "Two examples" },
          { id: "review", title: "Before you sign" },
          { id: "swap-route", title: "How the swap is routed" },
          { id: "good-to-know", title: "Good to know" },
        ],
        keywords: "pay with another token swap usdc sol two signatures two steps rfq market maker jupiter titan route venue",
      },
    ],
  },
  {
    title: "Safety",
    pages: [
      {
        slug: "safety-score",
        title: "Safety Score",
        summary: "How every route is scored",
        description:
          "Every route gets a score from 0 to 100 from live data: size, track record, outflows and exit, less a failed backing check, a watch pause, validator spread and incidents. Each route's market terms, collateral and changes are shown beside it.",
        icon: ShieldCheck,
        sections: [
          { id: "parts", title: "Four parts" },
          { id: "deductions", title: "Deductions" },
          { id: "market", title: "Market terms" },
          { id: "top-rated", title: "Top rated" },
          { id: "limits", title: "What the score leaves out" },
        ],
        keywords: "tvl validator hack incident depeg not scored backing solvency ltv liquidation deposit limit supply cap borrow limit withdrawal cap fee parameters changes watch collateral oracle price hylo",
      },
      {
        slug: "checks",
        title: "What Hermes checks",
        summary: "Every check, around the clock",
        description:
          "Every check Hermes runs on every route around the clock and what it does: the tokens and programs each route depends on, watched since the Hylo exploit, deposits paused at the first sign.",
        icon: Radar,
        sections: [
          { id: "every-check", title: "Every check" },
          { id: "across-solana", title: "Beyond its own routes" },
          { id: "exposure", title: "One rule for every protocol" },
          { id: "hylo", title: "Hylo, replayed" },
          { id: "limits", title: "What no check covers" },
        ],
        keywords:
          "intelligence watch monitoring 24/7 around the clock hylo exploit stake pool epoch value jump sanctum infinity collateral exposure pause program code upgrade",
      },
      {
        slug: "risks",
        title: "What can go wrong",
        summary: "The risks behind every route",
        description: "The risks behind Solana yield routes: a token below its value, a program bug, a fully borrowed reserve, a hack, and falling rates.",
        icon: TriangleAlert,
        sections: [
          { id: "risks", title: "The risks" },
          { id: "stay-informed", title: "Stay informed" },
          { id: "pauses", title: "When Hermes pauses deposits" },
        ],
        keywords: "depeg bug hack borrowed pause paused maintenance delisted",
      },
      {
        slug: "market-check",
        title: "Market check",
        summary: "Fair price, who controls the token, the way out",
        description:
          "Before you sign, Hermes checks every swap against CoinGecko's prices, reads who can mint or freeze each token, shows where a staking token trades and how deep, and alerts when its pools empty.",
        icon: ScanSearch,
        sections: [
          { id: "price-check", title: "The price check" },
          { id: "control", title: "Who controls the token" },
          { id: "markets", title: "Where it trades" },
          { id: "pools", title: "When the pools empty" },
          { id: "holders", title: "Who holds it" },
          { id: "live-price", title: "The live market price" },
          { id: "sources", title: "Where the data comes from" },
        ],
        keywords:
          "coingecko geckoterminal price fair mint authority freeze authority markets exchanges depth liquidity drain pools live stream websocket peg holders top holders",
      },
      {
        slug: "intelligence",
        title: "Solana activity",
        summary: "Stake by country and how tracked pools trade",
        description:
          "How Hermes's Solana activity page works: where Solana's stake runs by the country each validator's server is hosted in, and how the pools Hermes tracks trade, with every formula and source.",
        icon: Globe2,
        sections: [
          { id: "stake", title: "Where stake runs" },
          { id: "markets", title: "The tracked pools" },
          { id: "formulas", title: "How each number is worked out" },
          { id: "limits", title: "What it can’t tell you" },
          { id: "sources", title: "Where the data comes from" },
        ],
        keywords:
          "globe intelligence stake country validators geography db-ip markets pools dex liquidity volume growth turnover concentration herfindahl coingecko geckoterminal",
      },
    ],
  },
  {
    title: "Your positions",
    pages: [
      {
        slug: "portfolio",
        title: "Portfolio",
        summary: "What you hold and what it earned",
        description: "Portfolio shows your wallet, what you hold in each Hermes route, what it is worth and what it has earned.",
        icon: Wallet,
        sections: [
          { id: "what", title: "What Portfolio shows" },
          { id: "earned", title: "How earned is counted" },
          { id: "yield-or-price", title: "Yield or SOL's price" },
        ],
        keywords: "positions balance earnings yield price dollars",
      },
      {
        slug: "withdrawing",
        title: "Withdrawing",
        summary: "Take your funds out",
        description: "Withdraw from Portfolio: staking tokens swap back to SOL, lending pays your tokens back, or take it out in another token.",
        icon: ArrowDownToLine,
        sections: [
          { id: "how", title: "How to withdraw" },
          { id: "sol-for-fees", title: "Keep a little SOL" },
          { id: "by-route", title: "By route type" },
          { id: "other-token", title: "In another token" },
          { id: "elsewhere", title: "In each protocol's app" },
        ],
        keywords: "exit max rent usdc sol swap receive fee no sol network fee",
      },
      {
        slug: "rerouting",
        title: "Rerouting",
        summary: "Move a position to a better route",
        description: "Reroute moves a position into another route, for the same token or another. Hermes shows the cost before you sign.",
        icon: Shuffle,
        sections: [
          { id: "how", title: "How to reroute" },
          { id: "steps", title: "One step or two" },
          { id: "other-token", title: "Into another token" },
          { id: "numbers", title: "Before you sign" },
        ],
        keywords: "move switch usdc sol swap",
      },
      {
        slug: "claim-links",
        title: "Claim links",
        summary: "Gift a position with a link",
        description:
          "Send a staking token or a Jupiter Lend position to anyone with a link. They claim it into their own wallet with no SOL needed, and it keeps earning.",
        icon: Gift,
        sections: [
          { id: "how", title: "How a claim link works" },
          { id: "claiming", title: "Claiming one" },
          { id: "question", title: "Asking a question first" },
          { id: "safe", title: "Keeping a link safe" },
          { id: "good-to-know", title: "Good to know" },
        ],
        keywords: "gift send share link claim friend airdrop present referral",
      },
      {
        slug: "alerts",
        title: "Alerts",
        summary: "Hear when a route changes",
        description:
          "Alerts by notification, email or Telegram when a route's rate drops, a better route appears, deposits leave or its score falls, and at once when its value jumps, deposits run, collateral loses its price or a token it holds moves anywhere on Solana.",
        icon: Bell,
        sections: [
          { id: "turn-on", title: "Turn on alerts" },
          { id: "when", title: "When Hermes alerts you" },
          { id: "watch", title: "The watch" },
          { id: "channels", title: "How alerts reach you" },
          { id: "privacy", title: "What Hermes keeps" },
        ],
        keywords: "notifications push email telegram tala iphone watch hylo exploit value jump fall outflow collateral exposure solana-wide pause hold",
      },
    ],
  },
  {
    title: "Reference",
    pages: [
      {
        slug: "fees",
        title: "Fees and limits",
        summary: "Fees, beta caps and SOL kept back",
        description: "Hermes charges no fee today. The beta caps per deposit, one-time account rent, and the SOL each route keeps back for fees.",
        icon: Receipt,
        sections: [
          { id: "fees", title: "Fees" },
          { id: "caps", title: "Beta caps" },
          { id: "rent", title: "One-time rent" },
          { id: "hold-back", title: "SOL kept back" },
          { id: "direct", title: "Against depositing directly" },
        ],
        keywords: "cost cap limit rent network fee direct cheaper close account",
      },
      {
        slug: "api",
        title: "Public API",
        summary: "Hermes's routes and scores for your app",
        description:
          "The Hermes public API and its MCP server for AI agents: every Solana yield route Hermes routes to with its live rate, Safety Score, market terms, backing check and exit cost. Read only.",
        icon: Braces,
        sections: [
          { id: "what", title: "What it gives you" },
          { id: "start", title: "Quick start" },
          { id: "endpoints", title: "Endpoints" },
          { id: "route", title: "A route, field by field" },
          { id: "method", title: "Score method" },
          { id: "badge", title: "Safety badge" },
          { id: "limits", title: "Limits" },
          { id: "keys", title: "Keys" },
          { id: "x402", title: "Pay per call (x402)" },
          { id: "webhooks", title: "Webhooks" },
          { id: "mcp", title: "For AI agents (MCP)" },
          { id: "errors", title: "Errors" },
          { id: "data", title: "Using the data" },
        ],
        keywords: "api developers http rest json curl fetch javascript typescript python openapi integrate partner key get api key buy paid key usdc solana pay x402 pay per call 402 payment sign up rate limit agents mint badge svg embed methodology score history webhooks webhook signature hmac events push notify mcp model context protocol ai agent claude grok xai cursor tools",
      },
      {
        slug: "partner-api",
        title: "Partner API",
        summary: "What Hermes sent your protocol",
        description:
          "For protocols Hermes routes to: a read-only API with the deposits, withdrawals and Reroutes Hermes built into and out of your protocol, verified on chain, and how each reached it.",
        icon: Handshake,
        sections: [
          { id: "what", title: "What it gives you" },
          { id: "access", title: "Getting a key" },
          { id: "start", title: "Quick start" },
          { id: "endpoints", title: "Endpoints" },
          { id: "legs", title: "In, out and how" },
          { id: "records", title: "Transaction records" },
          { id: "csv", title: "Reports and CSV" },
          { id: "privacy", title: "Wallets and privacy" },
          { id: "errors", title: "Errors and limits" },
          { id: "definitions", title: "Definitions" },
        ],
        keywords: "partner protocol integration attribution volume deposits withdrawals reroute csv excel xlsx export report daily key bearer hpk wallet signature market purchase protocol program verified",
      },
      {
        slug: "terms",
        title: "Terms of service",
        summary: "The terms for using Hermes",
        description:
          "The terms for using Hermes: what it is and isn't, your wallet and transactions, the protocols it routes to, the risks, fees and limits of liability.",
        icon: Scale,
        sections: [
          { id: "what", title: "What Hermes is" },
          { id: "contact", title: "Contact" },
          { id: "who", title: "Who may use Hermes" },
          { id: "beta", title: "Beta" },
          { id: "wallet", title: "Your wallet and transactions" },
          { id: "protocols", title: "The protocols" },
          { id: "information", title: "Information, not advice" },
          { id: "risks", title: "Risks" },
          { id: "fees", title: "Fees" },
          { id: "fair-use", title: "Fair use" },
          { id: "brand", title: "Name, logo and code" },
          { id: "liability", title: "No promises, limited liability" },
          { id: "app-stores", title: "The Android app and app stores" },
          { id: "changes", title: "Changes and ending" },
        ],
        keywords: "terms of service terms of use tos legal agreement liability sanctions eula android app solana dapp store seeker solana mobile contact email",
      },
      {
        slug: "privacy",
        title: "Privacy policy",
        summary: "What Hermes keeps, and for how long",
        description:
          "What Hermes keeps and for how long: no accounts, never your keys, no wallet in its database. Alerts, logs, the services it uses and how to delete your data.",
        icon: Lock,
        sections: [
          { id: "short", title: "In short" },
          { id: "keeps", title: "What Hermes keeps" },
          { id: "passes", title: "What passes through" },
          { id: "logs", title: "Logs" },
          { id: "device", title: "On your device" },
          { id: "telegram", title: "The Telegram group" },
          { id: "partners", title: "Protocols Hermes routes to" },
          { id: "services", title: "Services Hermes uses" },
          { id: "public", title: "The blockchain is public" },
          { id: "choices", title: "Your choices" },
          { id: "changes", title: "Changes" },
        ],
        keywords: "privacy policy personal data gdpr delete data email telegram wallet address logs analytics",
      },
      {
        slug: "cookies",
        title: "Cookie policy",
        summary: "What Hermes keeps on your device",
        description: "The one cookie Hermes sets, what it keeps on your device and why, and how analytics work with your OK.",
        icon: Cookie,
        sections: [
          { id: "cookies", title: "Cookies" },
          { id: "device", title: "On this device" },
          { id: "analytics", title: "Analytics" },
          { id: "choice", title: "Your choice" },
        ],
        keywords: "cookies cookie settings analytics storage tracking consent gdpr global privacy control gpc",
      },
      {
        slug: "contact",
        title: "Contact",
        summary: "Where to find Hermes",
        description: "Find Hermes on X, Telegram or by email. Tala moderates the group, and no one from Hermes will ever ask for your seed phrase.",
        icon: MessageCircle,
        sections: [
          { id: "channels", title: "Where to find Hermes" },
          { id: "tala", title: "Tala" },
        ],
        keywords: "support telegram tala x twitter email partnerships seed phrase scam",
      },
    ],
  },
]

export const DOC_PAGES: (DocPage & { group: string })[] = DOC_GROUPS.flatMap((group) =>
  group.pages.map((page) => ({ ...page, group: group.title }))
)

export function docHref(slug: string, section?: string): string {
  return `/docs${slug ? `/${slug}` : ""}${section ? `#${section}` : ""}`
}

export function docPage(slug: string) {
  const page = DOC_PAGES.find((p) => p.slug === slug)
  if (!page) throw new Error(`No docs page "${slug}"`)
  return page
}

// The page for a pathname under /docs, or null
export function docForPath(pathname: string) {
  const slug = pathname.replace(/^\/docs\/?/, "").replace(/\/$/, "")
  return DOC_PAGES.find((p) => p.slug === slug) ?? null
}

// Docs used to be one page with a section per topic. Old links (/docs#match) land on the topic's own page.
export const LEGACY_ANCHORS: Record<string, string> = {
  "quick-start": "quick-start",
  routes: "routes",
  "safety-score": "safety-score",
  quotes: "quotes",
  match: "match",
  split: "split",
  risks: "risks",
  withdrawing: "withdrawing",
  rerouting: "rerouting",
  portfolio: "portfolio",
  alerts: "alerts",
  fees: "fees",
  contact: "contact",
}
