import { useRef } from "react"

// Hands the keyboard back to whatever opened a dialog or sheet once it closes. Radix does that only for its own
// Trigger, and Hermes opens its dialogs from state, so focus fell to the top of the page.
export function useReturnFocus(props: { onOpenAutoFocus?: (event: Event) => void; onCloseAutoFocus?: (event: Event) => void }) {
  const opener = useRef<HTMLElement | null>(null)
  return {
    onOpenAutoFocus: (event: Event) => {
      const from = document.activeElement
      // Opened twice in a row (React's development double mount), focus already sits inside: keep the first opener
      const inside = event.target instanceof Node && event.target.contains(from)
      if (from instanceof HTMLElement && !inside) opener.current = from
      props.onOpenAutoFocus?.(event)
    },
    onCloseAutoFocus: (event: Event) => {
      props.onCloseAutoFocus?.(event)
      const to = opener.current
      if (event.defaultPrevented || !to?.isConnected || to === document.body) return
      event.preventDefault()
      to.focus({ preventScroll: true })
    },
  }
}
