import Link from "next/link"

import { cn } from "@/lib/utils"
import { seekerStoreUrl } from "@/lib/seeker"

// A line over the site's header about Hermes for Android (owner's ask, 12 Dec 2026: "a banner that says Hermes is live
// on Seeker"). The app is in the Solana dApp Store since 13 Dec 2026, so it says live and opens /seeker, which takes an
// Android phone into the store's listing and tells everyone else how to find it (lib/seeker.ts). Drawn on the server,
// so it costs the page no script. Quiet on purpose: the page's own ground and muted words, no band and no icon.
export function SeekerBanner({ wide = false }: { wide?: boolean }) {
  const url = seekerStoreUrl()
  const external = url.startsWith("https:")
  const linkClass = "font-medium text-foreground transition-colors duration-150 hover:text-teal"
  return (
    <aside aria-label="Hermes for Android">
      <div className={cn(wide ? "app-frame" : "site-frame", "flex items-center justify-center gap-2 pb-0.5 pt-2 text-center text-small text-muted-foreground")}>
        <p className="min-w-0">
          Hermes is live on Seeker<span aria-hidden="true">{" · "}</span>
          {external ? (
            <a href={url} target="_blank" rel="noopener noreferrer" className={linkClass}>
              Get the app
              <span className="sr-only"> on the Solana dApp Store (opens in a new tab)</span>
            </a>
          ) : (
            <Link href={url} className={linkClass}>
              Get the app
              <span className="sr-only"> for Android</span>
            </Link>
          )}
        </p>
      </div>
    </aside>
  )
}
