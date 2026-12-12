import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"
import { ArrowUpRight, Info, TriangleAlert } from "lucide-react"

import { cn } from "@/lib/utils"
import { docHref, docPage } from "@/lib/docs"

// The parts every Docs page is made of: its title, sections with headings from lib/docs.ts, notes, tables, steps and
// cards. Server components, so the words are in the HTML for search engines and Tala.

export const LINK = "font-medium text-ink underline underline-offset-2"

export function docMetadata(slug: string): Metadata {
  const page = docPage(slug)
  return {
    title: slug ? `${page.title} · Hermes Docs` : "Docs · Hermes",
    description: page.description,
    alternates: { canonical: docHref(slug) },
  }
}

// The group in Roman capitals, the page title and its lead, over a rule
export function DocTitle({ slug, children }: { slug: string; children: ReactNode }) {
  const page = docPage(slug)
  return (
    <header className="border-b border-hairline pb-6">
      <p className="eyebrow">{page.group}</p>
      <h1 className="mt-2 font-display text-display-sm font-bold md:text-display">{slug ? page.title : "Hermes Docs"}</h1>
      <div className="mt-3 text-lead text-muted-foreground">{children}</div>
    </header>
  )
}

// A section whose heading comes from the page's entry in lib/docs.ts, so the sidebar, search and "On this page" match
export function Section({ slug, id, children }: { slug: string; id: string; children: ReactNode }) {
  const section = docPage(slug).sections.find((s) => s.id === id)
  if (!section) throw new Error(`No section "${id}" on docs page "${slug}"`)
  return (
    <section id={id} data-docs-section className="mt-12 scroll-mt-28 first:mt-10">
      <h2 className="font-display text-heading font-bold">{section.title}</h2>
      <div className="mt-3 flex flex-col gap-4 text-body text-foreground">{children}</div>
    </section>
  )
}

export function H3({ children }: { children: ReactNode }) {
  return <h3 className="mt-2 text-lead font-semibold">{children}</h3>
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-gilt">{children}</ul>
}

// A note beside the text: "note" for a pointer, "warning" for a risk
export function Callout({ tone = "note", children }: { tone?: "note" | "warning"; children: ReactNode }) {
  const Icon = tone === "warning" ? TriangleAlert : Info
  return (
    <div
      className={cn(
        "flex gap-3 rounded-row border px-4 py-3 text-body",
        tone === "warning" ? "border-warning-line bg-warning-surface" : "border-ink-line bg-ink-surface"
      )}
    >
      <Icon className={cn("mt-1 size-4 shrink-0", tone === "warning" ? "text-warning" : "text-ink")} aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-2">{children}</div>
    </div>
  )
}

// A table in a frame: the head in small capitals, rows split by hairlines. Wide tables scroll inside their frame.
// wide: a table with four long columns keeps 640px on a phone and scrolls inside its box, so no column shrinks to a word
export function Table({ head, rows, wide }: { head: string[]; rows: ReactNode[][]; wide?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-field border border-hairline">
      <table className={cn("w-full border-collapse text-left text-small", wide && "min-w-[640px] sm:min-w-0")}>
        <thead className="bg-secondary/50">
          <tr>
            {head.map((cell) => (
              <th key={cell} scope="col" className="label-caps px-4 py-3 align-bottom sm:whitespace-nowrap">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-hairline">
              {row.map((cell, j) => (
                <td key={j} className={cn("px-4 py-3 align-top", j === 0 && "font-semibold sm:whitespace-nowrap")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Code to copy: a block on the card's fill in the system's monospace, its language over it. Long lines scroll inside.
export function Code({ label, children }: { label?: string; children: string }) {
  return (
    <figure className="m-0 overflow-hidden rounded-field bg-card">
      {label && <figcaption className="label-caps px-4 pt-3 text-muted-foreground">{label}</figcaption>}
      <pre className="m-0 overflow-x-auto px-4 py-3 font-mono text-small text-foreground">
        <code>{children}</code>
      </pre>
    </figure>
  )
}

// A name from the code inside a sentence
export function C({ children }: { children: ReactNode }) {
  return <code className="rounded-tile bg-card px-1.5 py-0.5 font-mono text-small">{children}</code>
}

const NUMERALS = ["I", "II", "III", "IV", "V", "VI"]

// Steps numbered in Roman numerals, as everywhere in Hermes
export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="m-0 flex list-none flex-col p-0">
      {items.map((item, i) => (
        <li key={i} className="flex gap-4 border-t border-hairline py-4 first:border-t-0 first:pt-1">
          <span className="w-8 shrink-0 font-display text-title font-bold text-ornament">{NUMERALS[i]}</span>
          <div className="min-w-0 pt-0.5">{item}</div>
        </li>
      ))}
    </ol>
  )
}

// A card for another page: its icon, title and one line
export function DocCard({ slug }: { slug: string }) {
  const page = docPage(slug)
  const Icon = page.icon
  return (
    <Link
      href={docHref(slug)}
      className="flex items-center gap-4 rounded-card border border-hairline bg-card p-4 hover:border-frame hover:bg-secondary/60"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-tile border border-hairline bg-secondary text-ornament">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block text-body font-semibold text-foreground">{page.title}</span>
        <span className="block text-small text-muted-foreground">{page.summary}</span>
      </span>
    </Link>
  )
}

export function CardGrid({ slugs }: { slugs: string[] }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {slugs.map((slug) => (
        <DocCard key={slug} slug={slug} />
      ))}
    </div>
  )
}

// A plain link out, with the arrow every way out of Hermes carries
export function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
      {children}
    </a>
  )
}

export function QuickLink({ href, title, line, external }: { href: string; title: string; line: string; external?: boolean }) {
  const body = (
    <>
      <span className="min-w-0">
        <span className="block text-body font-semibold text-foreground">{title}</span>
        <span className="block text-small text-muted-foreground">{line}</span>
      </span>
      <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </>
  )
  const className =
    "flex items-center justify-between gap-4 rounded-field border border-hairline bg-card px-4 py-3 hover:border-frame hover:bg-secondary/60"
  return external ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {body}
    </a>
  ) : (
    <Link href={href} className={className}>
      {body}
    </Link>
  )
}
