import type { Metadata } from "next"

import { NotFoundContent } from "../not-found"

export const metadata: Metadata = {
  title: "Page not found · Hermes",
  robots: { index: false },
}

// A site page that isn't there, such as a route that has left the list: the site's header and footer are already on
export default function SiteNotFound() {
  return <NotFoundContent />
}
