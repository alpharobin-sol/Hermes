import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Linking, Text, View } from 'react-native'

import { useQuoteTracking } from '@/features/hermes/analytics'
import { HERMES_SITE } from '@/features/hermes/api'
import { edgeText } from '@/features/hermes/router-label'
import { usePeg } from '@/features/hermes/data'
import { gapText } from '@/features/hermes/format'
import { PriceCheckRow } from '@/features/hermes/market-check'
import {
  afterTransaction,
  exact,
  MaybeSent,
  percent,
  Positions,
  reportLanding,
  signAndSendOne,
  swapLabel,
  tokenChoices,
  usePortfolio,
  type HeldPosition,
  type WithdrawFinish,
  type WithdrawParams,
  type WithdrawQuoteFull,
} from '@/features/hermes/positions'
import { AmountInput, TokenToggle } from '@/features/hermes/positions-ui'
import { Amount, SeamArrow, Side, SolscanLink } from '@/features/hermes/sign'
import { errorText, followTransaction, isDeclined } from '@/features/hermes/solana'
import { fonts, radius, tabular, type, useTheme } from '@/features/hermes/theme'
import {
  Button,
  Field,
  Loading,
  Logo,
  Notice,
  Page,
  Plaque,
  Row,
  Segmented,
  Serif,
  StatePill,
  Txt,
  stepWords,
  useSpoken,
} from '@/features/hermes/ui'

// Takes a position out, as Portfolio's Withdraw does on the website (frontend/components/app/withdraw-dialog.tsx): a
// staking token swaps back to SOL on Jupiter, a lending position comes back through the protocol's own withdrawal. Paid
// out in another token (USDC from a SOL route, SOL from a USDC route): a token in the wallet (a staking token, a jl
// token) is one Jupiter swap into it; a position (Kamino, Project 0) is the protocol's withdrawal and the swap, in one
// transaction when they fit, else the withdrawal, then once it lands the swap of what it paid in. If step 2 fails, what
// step 1 paid out waits in the wallet. Hermes builds and simulates each transaction, your wallet signs and sends it.

type Status =
  | 'ready'
  | 'building'
  | 'signing' // step 1, or the only step
  | 'confirming'
  | 'finishing' // building step 2 from what step 1 paid in
  | 'step2-signing'
  | 'step2-confirming'
  | 'step2-error'
  | 'success'
  | 'error'
  | 'unknown' // the wallet stopped after it had the transaction, or it never showed on chain: it may have gone out

type Share = '0.25' | '0.5' | '1'

const SHARES: { value: Share | ''; label: string }[] = [
  { value: '0.25', label: '25%' },
  { value: '0.5', label: '50%' },
  { value: '1', label: 'Max' },
]

const DEBOUNCE_MS = 400

export default function WithdrawScreen() {
  const { c } = useTheme()
  const { id } = useLocalSearchParams<{ id: string }>()
  const { account, signAndSendTransaction } = useMobileWallet()
  const queryClient = useQueryClient()
  const owner = account?.address

  const portfolio = usePortfolio(owner)
  const peg = usePeg()
  const token = peg.data?.tokens.find((t) => t.id === id)
  // The position as it stood when the screen opened: once it is withdrawn, Portfolio's next read drops it
  const live = portfolio.data?.positions.find((p) => p.routeId === id && p.holding.amount > 0)
  const [pinned, setPinned] = useState<HeldPosition | null>(null)
  if (live && !pinned) setPinned(live)
  const position = pinned ?? live ?? null

  // Lending counts in the route's token, a staking token or vault in what the wallet holds (the website's rule)
  const lending = position?.category === 'lending'
  const unit = position ? (lending ? position.token : position.holding.symbol) : ''
  const heldStart = position ? (lending ? (position.value ?? 0) : position.holding.amount) : 0

  const [share, setShare] = useState<Share | ''>('1')
  const [typed, setTyped] = useState('')
  const all = share === '1'
  const [receive, setReceive] = useState<string | null>(null)
  const into = receive ?? position?.token ?? ''
  const other = position ? into !== position.token : false

  const [status, setStatus] = useState<Status>('ready')
  // In-app events (features/hermes/analytics.ts): a quote asked for, and left unsigned if it closes before signing
  useQuoteTracking('withdraw', id, status)
  const [error, setError] = useState<string | null>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [step1, setStep1] = useState<string | null>(null) // step 1's signature, once it is confirmed
  const [finish, setFinish] = useState<WithdrawFinish | null>(null)
  const [built, setBuilt] = useState<WithdrawQuoteFull | null>(null) // the quote step 1 was built from
  const sent = useRef<WithdrawParams | null>(null) // what step 1 was built for: step 2 asks for the same
  // Set when the screen closes, so a step still in flight stops quietly
  const gone = useRef(false)
  useEffect(
    () => () => {
      gone.current = true
    },
    [],
  )

  // The amount as typed, or the share picked; a quote waits a moment after typing stops
  const amount = share && share !== '1' ? trimAmount(heldStart * Number(share)) : typed
  const [settled, setSettled] = useState(amount)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(amount), DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [amount])
  const wanted = all || Number(settled) > 0
  const typing = !all && amount !== settled
  const params: WithdrawParams | null =
    owner && position
      ? {
          routeId: id,
          userPublicKey: owner,
          ...(all ? { all: true } : { amount: settled }),
          ...(other ? { receive: into } : {}),
        }
      : null

  const locked = !['ready', 'error'].includes(status) || step1 !== null
  const quote = useQuery({
    queryKey: ['withdraw-quote', id, owner, all ? 'all' : settled, into],
    queryFn: () => Positions.withdrawQuote(params!),
    enabled: Boolean(params && wanted) && !locked,
    refetchInterval: 15_000,
    retry: false,
  })
  // Once signing starts, the quote step 1 was built from; before, the live one for what's asked
  const q = locked && built ? built : wanted ? quote.data : undefined
  useSpoken(
    q ? `${all ? 'all' : settled}:${into}` : null,
    q ? `You get about ${exact(q.outAmount)} ${q.outputToken.symbol}.` : '',
  )
  useSpoken(status, stepWords(status, 'Withdrawal confirmed.'))
  const held = q ? Number(q.held) : heldStart

  // The protocol's withdrawal and a swap: in one transaction when both fit, else two signatures
  const chained = q?.method === 'withdraw-swap'
  const twoStep = chained && q?.steps === 2
  const swapped = q ? q.method !== 'direct' : false
  // Into another token, Hermes's own measure. Back to SOL, the sale against the pool value.
  const cost = q
    ? (q.cost ?? (q.value && Number(q.value) > 0 ? 1 - Number(q.outAmount) / Number(q.value) : null))
    : null
  const limited = q?.available !== null && q?.available !== undefined && Number(q.available) < held

  // How each send goes is reported for this withdrawal and its route (Engine IV)
  const reportTo = { kind: 'withdraw' as const, routeId: id }

  function landed() {
    setStatus('success')
    afterTransaction(queryClient)
  }

  function stopped(err: unknown, onError: Status) {
    if (gone.current) return
    if (err instanceof MaybeSent) {
      setError(err.message)
      setStatus('unknown')
      return
    }
    setError(isDeclined(err) ? 'You declined in your wallet. Nothing was sent.' : errorText(err))
    setStatus(onError)
  }

  // Step 2: the swap of what step 1 paid into the wallet, built from its confirmed transaction
  async function runStep2(step1Signature: string) {
    if (!sent.current) return
    try {
      setError(null)
      setStatus('finishing')
      const built = await Positions.withdrawFinish({ ...sent.current, signature: step1Signature })
      if (gone.current) return
      setFinish(built)
      setStatus('step2-signing')
      const sig = await signAndSendOne(signAndSendTransaction, built.transaction, built.usageId, reportTo)
      setSignature(sig)
      setStatus('step2-confirming')
      const landing = await followTransaction(sig, built.lastValidBlockHeight)
      reportLanding(built.usageId, reportTo, landing)
      if (gone.current) return
      if (landing === 'failed') throw new Error('The swap failed on chain. Nothing was swapped.')
      if (landing === 'expired') {
        setError('Hermes couldn’t confirm the swap landed. Check Solscan before you try again.')
        setStatus('unknown')
        return
      }
      landed()
    } catch (err) {
      stopped(err, 'step2-error')
    }
  }

  async function onWithdraw() {
    if (!params) return
    try {
      setError(null)
      setStatus('building')
      sent.current = params
      const result = await Positions.withdrawBuild(params)
      if (gone.current) return
      setBuilt(result.quote)
      setStatus('signing')
      const sig = await signAndSendOne(signAndSendTransaction, result.transaction, result.usageId, reportTo)
      setSignature(sig)
      setStatus('confirming')
      const landing = await followTransaction(sig, result.lastValidBlockHeight)
      reportLanding(result.usageId, reportTo, landing)
      if (gone.current) return
      if (landing === 'failed') throw new Error('The withdrawal failed on chain. Nothing left your position.')
      if (landing === 'expired') {
        setError('Hermes couldn’t confirm it landed. Check Solscan before you try again.')
        setStatus('unknown')
        return
      }
      if ((result.quote.steps ?? 1) === 2) {
        setStep1(sig)
        afterTransaction(queryClient)
        await runStep2(sig)
        return
      }
      landed()
    } catch (err) {
      // A failed build or a declined signature quotes afresh. One that may have gone out keeps what it was built from.
      if (!gone.current && !(err instanceof MaybeSent)) setBuilt(null)
      stopped(err, 'error')
    }
  }

  const busy = ['building', 'signing', 'confirming', 'finishing', 'step2-signing', 'step2-confirming'].includes(status)
  const outAmount = finish?.outAmount ?? q?.outAmount
  const doneText = q
    ? `Withdrawal confirmed. ${swapped ? 'About ' : ''}${exact(outAmount ?? 0)} ${q.outputToken.symbol} is in your wallet${
        q.rentBackSol ? `, plus ${exact(q.rentBackSol)} SOL of account rent back.` : '.'
      }`
    : 'Withdrawal confirmed.'
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/portfolio'))

  const main = !position ? null : status === 'success' ? (
    <Button kind="soft" size={52} onPress={leave}>
      Close
    </Button>
  ) : status === 'unknown' ? (
    <Button kind="soft" size={52} onPress={leave}>
      Open Portfolio
    </Button>
  ) : status === 'step2-error' ? (
    <Button size={52} onPress={() => step1 && void runStep2(step1)}>
      Try step 2 again
    </Button>
  ) : (
    <Button
      size={52}
      busy={busy}
      // A failed build keeps its quote, so it can be tried again. A failed quote leaves none.
      disabled={!q || busy || typing || !account}
      onPress={() => void onWithdraw()}
    >
      {status === 'building'
        ? 'Building…'
        : status === 'signing'
          ? twoStep
            ? 'Approve the withdrawal in your wallet'
            : 'Approve in your wallet'
          : status === 'confirming'
            ? twoStep
              ? 'Confirming step 1…'
              : 'Confirming…'
            : status === 'finishing'
              ? 'Building step 2…'
              : status === 'step2-signing'
                ? 'Approve the swap in your wallet'
                : status === 'step2-confirming'
                  ? 'Confirming step 2…'
                  : status === 'error' && q
                    ? 'Try again'
                    : twoStep
                      ? 'Withdraw and swap'
                      : 'Sign and withdraw'}
    </Button>
  )

  return (
    <Page
      close
      title="Withdraw"
      footer={
        main ? (
          <>
            {main}
            <Txt muted style={{ ...type.micro, textAlign: 'center' }}>
              Hermes builds each transaction. You sign it in your wallet. Funds never touch Hermes.
            </Txt>
          </>
        ) : undefined
      }
    >
      {!owner ? (
        <Plaque>
          <Txt>Connect your wallet in Portfolio first.</Txt>
          <Button kind="soft" onPress={() => router.back()}>
            Back
          </Button>
        </Plaque>
      ) : null}

      {owner && portfolio.isLoading ? <Loading /> : null}

      {owner && portfolio.isError && !position ? (
        <Plaque>
          <Txt>{portfolio.error instanceof Error ? portfolio.error.message : "Your positions didn't load."}</Txt>
          <Button kind="soft" onPress={() => void portfolio.refetch()}>
            Try again
          </Button>
        </Plaque>
      ) : null}

      {owner && portfolio.data && !position ? (
        <Plaque>
          <Txt>This wallet holds nothing in this route right now.</Txt>
          <Button kind="soft" onPress={() => router.back()}>
            Back
          </Button>
        </Plaque>
      ) : null}

      {position ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Logo routeId={id} size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <Serif size="title" style={{ lineHeight: 24 }}>{`Withdraw from ${position.name}`}</Serif>
              <Txt muted style={[type.small, tabular]}>
                {lending
                  ? `${exact(held)} ${position.token} in ${position.name}`
                  : `${exact(held)} ${position.holding.symbol} in your wallet`}
              </Txt>
            </View>
            {token ? <StatePill state={token.state} /> : null}
          </View>

          <Plaque innerStyle={{ padding: 12, gap: 0 }}>
            <Side label="You withdraw">
              <AmountInput
                label="Amount to withdraw"
                value={all ? trimAmount(held) : amount}
                onChange={(value) => {
                  setShare('')
                  setTyped(value)
                }}
                unit={unit}
                editable={!locked}
              />
              <Segmented
                label="How much"
                options={SHARES}
                value={share}
                onChange={(value) => {
                  setShare(value)
                  if (value === '1') setTyped('')
                }}
                disabled={locked}
                size={32}
                fill={c.card}
              />
            </Side>
            <SeamArrow />
            <View style={{ backgroundColor: c.plate, borderRadius: radius.field, padding: 16, gap: 8 }}>
              {/* The token to land, like a swap's output token: the route's own, or another the app holds */}
              <TokenToggle
                label="You get"
                options={tokenChoices(position.token)}
                value={into}
                onChange={(symbol) => {
                  if (symbol === into) return
                  setReceive(symbol)
                  setError(null)
                  if (status === 'error') setStatus('ready')
                }}
                disabled={locked}
                fill={c.card}
              />
              {q ? (
                <Amount
                  value={`${swapped ? '≈ ' : ''}${exact(q.outAmount, bigDigits(q.outAmount))}`}
                  unit={q.outputToken.symbol}
                />
              ) : wanted && quote.isFetching ? (
                <Loading label="Fetching quote" />
              ) : (
                <Amount value="—" unit={into} muted />
              )}
              {other && q ? (
                <Txt muted style={type.small}>
                  {`${
                    chained && q.withdrawn
                      ? twoStep
                        ? `Withdraws ${exact(q.withdrawn)} ${position.token} from ${q.position}, then swaps it on Jupiter.`
                        : `Withdraws ${exact(q.withdrawn)} ${position.token} from ${q.position} and swaps it on Jupiter, in one transaction.`
                      : `Sold for ${into} on Jupiter in one swap.`
                  } `}
                  <Text
                    accessibilityRole="link"
                    onPress={() => void Linking.openURL(`${HERMES_SITE}/docs/withdrawing#other-token`)}
                    style={{ ...type.small, color: c.foreground, textDecorationLine: 'underline' }}
                  >
                    How it works
                  </Text>
                </Txt>
              ) : null}
            </View>
          </Plaque>

          {quote.isError && wanted && !locked ? (
            <Notice tone="destructive">
              {quote.error instanceof Error ? quote.error.message : 'No quote right now.'}
            </Notice>
          ) : null}

          {q ? (
            <Field style={{ gap: 12 }}>
              {/* Where the quote came from, the way Titan names the venue that won */}
              {chained ? (
                <>
                  <Row label="Withdraw" value={q.position ?? position.name} />
                  <Row label="Swap" value={swapLabel(q.routeLabels)} />
                </>
              ) : (
                <Row label="Quote" value={swapped ? swapLabel(q.routeLabels) : (q.position ?? position.name)} />
              )}
              {edgeText(q.beat) ? <Row label="Next best route" value={edgeText(q.beat)!} /> : null}
              {q.method === 'jupiter-swap' && q.value ? (
                <Row label={lending ? 'Worth' : 'Worth in the pool'} value={`${exact(q.value)} ${position.token}`} />
              ) : null}
              {swapped && cost !== null ? (
                <Row
                  label={q.method === 'jupiter-swap' && !lending ? 'Exit cost' : 'Cost to swap'}
                  value={cost <= 0.0001 ? (cost <= 0 ? '0%' : '<0.01%') : percent(cost)}
                  valueStyle={cost > 0.005 ? { color: c.warning } : undefined}
                />
              ) : null}
              {swapped ? (
                <Row label="Minimum received" value={`${exact(q.minOutAmount)} ${q.outputToken.symbol}`} />
              ) : null}
              {swapped ? <Row label="Slippage limit" value={`${(q.slippageBps / 100).toFixed(2)}%`} /> : null}
              {/* What lands against what leaves, at CoinGecko's prices */}
              {swapped ? (
                <PriceCheckRow
                  from={{ mint: q.inputToken.mint, amount: Number(q.inAmount) }}
                  to={{ mint: q.outputToken.mint, amount: Number(q.outAmount) }}
                />
              ) : null}
              {/* Back to SOL Jupiter's own figure reads true. Into another token the cost above is the measure: Jupiter
                  reads a jl token against a price that lags its share rate. */}
              {q.method === 'jupiter-swap' && !other ? (
                <Row
                  label="Price impact"
                  value={q.priceImpactPct < 0.01 ? '<0.01%' : `${q.priceImpactPct.toFixed(2)}%`}
                  valueStyle={q.priceImpactPct > 0.5 ? { color: c.warning } : undefined}
                />
              ) : null}
              {/* Only when it holds the withdrawal back: most of the reserve is lent out */}
              {limited && q.available ? (
                <Row
                  label="Can leave right now"
                  value={`${exact(q.available, 2)} ${position.token}`}
                  valueStyle={{ color: c.warning }}
                />
              ) : null}
              {q.jitoTipSol ? <Row label="MEV protection" value={`Jito tip · ${q.jitoTipSol.toFixed(6)} SOL`} /> : null}
              {chained ? (
                <Row
                  label="Steps"
                  value={twoStep ? 'Withdraw, then swap: two signatures' : 'Withdraw and swap: one signature'}
                />
              ) : null}
              {/* The swap sells all but a hair of what the withdrawal pays out, so rounding can't make it fail */}
              {chained && !twoStep && q.leftover && Number(q.leftover) > 0 ? (
                <Row label="Stays in your wallet" value={`${exact(q.leftover)} ${position.token}`} />
              ) : null}
              {q.rentBackSol && Number(q.rentBackSol) > 0 ? (
                <Row label="Account rent back" value={`${exact(q.rentBackSol)} SOL`} />
              ) : null}
              {token ? <Row label="Market gap now" value={gapText(token.gap)} /> : null}
              <Row label="Hermes fee" value="0%" />
            </Field>
          ) : null}

          {step1 && status !== 'success' ? (
            <Notice tone="ink">
              {`Step 1 of 2 confirmed. ${finish ? `${exact(finish.received)} ${position.token}` : `The ${position.token}`} is in your wallet.${
                finish?.kept ? ` ${exact(finish.kept)} SOL stays there for fees.` : ''
              }`}
            </Notice>
          ) : null}
          {status === 'error' && error ? <Notice tone="destructive">{error}</Notice> : null}
          {status === 'step2-error' ? (
            <Notice tone="destructive">
              {`Step 2 didn’t go through: ${error ?? ''} The ${position.token} from step 1 is safe in your wallet. Try step 2 again, or keep it as ${position.token}.`}
            </Notice>
          ) : null}
          {status === 'unknown' && error ? <Notice>{error}</Notice> : null}
          {status === 'success' ? <Notice tone="ink">{doneText}</Notice> : null}
          {signature ? (
            <View style={{ alignItems: 'center' }}>
              <SolscanLink signature={signature} />
            </View>
          ) : null}
          {status === 'confirming' || status === 'step2-confirming' ? (
            <Txt muted style={[type.small, tabular, { textAlign: 'center', fontFamily: fonts.regular }]}>
              Sent. Waiting for it to land…
            </Txt>
          ) : null}
        </>
      ) : null}
    </Page>
  )
}

// An amount from a share of the position: up to 6 decimals, never rounded up past what's held
function trimAmount(value: number): string {
  const cut = Math.floor(value * 1e6) / 1e6
  return cut.toFixed(6).replace(/\.?0+$/, '')
}

// What lands, big: fewer decimals on a large amount, so it keeps its line on a phone
const bigDigits = (value: string | number) => (Number(value) >= 100_000 ? 2 : Number(value) >= 1000 ? 4 : 6)
