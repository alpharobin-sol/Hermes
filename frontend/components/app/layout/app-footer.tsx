import Link from "next/link"

import { Mark } from "./mark"
import { SocialLinks } from "./social-links"
import { CookieSettingsButton } from "@/components/consent/consent-banner"

export function AppFooter() {
  return (
    <footer className="mt-auto">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 pb-9 pt-7 md:px-8">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex items-center gap-3">
            <Mark className="h-[22px]" />
            <span className="text-small text-muted-foreground">© {new Date().getFullYear()} Hermes</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-small">
            <Link href="/app/docs/terms" className="text-muted-foreground transition-colors hover:text-foreground">
              Terms
            </Link>
            <Link href="/app/docs/privacy" className="text-muted-foreground transition-colors hover:text-foreground">
              Privacy
            </Link>
            <Link href="/app/docs/cookies" className="text-muted-foreground transition-colors hover:text-foreground">
              Cookie policy
            </Link>
            <CookieSettingsButton className="text-muted-foreground transition-colors hover:text-foreground" />
            <Link href="/brand" className="text-muted-foreground transition-colors hover:text-foreground">
              Brand
            </Link>
          </div>
        </div>

        <SocialLinks />
      </div>
    </footer>
  )
}
