import type { KeyboardEvent } from "react"

// What a screen reader is told as a transaction moves along: the quote, each step, how it ended. It stays on the page
// from the start, since a line that arrives together with its box is often never read out.
export function Spoken({ children }: { children: string }) {
  return (
    <p role="status" className="sr-only">
      {children}
    </p>
  )
}

// A radio group is one stop for Tab: the arrow keys move between its choices and pick, as native radio buttons do.
// With pick off they only move, for a list where picking also closes it.
export function radioKeys(event: KeyboardEvent<HTMLElement>, pick = true) {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
  if (!step || event.altKey || event.ctrlKey || event.metaKey) return
  const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')]
  const at = radios.indexOf(document.activeElement as HTMLButtonElement)
  if (at < 0) return
  event.preventDefault()
  const next = radios[(at + step + radios.length) % radios.length]
  next.focus()
  if (pick) next.click()
}

// Tab lands on the picked choice, or on the first one while none is picked
export function radioTab(picked: boolean, index: number, nonePicked = false) {
  return picked || (nonePicked && index === 0) ? 0 : -1
}
