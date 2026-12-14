import Link from "next/link"
import { Smartphone } from "lucide-react"

import { cn } from "@/lib/utils"
import { seekerStoreUrl } from "@/lib/seeker"

// A line over the site's header about Hermes for Android (owner's ask, 12 Dec 2026: "a banner that says Hermes is live
// on Seeker"). The app is in the Solana dApp Store since 13 Dec 2026, so it says live and opens /seeker, which takes an
// Android phone into the store's listing and tells everyone else how to find it (lib/seeker.ts). Drawn on the server,
// so it costs the page no script.
export function SeekerBanner({ wide = false }: { wide?: boolean }) {
  const url = seekerStoreUrl()
  const external = url.startsWith("https:")
  const linkClass = "font-semibold text-ink underline underline-offset-2 transition-colors duration-150 hover:text-foreground"
  return (
    <aside aria-label="Hermes for Android" className="bg-secondary">
      <div className={cn(wide ? "app-frame" : "site-frame", "flex items-center justify-center gap-2 py-2 text-center text-small text-foreground")}>
        <Smartphone className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className="min-w-0">
          <span className="font-semibold">Hermes is live on Seeker</span>
          <span aria-hidden="true" className="text-muted-foreground">
            {" "}
            ·{" "}
          </span>
          {external ? (
            <a href={url} target="_blank" rel="noopener noreferrer" className={linkClass}>
              Get the app<span aria-hidden="true"> ↗</span>
              <span className="sr-only"> on the Solana dApp Store (opens in a new tab)</span>
            </a>
          ) : (
            <Link href={url} className={linkClass}>
              Get the app<span aria-hidden="true"> ↗</span>
              <span className="sr-only"> for Android</span>
            </Link>
          )}
        </p>
      </div>
    </aside>
  )
}
