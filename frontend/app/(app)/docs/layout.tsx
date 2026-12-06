import type React from "react"

import { DocsMobileNav, DocsPager, DocsSearch, DocsSidebar, DocsToc } from "@/components/docs/docs-shell"

// The Docs shell, after Aave's docs: the grouped pages on the left, the page in the middle, "On this page" on the
// right from 1280px. Below 1024px a bar under the header holds the current page, the page list and search.
export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 md:px-8">
      <DocsMobileNav />
      <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-12 xl:grid-cols-[220px_minmax(0,1fr)_184px] xl:gap-10">
        <aside className="hidden lg:block">
          <div className="sticky top-[76px] max-h-[calc(100dvh-76px)] overflow-y-auto py-10 pr-1">
            <DocsSidebar />
          </div>
        </aside>
        <div className="min-w-0 pb-16 pt-8 md:pt-10">
          <article data-docs-article className="max-w-[680px] select-text">
            {children}
          </article>
          <div className="max-w-[680px]">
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
