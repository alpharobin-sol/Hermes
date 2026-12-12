import type React from "react"

import { DocsMobileNav, DocsPager, DocsSearch, DocsSidebar, DocsToc } from "@/components/docs/docs-shell"
import { sidebarRestoreScript } from "@/components/sidebar/sidebar-restore"

// The Docs shell, after Aave's docs: the grouped pages on the left, the page in the middle, "On this page" on the
// right from 1280px. Below 960px a bar under the header holds the current page and search, and opens the pages in a
// drawer from the left. The sidebar starts at 960px, not the app's 1024, so a phone in desktop mode (Chrome and
// Firefox lay it out 980px wide) gets the pages beside the page, as a computer does (owner's ask, 6 Dec 2026). Docs stand
// alone at /docs (owner's call, 6 Dec 2026), outside the app, with the site's header and footer, and span the app's
// wide frame: the pages at the screen's left edge and the page centred at a reading width. The sidebar folds to a rail
// of icons (owner's ask, 6 Dec 2026), and its column follows its width, so the page re-centres in the room it leaves.
export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-frame">
      <DocsMobileNav />
      <div className="min-[60rem]:grid min-[60rem]:grid-cols-[auto_minmax(0,1fr)] min-[60rem]:gap-12 xl:grid-cols-[auto_minmax(0,1fr)_200px] xl:gap-10">
        <aside className="hidden min-[60rem]:block">
          {/* Under the header (76) and, before a scroll, the Seeker line over it (36): sized for both, so the fold row at
              its foot shows on load */}
          <div className="sticky top-[76px] h-[calc(100dvh-112px)] pb-6 pt-10">
            <DocsSidebar />
            <script dangerouslySetInnerHTML={{ __html: sidebarRestoreScript("docs", "docs-sidebar") }} />
          </div>
        </aside>
        <div className="min-w-0 pb-16 pt-8 md:pt-10">
          <article data-docs-article className="mx-auto max-w-[720px] select-text">
            {children}
          </article>
          <div className="mx-auto max-w-[720px]">
            <DocsPager />
          </div>
        </div>
        <aside className="hidden xl:block">
          <div className="sticky top-[76px] py-10">
            <DocsToc />
          </div>
        </aside>
      </div>
      <DocsSearch />
    </div>
  )
}
