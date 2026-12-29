import { Mark } from "./mark"
import { SocialLinks } from "./social-links"

// The app's footer: the mark, the copyright, and the X and Telegram links (owner's calls, 29 Dec 2026). Terms,
// Privacy, Cookie settings, Status, Brand and $HERMES stay in the site's footer and Docs.
export function AppFooter() {
  return (
    <footer className="mt-auto">
      <div className="app-frame flex flex-wrap items-center justify-between gap-4 pb-9 pt-7">
        <div className="flex items-center gap-3">
          <Mark className="h-[22px]" />
          <span className="text-small text-muted-foreground">© {new Date().getFullYear()} Hermes</span>
        </div>
        <SocialLinks />
      </div>
    </footer>
  )
}
