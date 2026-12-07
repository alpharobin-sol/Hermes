import { Callout, CardGrid, DocTitle, QuickLink, Section, docMetadata } from "@/components/docs/docs-ui"
import { DocsLegacyAnchors } from "@/components/docs/docs-shell"
import { ViewArt } from "@/components/site/view-art"

// Docs: how Hermes works in plain words, so the app itself can stay clean. One page per topic (lib/docs.ts); this one
// opens them. Static, and open to search engines.
export const metadata = docMetadata("")

export default function DocsOverview() {
  return (
    <>
      <DocsLegacyAnchors />
      <DocTitle slug="">
        <p>How Hermes works, in plain words.</p>
      </DocTitle>

      <ViewArt scene="temple" width={2400} sizes="(min-width: 1024px) 720px, 100vw" eager className="-mt-2 mb-10 overflow-hidden rounded-card border border-border" />

      <Section slug="" id="what-hermes-is">
        <p>
          Hermes compares yield on Solana. It shows live rates from staking and lending protocols side by side, scores
          each route for safety, and builds the deposit for the route you pick.
        </p>
        <p>
          You sign every deposit in your own wallet. Your funds go straight to the protocol. Hermes never holds them and
          never sees your keys.
        </p>
        <p>
          Rates come from the chain or the protocol itself and refresh every minute. When a source has no live rate, its
          routes drop out. Hermes never fills the gap with an estimate.
        </p>
        <Callout tone="warning">
          <p>Hermes is in beta on mainnet. Deposits use real funds and are capped per deposit, so start small.</p>
        </Callout>
      </Section>

      <Section slug="" id="get-familiar">
        <CardGrid slugs={["quick-start", "routes", "safety-score", "quotes", "match", "risks", "portfolio", "alerts"]} />
      </Section>

      <Section slug="" id="quick-links">
        <div className="grid gap-3 sm:grid-cols-2">
          <QuickLink href="/app" title="Launch app" line="Compare the routes and deposit" />
          <QuickLink href="/routes" title="Every route" line="Today's APY and Route score for each" />
          <QuickLink href="/app/portfolio" title="Portfolio" line="What your wallet holds and earned" />
          <QuickLink href="https://t.me/+I2pSaIdIykgwMDQ0" title="Telegram" line="Questions and news" external />
        </div>
      </Section>
    </>
  )
}
