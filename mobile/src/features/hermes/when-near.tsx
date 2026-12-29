import { createContext, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { AccessibilityInfo, Dimensions, Platform, View } from 'react-native'

// Holds a heavy section back until it is about to be scrolled to, as the website's does
// (frontend/components/app/when-near.tsx). Picking another route with Details open used to build every section at once,
// the globe and the charts included, and ask for their data, most of it far below the screen.

const MARGIN = 400 // px before it comes into view
const SETTLE_MS = 120 // after the tap has been drawn and the card has jumped back to its top

type Check = () => void
interface Watch {
  add: (check: Check) => () => void
  check: Check
}

// The screen's scroll view makes one, calls check as it scrolls or its content changes size, and provides it below
export function createWatch(): Watch {
  const checks = new Set<Check>()
  return {
    add(check) {
      checks.add(check)
      return () => void checks.delete(check)
    },
    check: () => checks.forEach((check) => check()),
  }
}

export const NearContext = createContext<Watch | null>(null)

// height: about what the section measures, so the page keeps its length while it waits
export function WhenNear({ height, children }: { height: number; children: ReactNode }) {
  const watch = useContext(NearContext)
  const box = useRef<ComponentRef<typeof View>>(null)
  const [near, setNear] = useState(false)
  const show = near || !watch

  useEffect(() => {
    if (show) return
    let on = true
    let settled = false
    const check = () => {
      if (!settled) return
      box.current?.measureInWindow((_x, y, _width, tall) => {
        if (on && y < Dimensions.get('window').height + MARGIN && y + tall > -MARGIN) setNear(true)
      })
    }
    const timer = setTimeout(() => {
      settled = true
      check()
    }, SETTLE_MS)
    // TalkBack moves from one thing to the next, so it would step over a section that isn't there yet.
    // The web preview always answers yes, so it isn't asked there.
    AccessibilityInfo.isScreenReaderEnabled()
      .then((reading) => {
        if (on && reading && Platform.OS !== 'web') setNear(true)
      })
      .catch(() => {})
    const remove = watch.add(check)
    return () => {
      on = false
      clearTimeout(timer)
      remove()
    }
  }, [show, watch])

  // No box of its own once it shows: a section with nothing to say leaves no gap
  if (show) return children
  return <View ref={box} collapsable={false} style={{ height }} />
}
