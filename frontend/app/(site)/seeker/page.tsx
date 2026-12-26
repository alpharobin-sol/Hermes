import type { Metadata } from "next"
import Image, { type StaticImageData } from "next/image"
import QRCode from "qrcode"

import { cn } from "@/lib/utils"
import { SITE_URL } from "@/lib/site"
import { SEEKER_APP_NAME, SEEKER_APP_SUBTITLE, SEEKER_PACKAGE, SEEKER_PATH } from "@/lib/seeker"
import { SeekerGet } from "@/components/site/seeker-get"
import home from "@/public/seeker/home.png"
import quotes from "@/public/seeker/quotes.png"
import score from "@/public/seeker/score.png"

// Hermes for Android in the Solana dApp Store (owner's ask, 13 Dec 2026, the day it was published). Solana Mobile gives
// a listing no web page, only a link that opens the store on a phone that has it (lib/seeker.ts). So this page is where
// the banner's Get the app goes: an Android phone gets a button into the listing, a computer a code to scan with the
// Seeker, and every device the steps to find it by name.

const TITLE = "Get Hermes on Seeker"
const DESCRIPTION = `${SEEKER_APP_NAME} is in the Solana dApp Store. Compare Solana yield routes, see each one's Safety Score and deposit from your own wallet, on your Seeker.`

export const metadata: Metadata = {
  title: `${TITLE} · Hermes`,
  description: DESCRIPTION,
  alternates: { canonical: SEEKER_PATH },
  openGraph: { type: "website", images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Hermes, your guide to Solana yield" }], url: SEEKER_PATH, siteName: "Hermes", title: TITLE, description: DESCRIPTION, locale: "en_US" },
  twitter: { card: "summary_large_image", images: ["/opengraph-image"], site: "@Hermes_agg", title: TITLE, description: DESCRIPTION },
}

const APP_DATA = {
  "@context": "https://schema.org",
  "@type": "MobileApplication",
  name: SEEKER_APP_NAME,
  description: SEEKER_APP_SUBTITLE,
  operatingSystem: "Android",
  applicationCategory: "FinanceApplication",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  url: `${SITE_URL}${SEEKER_PATH}`,
  publisher: { "@type": "Organization", name: "Hermes", url: SITE_URL },
}

const SCREENS: { src: StaticImageData; alt: string }[] = [
  { src: home, alt: "Hermes for Android's Home: the deposit card with Jito picked, its APY and its Safety Score" },
  { src: quotes, alt: "Live quotes: every SOL route quoting one amount, what each leaves after costs, Best quote marked" },
  { src: score, alt: "A route's Safety Score part by part: size, track record, outflows, exit and backing, each with its source" },
]

const STEPS = [
  { numeral: "I", text: "Open the Solana dApp Store on your Seeker." },
  { numeral: "II", text: `Search ${SEEKER_APP_NAME}.` },
  { numeral: "III", text: "Install it, open it and connect your wallet." },
]

const FEATURES = [
  {
    numeral: "I",
    title: "Every route rated live",
    body: "A Safety Score from 0 to 100 on every route, part by part with its sources. Top rated routes come first.",
  },
  {
    numeral: "II",
    title: "One amount, every quote",
    body: "Type an amount and every route quotes it at once, after entry and exit costs, over a month, six months or a year.",
  },
  {
    numeral: "III",
    title: "Your wallet signs",
    body: "Deposits go through Mobile Wallet Adapter, so your Seeker's wallet approves each one. Hermes never holds your funds.",
  },
  {
    numeral: "IV",
    title: "Split and Pay with",
    body: "Spread a deposit across the top rated routes in one approval, or pay for a USDC route with SOL.",
  },
  {
    numeral: "V",
    title: "Your positions",
    body: "Your .skr name and Seeker Genesis badge, what each position is worth and has earned, with Withdraw and Reroute.",
  },
  {
    numeral: "VI",
    title: "Alerts and a widget",
    body: "Alerts on the phone, by email or on Telegram, and a home screen widget with SOL's price and the top rated route.",
  },
]

export default async function SeekerPage() {
  // Drawn once at build: dark modules on vellum, so it scans in Night and Aurora alike
  const qrSvg = await QRCode.toString(`${SITE_URL}${SEEKER_PATH}`, {
    type: "svg",
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#2b140e", light: "#fcf5e6" },
  })
  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(APP_DATA) }} />
      <section aria-labelledby="seeker-title" className="site-frame pb-16 pt-10 md:pb-24 md:pt-16">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16">
          <div className="min-w-0">
            <span className="eyebrow-pill">
              <span className="diamond" aria-hidden="true" />
              Hermes for Android
            </span>
            <h1 id="seeker-title" className="mt-4 text-balance font-display text-display-sm font-semibold md:text-display lg:text-display-lg">
              Hermes is on Seeker
            </h1>
            <p className="mt-4 max-w-[560px] text-balance text-body text-muted-foreground md:text-lead">
              Hermes for Android is in the Solana dApp Store. Compare Solana yield routes, see each one&apos;s Safety Score and deposit from your own wallet, on
              your phone.
            </p>

            <StoreCard className="mt-8" />
            <SeekerGet className="mt-4" qr={<span className="contents" dangerouslySetInnerHTML={{ __html: qrSvg }} />} />

            <h2 className="label-caps mt-10">Find it in the store</h2>
            <ol className="m-0 mt-3 list-none space-y-3 p-0">
              {STEPS.map((step) => (
                <li key={step.numeral} className="flex items-baseline gap-3 text-body">
                  <span className="eyebrow w-7 shrink-0" aria-hidden="true">
                    {step.numeral}
                  </span>
                  <span>{step.text}</span>
                </li>
              ))}
            </ol>
          </div>

          <Screens />
        </div>
      </section>

      <section aria-labelledby="inside-title" className="reveal site-frame pb-16 md:pb-24">
        <div className="mx-auto mb-10 max-w-[700px] text-center md:mb-14">
          <span className="eyebrow-pill">
            <span className="diamond" aria-hidden="true" />
            In the app
          </span>
          <h2 id="inside-title" className="mt-4 text-balance font-display text-display-sm font-semibold md:text-display">
            Everything from the web, on your phone
          </h2>
        </div>
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2 md:gap-5 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <li key={feature.numeral} className="plaque arch [--arch:56px]">
              <div className="plaque-inner flex h-full flex-col items-center px-5 pb-7 pt-9 text-center md:px-7 md:pb-8 md:pt-10">
                <span className="eyebrow">{feature.numeral}</span>
                <h3 className="mt-3 text-balance font-display text-heading font-semibold">{feature.title}</h3>
                <p className="mt-3 max-w-[360px] text-body text-muted-foreground">{feature.body}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="mx-auto mt-8 max-w-[720px] text-balance text-center text-small text-muted-foreground">
          Free in the Solana dApp Store as {SEEKER_PACKAGE}. No Hermes fee today. Mainnet beta: deposits move real funds and are capped per deposit, so
          start small.
        </p>
      </section>
    </div>
  )
}

// The listing as the store shows it: the icon, the name and the subtitle
function StoreCard({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-4 rounded-card bg-card p-4 sm:gap-5 sm:p-5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/hermes-app-icon.svg" alt="" width={80} height={80} className="size-16 shrink-0 rounded-field sm:size-20 sm:rounded-inset" />
      <div className="min-w-0">
        <p className="text-title font-semibold">{SEEKER_APP_NAME}</p>
        <p className="mt-1 text-small text-muted-foreground">{SEEKER_APP_SUBTITLE}</p>
        <p className="label-caps mt-2">Solana dApp Store · Android · Free</p>
      </div>
    </div>
  )
}

// Three of the store's screenshots. Under 640px they sit in a row that scrolls sideways, as in the store itself.
function Screens() {
  return (
    <figure className="m-0 min-w-0">
      <div
        role="region"
        aria-label="Screens from Hermes for Android"
        tabIndex={0}
        className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0"
      >
        {SCREENS.map((screen, i) => (
          <div
            key={screen.alt}
            className={cn(
              "w-[200px] shrink-0 snap-start overflow-hidden rounded-card border border-hairline bg-card shadow-raised sm:w-auto",
              i === 1 && "sm:-translate-y-6",
            )}
          >
            <Image src={screen.src} alt={screen.alt} sizes="(min-width: 1800px) 280px, (min-width: 1024px) 18vw, (min-width: 640px) 30vw, 200px" placeholder="blur" className="block h-auto w-full" />
          </div>
        ))}
      </div>
      <figcaption className="mt-4 text-center text-small text-muted-foreground sm:mt-2">The app on live mainnet data, 12 Dec 2026</figcaption>
    </figure>
  )
}
