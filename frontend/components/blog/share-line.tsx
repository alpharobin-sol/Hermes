"use client"

import { useEffect, useState } from "react"
import { Check, Link2 } from "lucide-react"

import { XGlyph } from "@/components/app/layout/social-links"

// Share a post: on X, or copy its link
export function ShareLine({ title, url }: { title: string; url: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      // The browser refused: the link is still in the address bar
    }
  }

  return (
    <div role="group" aria-label="Share" className="flex flex-wrap items-center gap-2">
      <a
        href={`https://x.com/intent/post?${new URLSearchParams({ text: title, url })}`}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-soft pill-36 gap-2 text-small"
      >
        <XGlyph className="size-3.5" />
        Post on X
      </a>
      <button type="button" onClick={copy} className="btn-soft pill-36 gap-2 text-small">
        {copied ? <Check className="size-4" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
        <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
      </button>
    </div>
  )
}
