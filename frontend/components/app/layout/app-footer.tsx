import { SocialLinks } from "./social-links"

// The app's footer is the X and Telegram links alone (owner's call, 29 Dec 2026: "clear everything there except the
// X and TG icon"). Terms, Privacy, Cookie settings, Status, Brand and $HERMES stay in the site's footer and Docs.
export function AppFooter() {
  return (
    <footer className="mt-auto">
      <div className="app-frame flex justify-center pb-9 pt-7 lg:justify-end">
        <SocialLinks />
      </div>
    </footer>
  )
}
