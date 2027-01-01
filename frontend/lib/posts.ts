// Every written post on the blog, in the order /blog shows posts of the same day. A new post is an entry here, its words
// in components/blog/posts/<slug>.tsx (and in BODIES there), and a cover from the catalogue (design-system/assets/ascii).

export type CoverName =
  | "ship-oxblood"
  | "sandal-ink"
  | "sun-oxblood"
  | "columns-parchment"
  | "scales-oxblood"
  | "olive-parchment"
  | "owl-ink"
  | "coins-ink"
  | "amphorae-oxblood"
  | "temple-parchment"
  | "hermes-oxblood"

export interface WrittenPost {
  slug: string
  title: string
  // One or two lines, for the list and for search results: 160 characters at most
  summary: string
  kind: "Article" | "Research"
  date: string // YYYY-MM-DD
  minutes: number // at 230 words a minute
  cover: CoverName
  // The box under the title: what the post says, in short. A paper's is its abstract
  lede: string
  facts?: { label: string; value: string }[]
  sections: { id: string; title: string }[]
}

const PAPER_FACTS = [
  { label: "Routes", value: "10" },
  { label: "Days read", value: "67" },
  { label: "From", value: "23 Oct 2026" },
  { label: "To", value: "31 Dec 2026" },
]

export const POSTS: WrittenPost[] = [
  {
    slug: "when-deposits-leave",
    title: "When deposits leave, the rate goes up",
    summary: "On 12 of the 14 days a Solana USDC market lost 5% or more of its deposits, its rate rose. What a sudden high rate is telling you.",
    kind: "Research",
    date: "2027-01-01",
    minutes: 4,
    cover: "ship-oxblood",
    lede: "A lending rate that jumps looks like good news. In our readings it mostly came with people leaving: on 14 days a USDC route lost 5% or more of its deposits, and on 12 of them its rate rose. The spikes lasted one to three days. Staking tokens showed no such link.",
    facts: PAPER_FACTS,
    sections: [
      { id: "data", title: "What we looked at" },
      { id: "why", title: "Why the two go together" },
      { id: "days", title: "The 14 days" },
      { id: "three", title: "Three days worth knowing" },
      { id: "staking", title: "Staking tokens are different" },
      { id: "use", title: "What to do with this" },
      { id: "limits", title: "What this can't show" },
    ],
  },
  {
    slug: "chasing-the-top-rate",
    title: "Does chasing the top rate pay?",
    summary: "We moved a pretend deposit to the highest staking rate every day for 70 days. With free moves it barely beat holding. With costs it fell behind.",
    kind: "Research",
    date: "2027-01-01",
    minutes: 4,
    cover: "sandal-ink",
    lede: "We took ten weeks of real rates and followed the highest one, moving every time the lead changed. Among staking tokens it earned 1.01%, against 1.00% for holding INF and never moving. At 0.05% a move it earned 0.76%. Among USDC markets it earned less than staying put, even when moving was free.",
    facts: PAPER_FACTS.map((fact) => (fact.label === "Routes" ? { ...fact, value: "8" } : fact)),
    sections: [
      { id: "data", title: "What we did" },
      { id: "staking", title: "Staking tokens" },
      { id: "usdc", title: "USDC markets" },
      { id: "cost", title: "What a move has to earn" },
      { id: "use", title: "What to do with this" },
      { id: "limits", title: "What this can't show" },
    ],
  },
  {
    slug: "how-long-a-yield-lasts",
    title: "How long does a Solana yield last?",
    summary: "A week later, 98% of staking rates were within half a point of where they started. For lending rates it was 51%.",
    kind: "Research",
    date: "2027-01-01",
    minutes: 3,
    cover: "sun-oxblood",
    lede: "You deposit at today's rate and earn tomorrow's. We checked how far apart the two were on ten routes. A week on, 98% of staking rates were within half a point of where they started, against 51% of lending rates. Over 30 days it was 97% and 46%.",
    facts: PAPER_FACTS,
    sections: [
      { id: "data", title: "What we looked at" },
      { id: "result", title: "A week later, and a month later" },
      { id: "picture", title: "The same ten weeks, side by side" },
      { id: "routes", title: "Route by route" },
      { id: "use", title: "What to do with this" },
      { id: "limits", title: "What this can't show" },
    ],
  },
  {
    slug: "what-can-go-wrong",
    title: "What can go wrong, and what you can do about it",
    summary: "The six ways a Solana yield route can hurt you, what each one looks like, and the step that helps.",
    kind: "Article",
    date: "2027-01-01",
    minutes: 3,
    cover: "columns-parchment",
    lede: "No route is free of risk, and a good rate doesn't pay you back for a risk you didn't know about. These are the six to know, what each looks like when it happens, and what you can do before it does.",
    sections: [
      { id: "price", title: "The token trades under its value" },
      { id: "wait", title: "You have to wait to get out" },
      { id: "bug", title: "The program has a bug" },
      { id: "wrong-price", title: "The protocol trusts a wrong price" },
      { id: "hack", title: "Someone gets in" },
      { id: "rate", title: "The rate falls" },
      { id: "habits", title: "Four habits that cover most of it" },
    ],
  },
  {
    slug: "the-highest-rate",
    title: "The highest rate is not always the best one",
    summary: "A rate far above the others is telling you something. Four questions to ask it before you deposit.",
    kind: "Article",
    date: "2027-01-01",
    minutes: 3,
    cover: "scales-oxblood",
    lede: "Sort any list of yields by APY and the top one looks like the answer. Often it is a question: why is someone paying this much today? Four checks tell you whether you're looking at a good rate or a warning.",
    sections: [
      { id: "why", title: "Why a rate gets high" },
      { id: "example", title: "One day in October" },
      { id: "checks", title: "Four questions" },
      { id: "fine", title: "When high is fine" },
    ],
  },
  {
    slug: "what-a-staking-token-is",
    title: "What a staking token is, and why it grows",
    summary: "JitoSOL, mSOL and the others never pay you out. They become worth more SOL. How that works, and what it costs to leave.",
    kind: "Article",
    date: "2027-01-01",
    minutes: 3,
    cover: "olive-parchment",
    lede: "You swap 10 SOL for a staking token and a year later the number in your wallet hasn't moved. It still worked. Here is where the yield went, and how you get it back.",
    sections: [
      { id: "share", title: "A share of a pool" },
      { id: "grow", title: "Why the number doesn't change" },
      { id: "dollars", title: "SOL's price is a separate matter" },
      { id: "leave", title: "Getting back to SOL" },
      { id: "choose", title: "How they differ" },
    ],
  },
  {
    slug: "reading-a-safety-score",
    title: "What a Safety Score can and can't see",
    summary: "The six questions behind the number, the things no number can catch, and how to use it next to the APY.",
    kind: "Article",
    date: "2027-01-01",
    minutes: 3,
    cover: "owl-ink",
    lede: "Every route on Hermes has a Safety Score from 0 to 100. It asks what a careful person would ask before depositing, using live data. It never means no risk, and it helps to know where it stops.",
    sections: [
      { id: "asks", title: "What it asks" },
      { id: "moves", title: "Why it moves" },
      { id: "cant", title: "What it can't see" },
      { id: "use", title: "How to use it" },
    ],
  },
  {
    slug: "how-to-read-an-apy",
    title: "How to read an APY",
    summary: "An APY is today's pace, not a promise. What it assumes, what it leaves out, and what it comes to in SOL and dollars.",
    kind: "Article",
    date: "2027-01-01",
    minutes: 3,
    cover: "coins-ink",
    lede: "APY is the first number everyone looks at and the easiest to misread. It says what you would earn in a year if nothing changed. Something always does.",
    sections: [
      { id: "pace", title: "It is a pace" },
      { id: "window", title: "It looks back, and not equally far" },
      { id: "money", title: "What it comes to" },
      { id: "out", title: "What it leaves out" },
    ],
  },
  {
    slug: "where-solana-yield-comes-from",
    title: "Where Solana yield comes from",
    summary: "Every rate is paid by someone: the network, a borrower, a business off chain, or a reward that ends. Who pays yours?",
    kind: "Article",
    date: "2027-01-01",
    minutes: 3,
    cover: "amphorae-oxblood",
    lede: "Every rate on Hermes is paid by someone. Knowing who tells you more than the number does: how steady it will be, what can stop it, and what you stand to lose.",
    sections: [
      { id: "staking", title: "The network pays" },
      { id: "lending", title: "A borrower pays" },
      { id: "off-chain", title: "A business off chain pays" },
      { id: "rewards", title: "A reward pays, for now" },
      { id: "ask", title: "Ask who pays" },
    ],
  },
]

export const writtenPost = (slug: string) => POSTS.find((p) => p.slug === slug) ?? null
