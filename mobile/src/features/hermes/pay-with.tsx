import { useEffect, useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'

import { HERMES_SITE, type Route } from './api'
import { amountText } from './format'
import { DECIMALS, MINTS, type DepositToken } from './routes'
import { fonts, type, useTheme } from './theme'
import { LabelCaps, TokenMark, Txt } from './ui'

// Pay with (Engine III), as on the website (frontend/components/app/pay-with.tsx): deposit into a route with another
// token than its own, SOL into a USDC route or USDC into a SOL route. The amount stays in the route's token, so the
// caps and quotes read as before; Hermes works out what to pay. A route that puts a token in the wallet (staking
// tokens, Jupiter Lend) is one Jupiter swap straight into it. A position (Kamino Lend, Kamino vaults, Project 0) is a
// swap and the deposit, in one signature where they fit, else two. The estimate here is an exact-out quote the phone
// takes from Jupiter itself; the review shows the API's own quote, the one it builds.

const JUPITER_QUOTE = 'https://lite-api.jup.ag/swap/v1/quote'
const DEBOUNCE_MS = 400
const MAX_RESET_WAIT_MS = 3000
// The share buttons ask for a little less than the balance buys, so the API's own quote a moment later still fits
const QUICK_MARGIN = 0.995

const toRaw = (amount: number, token: DepositToken) => BigInt(Math.floor(amount * 10 ** DECIMALS[token]))
const floorTo = (value: number, places: number) => Math.floor(value * 10 ** places) / 10 ** places
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function jupiterQuote(
  input: DepositToken,
  output: DepositToken,
  raw: bigint,
  mode: 'ExactIn' | 'ExactOut',
  signal?: AbortSignal,
): Promise<{ inAmount: number; outAmount: number } | null> {
  if (input === output || raw <= BigInt(0)) return null
  const params = new URLSearchParams({
    inputMint: MINTS[input],
    outputMint: MINTS[output],
    amount: raw.toString(),
    swapMode: mode,
    slippageBps: '50',
  })
  let res = await fetch(`${JUPITER_QUOTE}?${params}`, { signal })
  // Over the limit: wait for Jupiter's reset (at most 3 seconds) and try once more
  if (res.status === 429) {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000
    await wait(Number.isFinite(reset) && reset > Date.now() ? Math.min(MAX_RESET_WAIT_MS, reset - Date.now()) : 1500)
    res = await fetch(`${JUPITER_QUOTE}?${params}`, { signal })
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.inAmount || !json?.outAmount) throw new Error('No price right now')
  return {
    inAmount: Number(json.inAmount) / 10 ** DECIMALS[input],
    outAmount: Number(json.outAmount) / 10 ** DECIMALS[output],
  }
}

export interface PayEstimate {
  amount: number | null // what the deposit costs in the token paid with, about
  status: 'idle' | 'loading' | 'ready' | 'error'
}

const IDLE: PayEstimate = { amount: null, status: 'idle' }

// About what `amount` of the route's token costs in the token paid with, a moment after typing stops
export function usePayEstimate(pay: DepositToken | null, token: DepositToken, amount: number): PayEstimate {
  // Each answer is kept with what it priced, so a new amount reads as loading until its own answer lands
  const key = pay && pay !== token && amount > 0 ? `${pay}:${token}:${amount}` : null
  const [answer, setAnswer] = useState<{ key: string; estimate: PayEstimate } | null>(null)
  useEffect(() => {
    if (!key || !pay) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      jupiterQuote(pay, token, toRaw(amount, token), 'ExactOut', controller.signal)
        .then((quote) => setAnswer({ key, estimate: quote ? { amount: quote.inAmount, status: 'ready' } : IDLE }))
        .catch(() => {
          if (!controller.signal.aborted) setAnswer({ key, estimate: { amount: null, status: 'error' } })
        })
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [key, pay, token, amount])
  if (!key) return IDLE
  if (answer?.key === key) return answer.estimate
  return { amount: answer?.estimate.amount ?? null, status: 'loading' }
}

// A share of what can be paid, in the route's token: what it buys on Jupiter, a little under. Null without a price.
export async function payQuickAmount(
  pay: DepositToken,
  token: DepositToken,
  spendable: number,
  share: number,
): Promise<number | null> {
  if (spendable <= 0) return 0
  try {
    const quote = await jupiterQuote(pay, token, toRaw(spendable * share, pay), 'ExactIn')
    return quote ? floorTo(quote.outAmount * QUICK_MARGIN, token === 'SOL' ? 4 : 2) : null
  } catch {
    return null
  }
}

// "Pay with": the route's own token first, then the other. A row like the amount's label and a toggle of token pills,
// then, while paying with the other token, about what it costs and how many signatures it takes.
export function PayWithPicker({
  route,
  token,
  options,
  pay,
  onPay,
  estimate,
  steps,
}: {
  route: Route
  token: DepositToken
  options: DepositToken[]
  pay: DepositToken | null
  onPay: (token: DepositToken | null) => void
  estimate: PayEstimate
  steps: 1 | 2 | null
}) {
  const { c } = useTheme()
  // A route whose token sits in the wallet (staking, Jupiter Lend) is one swap into it. A position takes a swap and a
  // deposit, in one signature when they fit together.
  const held = !!route.receipt
  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          minHeight: 36,
          paddingHorizontal: 4,
        }}
      >
        <LabelCaps>Pay with</LabelCaps>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Pay with"
          style={{ flexDirection: 'row', gap: 2, padding: 2, borderRadius: 18, backgroundColor: c.background }}
        >
          {options.map((option) => {
            const own = option === token
            const on = own ? !pay : pay === option
            return (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={own ? `${option}, the route's own token` : option}
                onPress={() => onPay(own ? null : option)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  height: 32,
                  borderRadius: 16,
                  paddingLeft: 6,
                  paddingRight: 13,
                  backgroundColor: on ? c.card : 'transparent',
                }}
              >
                <TokenMark token={option} size={20} />
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={{ ...type.small, fontFamily: fonts.medium, color: on ? c.foreground : c.muted }}
                >
                  {option}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </View>
      {pay ? (
        <Txt muted style={{ ...type.small, paddingHorizontal: 4 }}>
          {estimate.status === 'ready' && estimate.amount !== null ? (
            <>
              {'You pay about '}
              <Txt style={{ ...type.small, fontFamily: fonts.medium }}>
                {`${amountText(estimate.amount, pay === 'SOL' ? 4 : 2)} ${pay}`}
              </Txt>
              {'. '}
            </>
          ) : null}
          {estimate.status === 'loading' ? `Pricing it in ${pay}... ` : null}
          {estimate.status === 'error' ? `No ${pay} price right now. The review shows it. ` : null}
          {held
            ? `Swapped into ${route.receipt} on Jupiter: one signature. `
            : steps === 2
              ? `Swapped to ${token} on Jupiter, then deposited: two signatures. `
              : `Swapped to ${token} on Jupiter and deposited: one signature. `}
          <Text
            accessibilityRole="link"
            style={{ ...type.small, color: c.muted, textDecorationLine: 'underline' }}
            onPress={() => void Linking.openURL(`${HERMES_SITE}/docs/pay-with`)}
          >
            How it works
          </Text>
        </Txt>
      ) : null}
    </View>
  )
}
