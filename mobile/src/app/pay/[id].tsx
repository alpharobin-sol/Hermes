import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'

import { syncHeld } from '@/features/hermes/alerts'
import { useQuoteTracking } from '@/features/hermes/analytics'
import { markStep } from '@/features/hermes/onboarding'
import { Hermes, type DepositFinish } from '@/features/hermes/api'
import { useRoutes, useStable } from '@/features/hermes/data'
import { amountText, pctText } from '@/features/hermes/format'
import { stableWarning } from '@/features/hermes/market-cards'
import { PriceCheckRow } from '@/features/hermes/market-check'
import {
  incidentNote,
  largeShareNote,
  liveWarning,
  routeLabel,
  typeLabel,
  type DepositToken,
} from '@/features/hermes/routes'
import { Amount, SeamArrow, Side, SolscanLink } from '@/features/hermes/sign'
import {
  decodeTransaction,
  errorText,
  followTransaction,
  isDeclined,
  landingResult,
  minContextSlot,
  nothingSent,
  sendResult,
  signatureText,
} from '@/features/hermes/solana'
import { fonts, tabular, type, useTheme } from '@/features/hermes/theme'
import {
  Button,
  Field,
  Loading,
  Logo,
  Notice,
  Page,
  Plaque,
  Row,
  SafetyText,
  Serif,
  Txt,
  stepWords,
  useSpoken,
} from '@/features/hermes/ui'
import { edgeText, routerLabel } from '@/features/hermes/router-label'
import { useHermesConnect } from '@/features/hermes/history-pass'

// A deposit paid with another token than the route's own (Pay with), as in the website's PayDialog
// (frontend/components/app/pay-dialog.tsx). One swap when Jupiter reaches the token the route puts in the wallet
// (staking tokens, Jupiter Lend). Into a position, the swap and the deposit share one transaction when they fit
// (Project 0, Kamino vaults); otherwise two steps: the swap, then, once it lands, the deposit of what it paid into the
// wallet (POST /api/deposit/finish). If step 2 fails, what the swap bought waits in the wallet.

type Status =
  | 'ready'
  | 'rent-ready' // one signature that opens an account: its one-time rent is shown before it is signed
  | 'building'
  | 'signing' // the swap, or the only step
  | 'confirming'
  | 'finishing' // building step 2 from what the swap paid in
  | 'step2-ready' // step 2 carries a one-time rent: shown before it is signed
  | 'step2-signing'
  | 'step2-confirming'
  | 'step2-error'
  | 'success'
  | 'error'
  | 'unknown' // the wallet stopped after it had the transaction: it may have gone out

export default function PayScreen() {
  const { c } = useTheme()
  const { id, amount, pay } = useLocalSearchParams<{ id: string; amount: string; pay: DepositToken }>()
  const { account, signAndSendTransaction, signAndSendTransactions } = useMobileWallet()
  const connect = useHermesConnect()
  const queryClient = useQueryClient()
  const routes = useRoutes()
  const stable = useStable()
  const route = routes.data?.routes.find((r) => r.id === id)

  const [status, setStatus] = useState<Status>('ready')
  // In-app events (features/hermes/analytics.ts): a quote asked for, and left unsigned if it closes before signing
  useQuoteTracking('pay', id, status)
  const [error, setError] = useState<string | null>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [step1, setStep1] = useState<string | null>(null) // the swap's signature, once it is confirmed
  const [finish, setFinish] = useState<DepositFinish | null>(null)
  const [rent, setRent] = useState<string | null>(null) // one-time rent of a one-signature deposit, once built
  // Set when the screen closes, so a step still in flight stops quietly
  const gone = useRef(false)
  useEffect(
    () => () => {
      gone.current = true
    },
    [],
  )

  // The API's own quote, the one it builds. Fresh every 15 seconds until signing starts.
  const quote = useQuery({
    queryKey: ['pay-quote', id, amount, pay, account?.address],
    queryFn: () => Hermes.depositQuote({ routeId: id, amount, payWith: pay, userPublicKey: account?.address }),
    enabled: Boolean(route && Number(amount) > 0 && pay) && (status === 'ready' || status === 'error'),
    refetchInterval: 15_000,
    retry: false,
  })
  const q = quote.data
  useSpoken(q ? `${amount}:${pay}` : null, q ? `You get about ${amountText(q.outAmount)} ${q.outputToken.symbol}.` : '')
  useSpoken(status, stepWords(status, 'Deposit confirmed.'))
  const plan = q?.pay ?? null
  const steps = plan?.steps ?? route?.payWith?.steps ?? 1

  function landed() {
    setStatus('success')
    void queryClient.invalidateQueries({ queryKey: ['portfolio'] })
    void queryClient.invalidateQueries({ queryKey: ['balance'] })
    // Alerts that follow the wallet take in the new route
    if (route) syncHeld([route.id], false)
    markStep('deposit')
  }

  // How each send goes is reported for this deposit paid in another token, and its route (Engine IV), never the wallet
  function report(
    usageId: string | null | undefined,
    step: 'wallet-send' | 'end',
    result: string,
    reason?: string | null,
  ) {
    if (route) Hermes.reportSend(usageId, { kind: 'pay', routeId: route.id, step, result, reason })
  }
  function reportFailure(usageId: string | null | undefined, err: unknown) {
    const result = sendResult(err)
    report(usageId, 'wallet-send', result.send, result.reason)
    report(usageId, 'end', result.end, result.reason)
  }

  // One transaction through the wallet, followed to the chain
  async function sendOne(base64: string, lastValidBlockHeight: number, usageId: string | null | undefined) {
    const slot = await minContextSlot()
    let sig: string
    try {
      sig = signatureText(await signAndSendTransaction(decodeTransaction(base64), slot))
    } catch (err) {
      reportFailure(usageId, err)
      throw err
    }
    report(usageId, 'wallet-send', 'sent')
    setSignature(sig)
    Hermes.reportUsage(usageId, sig)
    setStatus('confirming')
    const landing = await followTransaction(sig, lastValidBlockHeight)
    report(usageId, 'end', landingResult(landing))
    return { sig, landing }
  }

  // Step 2: build the deposit of what the swap paid in, then sign it, unless it carries a one-time rent to show first
  async function runStep2(swapSignature: string, signNow: boolean) {
    if (!account || !route) return
    let asked = false
    try {
      let built = finish
      if (!built) {
        setStatus('finishing')
        built = await Hermes.depositFinish({
          routeId: route.id,
          amount,
          payWith: pay,
          userPublicKey: account.address,
          signature: swapSignature,
        })
        if (gone.current) return
        setFinish(built)
        if (Number(built.quote.setupCostSol) > 0 && !signNow) {
          setStatus('step2-ready')
          return
        }
      }
      setStatus('step2-signing')
      const encoded = built.transactions?.length ? built.transactions : [built.transaction]
      asked = true
      // More than one transaction: one approval, the wallet sends them in order
      const slot = await minContextSlot()
      let sigs: string[]
      try {
        sigs =
          encoded.length > 1
            ? (await signAndSendTransactions(encoded.map(decodeTransaction), slot)).map(signatureText)
            : [signatureText(await signAndSendTransaction(decodeTransaction(encoded[0]), slot))]
      } catch (err) {
        reportFailure(built.usageId, err)
        throw err
      }
      report(built.usageId, 'wallet-send', 'sent')
      setSignature(sigs[sigs.length - 1])
      Hermes.reportUsage(built.usageId, sigs[sigs.length - 1])
      setStatus('step2-confirming')
      for (const [index, sig] of sigs.entries()) {
        const landing = await followTransaction(sig, built.lastValidBlockHeight)
        if (index === sigs.length - 1 || landing !== 'confirmed') report(built.usageId, 'end', landingResult(landing))
        if (landing === 'failed') throw new Error('Step 2 failed on chain. Nothing was deposited.')
        if (landing === 'expired') throw new Error('Step 2 didn’t land. Nothing was deposited.')
      }
      if (gone.current) return
      landed()
    } catch (err) {
      if (gone.current) return
      // A failed build or a declined signature starts step 2 over with a fresh transaction
      setFinish(null)
      if (asked && !nothingSent(err) && !(err instanceof Error && err.message.startsWith('Step 2'))) {
        setError(
          'Your wallet stopped before Hermes heard back, so step 2 may have gone out. Check Portfolio before you try again.',
        )
        setStatus('unknown')
        return
      }
      setError(isDeclined(err) ? 'You declined in your wallet. Nothing was sent.' : errorText(err))
      setStatus('step2-error')
    }
  }

  // `rentSeen`: the one-time rent of a one-signature deposit was shown, so this build is signed straight away
  async function onConfirm(rentSeen = false) {
    if (!account || !route) return
    let asked = false
    try {
      setError(null)
      setStatus('building')
      const built = await Hermes.depositBuild({
        routeId: route.id,
        amount,
        payWith: pay,
        userPublicKey: account.address,
      })
      if (gone.current) return
      // A swap and a first deposit in one transaction open the position's accounts: show their rent before signing
      if ((built.steps ?? 1) === 1 && Number(built.quote.setupCostSol) > 0 && !rentSeen) {
        setRent(built.quote.setupCostSol ?? null)
        setStatus('rent-ready')
        return
      }
      setStatus('signing')
      asked = true
      const { sig, landing } = await sendOne(built.transaction, built.lastValidBlockHeight, built.usageId)
      if (landing === 'failed') throw new Error('The swap failed on chain. Nothing left your wallet.')
      if (landing === 'expired') {
        setError('Hermes couldn’t confirm it landed. Check Solscan before you try again.')
        setStatus('unknown')
        return
      }
      if ((built.steps ?? 1) === 1) {
        landed()
        return
      }
      setStep1(sig)
      void queryClient.invalidateQueries({ queryKey: ['balance'] })
      await runStep2(sig, false)
    } catch (err) {
      if (gone.current) return
      if (asked && !nothingSent(err) && !(err instanceof Error && err.message.startsWith('The swap'))) {
        setError(
          'Your wallet stopped before Hermes heard back, so it may have gone out. Check Portfolio before you try again.',
        )
        setStatus('unknown')
        return
      }
      setError(isDeclined(err) ? 'You declined in your wallet. Nothing was sent.' : errorText(err))
      setStatus('error')
    }
  }

  if (!route || !pay) {
    return (
      <Page close title="Deposit">
        {routes.isLoading ? <Loading /> : <Txt>This route isn’t listed right now.</Txt>}
      </Page>
    )
  }

  const busy = ['building', 'signing', 'confirming', 'finishing', 'step2-signing', 'step2-confirming'].includes(status)
  const position = q?.position ?? null
  const swapLabel = plan ? routerLabel([...new Set(plan.routeLabels)]) : ''
  const cost = plan?.cost ?? null
  const doneText = position
    ? `Deposit confirmed. ${amountText(finish?.quote.inAmount ?? q?.inAmount ?? amount)} ${route.token} went into ${position} and is earning yield.`
    : `Deposit confirmed. Your ${q?.outputToken.symbol ?? route.receipt} is in your wallet and earning yield.`

  const main = !account ? (
    <Button size={52} onPress={() => void connect().catch(() => {})}>
      Connect wallet
    </Button>
  ) : status === 'success' || status === 'unknown' ? (
    <Button size={52} kind="soft" onPress={() => router.replace('/portfolio')}>
      Open Portfolio
    </Button>
  ) : status === 'rent-ready' ? (
    <Button size={52} onPress={() => void onConfirm(true)}>
      Sign and deposit
    </Button>
  ) : status === 'step2-ready' || status === 'step2-error' ? (
    <Button size={52} onPress={() => step1 && void runStep2(step1, true)}>
      {status === 'step2-ready' ? 'Sign step 2' : 'Try step 2 again'}
    </Button>
  ) : (
    <Button
      size={52}
      busy={busy}
      // A failed build keeps its quote, so it can be tried again. A failed quote leaves none.
      disabled={!q || busy}
      onPress={() => void onConfirm()}
    >
      {status === 'building'
        ? 'Building…'
        : status === 'signing'
          ? steps === 2
            ? 'Approve the swap in your wallet'
            : 'Approve in your wallet'
          : status === 'confirming'
            ? steps === 2
              ? 'Confirming step 1…'
              : 'Confirming…'
            : status === 'finishing'
              ? 'Building step 2…'
              : status === 'step2-signing'
                ? 'Approve step 2 in your wallet'
                : status === 'step2-confirming'
                  ? 'Confirming step 2…'
                  : status === 'error' && q
                    ? 'Try again'
                    : steps === 2
                      ? 'Swap and deposit'
                      : 'Confirm deposit'}
    </Button>
  )

  return (
    <Page
      close
      title="Review deposit"
      footer={
        <>
          {main}
          <Txt muted style={{ ...type.micro, textAlign: 'center' }}>
            Hermes builds each transaction. You sign it in your wallet. Funds never touch Hermes.
          </Txt>
        </>
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Logo routeId={route.id} size={44} />
        <View style={{ flex: 1, gap: 2 }}>
          <Serif size="title" style={{ lineHeight: 24 }}>{`Deposit into ${routeLabel(route)}`}</Serif>
          <Txt muted style={type.small}>{`${typeLabel(route)} · paid with ${pay}`}</Txt>
        </View>
      </View>

      <Plaque innerStyle={{ padding: 12, gap: 0 }}>
        <Side label="You pay">
          {plan ? (
            <Amount value={amountText(plan.amount, pay === 'SOL' ? 6 : 4)} unit={plan.token.symbol} />
          ) : quote.isLoading ? (
            <Loading label="Fetching quote" />
          ) : (
            <Amount value="—" unit={pay} muted />
          )}
        </Side>
        <SeamArrow />
        <Side label="You receive">
          {q && position ? (
            <>
              <Amount value={`≈ ${amountText(q.inAmount)}`} unit={`${q.inputToken.symbol} in ${position}`} />
              <Txt muted style={type.small}>
                {`What the swap buys goes into your own ${position} ${route.curator ? 'vault position' : 'account'}. Withdraw it from your Portfolio.`}
              </Txt>
            </>
          ) : q ? (
            <>
              <Amount value={`≈ ${amountText(q.outAmount)}`} unit={q.outputToken.symbol} />
              <Txt muted style={type.small}>
                {plan?.value
                  ? `Worth about ${amountText(plan.value, 4)} ${route.token}. Sits in your own wallet and earns yield.`
                  : 'Sits in your own wallet and earns yield.'}
              </Txt>
            </>
          ) : (
            <Amount value="—" unit={route.receipt ?? route.token} muted />
          )}
        </Side>
      </Plaque>

      {quote.isError && !q ? (
        <Notice tone="destructive">{quote.error instanceof Error ? quote.error.message : 'No quote right now.'}</Notice>
      ) : null}

      {plan ? (
        <Field style={{ gap: 12 }}>
          <Row label="Swap" value={swapLabel} />
          {edgeText(plan.beat) ? <Row label="Next best route" value={edgeText(plan.beat)!} /> : null}
          <Row
            label={position ? 'Swap minimum' : 'Minimum received'}
            value={`${amountText(plan.swapMinOut)} ${plan.swapTo.symbol}`}
          />
          <Row
            label="Price impact"
            value={plan.priceImpactPct < 0.01 ? '<0.01%' : `${plan.priceImpactPct.toFixed(2)}%`}
            valueStyle={plan.priceImpactPct > 0.5 ? { color: c.warning } : undefined}
          />
          <Row label="Slippage" value={`${(plan.slippageBps / 100).toFixed(2)}%`} />
          <PriceCheckRow
            from={{ mint: plan.token.mint, amount: Number(plan.amount) }}
            to={{ mint: plan.swapTo.mint, amount: Number(plan.swapOut) }}
          />
          {plan.jitoTipSol ? (
            <Row label="MEV protection" value={`Jito tip · ${plan.jitoTipSol.toFixed(6)} SOL`} />
          ) : null}
          {cost !== null ? (
            <Row
              label="Cost to swap"
              value={cost <= 0.0001 ? '<0.01%' : pctText(cost)}
              valueStyle={cost > 0.005 ? { color: c.warning } : undefined}
            />
          ) : null}
          <Row
            label="Steps"
            value={
              steps === 2
                ? 'Swap, then deposit: two signatures'
                : position
                  ? 'Swap and deposit: one signature'
                  : 'One swap, one signature'
            }
          />
          {/* In one transaction the deposit puts in the swap's minimum: what lands above it stays in the wallet */}
          {plan.leftover && Number(plan.leftover) > 0 ? (
            <Row label="Stays in your wallet" value={`≈ ${amountText(plan.leftover)} ${route.token}`} />
          ) : null}
          {status === 'rent-ready' && Number(rent) > 0 ? (
            <Row label="One-time account rent" value={`${amountText(rent, 6)} SOL`} />
          ) : null}
          {position ? <Row label="Rate" value="Variable, set by borrowing demand" /> : null}
          {route.safety ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <Txt muted style={type.small}>
                Safety Score
              </Txt>
              <SafetyText score={route.safety.score} />
            </View>
          ) : null}
          <Row label="Hermes fee" value="0%" />
        </Field>
      ) : null}

      {status !== 'success' && largeShareNote(route, Number(amount)) ? (
        <Notice>{largeShareNote(route, Number(amount))}</Notice>
      ) : null}
      {status !== 'success' && liveWarning(route) ? <Notice>{liveWarning(route)}</Notice> : null}
      {status !== 'success' && stableWarning(stable.data, pay) ? (
        <Notice>{stableWarning(stable.data, pay)}</Notice>
      ) : null}
      {status !== 'success' && incidentNote(route) ? <Notice tone="destructive">{incidentNote(route)}</Notice> : null}

      {step1 && status !== 'success' ? (
        <Notice tone="ink">
          {`Step 1 of 2 confirmed. ${finish ? `${amountText(finish.received)} ${route.token}` : `The ${route.token}`} is in your wallet.${finish?.kept ? ` ${amountText(finish.kept)} ${route.token} stays there.` : ''}`}
        </Notice>
      ) : null}
      {status === 'rent-ready' ? (
        <Notice tone="ink">
          {`This deposit opens your ${position ?? route.name} account: ${amountText(rent ?? 0, 6)} SOL of one-time account rent, in the same signature.`}
        </Notice>
      ) : null}
      {status === 'step2-ready' && finish ? (
        <Notice tone="ink">
          {`Step 2 deposits ${amountText(finish.quote.inAmount)} ${finish.quote.inputToken.symbol} into ${position ?? route.name}. A first deposit pays ${amountText(finish.quote.setupCostSol ?? 0, 6)} SOL of one-time account rent.`}
        </Notice>
      ) : null}
      {status === 'error' && error ? <Notice tone="destructive">{error}</Notice> : null}
      {status === 'unknown' && error ? <Notice>{error}</Notice> : null}
      {status === 'step2-error' ? (
        <Notice tone="destructive">
          {`Step 2 didn’t go through: ${error ?? ''} The ${route.token} from the swap is safe in your wallet. Try step 2 again, or deposit it from Home.`}
        </Notice>
      ) : null}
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
    </Page>
  )
}
