import { Smartphone } from "lucide-react"

import { cn } from "@/lib/utils"
import { seekerStoreUrl } from "@/lib/seeker"

// A line over the site's header about Hermes for Android (owner's ask, 12 Dec 2026: "a banner that says Hermes is live
// on Seeker"). It says live only once the dApp Store link is set (lib/seeker.ts): until Solana Mobile approves the
// app, it says the app is coming. Drawn on the server, so it costs the page no script.
export function SeekerBanner({ wide = false }: { wide?: boolean }) {
  const url = seekerStoreUrl()
  return (
    <aside aria-label="Hermes for Android" className="bg-secondary">
      <div className={cn(wide ? "app-frame" : "site-frame", "flex items-center justify-center gap-2 py-2 text-center text-small text-foreground")}>
        <Smartphone className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        {url ? (
          <p className="min-w-0">
            <span className="font-semibold">Hermes is live on Seeker</span>
            <span aria-hidden="true" className="text-muted-foreground">
              {" "}
              ·{" "}
            </span>
            <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold text-foreground underline underline-offset-2 transition-colors duration-150 hover:text-muted-foreground">
              Get the app<span aria-hidden="true"> ↗</span>
              <span className="sr-only"> on the Solana dApp Store (opens in a new tab)</span>
            </a>
          </p>
        ) : (
          <p className="min-w-0">
            <span className="font-semibold">Hermes for Android</span> is coming to Seeker
          </p>
        )}
      </div>
    </aside>
  )
}
