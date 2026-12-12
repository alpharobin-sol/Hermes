import { useIsFocused } from 'expo-router'
import { useEffect, useState, type ComponentRef, type RefObject } from 'react'
import { AppState, Dimensions, View } from 'react-native'

import type { PegToken } from './api'
import { FactTile, signedPercent, type MarketFact } from './route-facts'
import { fetchLivePeg, type LivePeg } from './route-data'
import { tabular, type, useTheme } from './theme'
import { Txt } from './ui'

// A staking token's market price against its value, kept live while it is on screen, as on the website
// (frontend/components/app/live-peg.tsx). It starts from CoinGecko's minute price, then asks the API every 5 seconds while
// the section is in view, the page is open and the app is in front. The API holds CoinGecko's price stream for the
// tokens people are watching, so the answer is about 10 seconds old at most; until the stream has the token, or while it
// is paused, the minute price answers and says so. Nothing is asked while the section is off screen.

const POLL_MS = 5_000

const PEG_WATCH = -0.005
const PEG_BELOW = -0.01

function tone(gap: number | null): MarketFact['tone'] {
  if (gap === null) return undefined
  if (gap <= PEG_BELOW) return 'critical'
  if (gap <= PEG_WATCH) return 'warning'
  return undefined
}

type PegLike = Pick<PegToken, 'value' | 'market' | 'marketStale' | 'gap'>

// The site's words for the cell, shared by the minute price and each live answer
export function pegMarketFact(peg: PegLike, symbol: string): MarketFact {
  return peg.marketStale
    ? {
        label: 'Market price',
        value: 'Stale',
        note: `CoinGecko’s last price is over 6 hours old: almost no one trades ${symbol} now, so Hermes doesn’t judge it`,
      }
    : {
        label: 'Market price',
        value: signedPercent(peg.gap),
        note:
          peg.market !== null && peg.value !== null
            ? `${peg.market.toFixed(4)} SOL on the market, ${peg.value.toFixed(4)} SOL behind it in its pool`
            : 'Against the SOL behind it in its pool',
        tone: tone(peg.gap),
      }
}

/**
 * The live answer for a route while `section` is on screen. Off screen, in the background or on another page, it asks
 * nothing and keeps the last answer.
 */
export function useLivePeg(
  routeId: string,
  section: RefObject<ComponentRef<typeof View> | null>,
  enabled: boolean,
): LivePeg | null {
  const focused = useIsFocused()
  const [live, setLive] = useState<LivePeg | null>(null)

  useEffect(() => {
    if (!enabled || !focused) return
    let stopped = false
    let busy = false
    const ask = () => {
      const node = section.current
      if (busy || !node || AppState.currentState !== 'active') return
      node.measureInWindow((_x, y, _w, h) => {
        const screen = Dimensions.get('window').height
        if (stopped || !(h > 0) || y >= screen || y + h <= 0) return
        busy = true
        fetchLivePeg(routeId)
          .then((peg) => {
            if (!stopped && peg && typeof peg.state === 'string') setLive(peg)
          })
          .catch(() => {
            // keep the last price: the next round asks again
          })
          .finally(() => {
            busy = false
          })
      })
    }
    const first = setTimeout(ask, 400)
    const timer = setInterval(ask, POLL_MS)
    return () => {
      stopped = true
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [routeId, section, enabled, focused])

  return live
}

const clock = (iso: string, seconds: boolean) =>
  new Date(iso).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' as const } : {}),
  })

// The market price cell: CoinGecko's minute price until a live answer comes, then each answer as it lands, named
export function LivePriceTile({ base, live, symbol }: { base: PegLike | null; live: LivePeg | null; symbol: string }) {
  const { c } = useTheme()
  const shown = live ?? base
  if (!shown) return null
  const fact = pegMarketFact(shown, symbol)
  const streaming = live?.source === 'stream' && !live.marketStale
  return (
    <FactTile
      fact={fact}
      corner={
        streaming ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.success }} />
            <Txt muted style={type.micro}>
              Live
            </Txt>
          </View>
        ) : null
      }
      foot={
        live?.marketAt && !live.marketStale ? (
          <Txt muted style={[type.micro, tabular]}>
            {streaming
              ? `CoinGecko’s price stream, ${clock(live.marketAt, true)}`
              : `CoinGecko’s minute price, ${clock(live.marketAt, false)}`}
          </Txt>
        ) : null
      }
    />
  )
}
