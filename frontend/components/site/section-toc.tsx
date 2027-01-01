"use client"

import { useEffect, useState } from "react"

import { cn } from "@/lib/utils"

// "On this page": a page's sections, the one being read in teal ink. Docs and the blog's posts share it.
export function SectionToc({ sections, title = "On this page" }: { sections: { id: string; title: string }[]; title?: string }) {
  const [active, setActive] = useState<string | null>(null)

  useEffect(() => {
    setActive(sections[0]?.id ?? null)
    if (!sections.length) return
    // The section being read is the last one whose top has passed a line a third of the way down the screen
    const pick = () => {
      const line = window.innerHeight / 3
      let id = sections[0].id
      for (const section of sections) {
        const el = document.getElementById(section.id)
        if (el && el.getBoundingClientRect().top <= line) id = section.id
      }
      // At the very bottom the last section is the one in view, however short it is
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) id = sections[sections.length - 1].id
      setActive(id)
    }
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(pick)
    }
    pick()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
    }
  }, [sections])

  if (!sections.length) return null
  return (
    <nav aria-label={title}>
      <p className="label-caps mb-3">{title}</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              aria-current={active === section.id ? "location" : undefined}
              className={cn(
                "block border-l py-1.5 pl-3 text-small",
                active === section.id ? "border-teal text-teal" : "border-hairline text-muted-foreground hover:border-frame hover:text-foreground"
              )}
            >
              {section.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
