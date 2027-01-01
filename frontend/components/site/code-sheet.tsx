import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

// Code on a sheet that is the page turned over: cream paper with umber ink on the dark page, umber with cream ink on the
// white one (globals.css, .code-sheet), so code never sinks into the page it is on. Landing page and Docs.
export function CodeSheet({ head, foot, large = false, children }: { head?: ReactNode; foot?: ReactNode; large?: boolean; children: string }) {
  const pad = large ? "px-5 md:px-7" : "px-4 md:px-5"
  return (
    <figure className="code-sheet m-0" data-large={large || undefined}>
      {head && <div className={cn("flex items-center gap-3 border-b border-(--sheet-line) text-small", pad, large ? "py-4" : "py-2.5")}>{head}</div>}
      <pre className={cn("m-0 overflow-x-auto font-mono text-small leading-loose text-(--sheet-ink)", pad, large ? "py-6 md:py-7 md:text-body md:leading-loose" : "py-4")}>
        <code>{ink(children)}</code>
      </pre>
      {foot && <figcaption className={cn("border-t border-(--sheet-line) py-4 text-small text-(--sheet-quiet)", pad)}>{foot}</figcaption>}
    </figure>
  )
}

// A comment on its own line, a name, a piece of text, then a number on its own after a colon. Everything else keeps the
// sheet's ink.
const PARTS = /^([ \t]*(?:\/\/|#).*)$|("(?:[^"\\\n]|\\.)*")(?=\s*:)|("(?:[^"\\\n]|\\.)*")|(?<=:\s*)(-?\d+(?:\.\d+)?)(?=[\s,}\]])/gm

function ink(code: string): ReactNode[] {
  const out: ReactNode[] = []
  let from = 0
  for (const found of code.matchAll(PARTS)) {
    const at = found.index
    if (at > from) out.push(code.slice(from, at))
    const colour = found[1] ? "text-(--sheet-quiet)" : found[2] ? "text-(--sheet-key)" : found[3] ? "text-(--sheet-text)" : "text-(--sheet-number)"
    out.push(
      <span key={at} className={colour}>
        {found[0]}
      </span>
    )
    from = at + found[0].length
  }
  out.push(code.slice(from))
  return out
}
