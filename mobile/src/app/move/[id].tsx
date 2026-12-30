import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'

import { syncHeld } from '@/features/hermes/alerts'
import { useQuoteTracking } from '@/features/hermes/analytics'
import { HERMES_SITE } from '@/features/hermes/api'
import { useRoutes, useStable, useStatus } from '@/features/hermes/data'
import { pctText } from '@/features/hermes/format'
import { stableWarning } from '@/features/hermes/market-cards'
import { PriceCheckRow } from '@/features/hermes/market-check'
import {
  afterTransaction,
  amountInput,
  exact,
  groupsOf,
  MaybeSent,
  moveTargets,
  moveTokens,
  percent,
  Positions,
  reportLanding,
  signAndSendMany,
  signAndSendOne,
  stepsText,
  tokenAmount,
  usePortfolio,
  type HeldPosition,
  type MoveFinish,
  type MoveParams,
  type MoveQuote,
} from '@/features/hermes/positions'
import { AmountInput, TokenToggle, WideRow } from '@/features/hermes/positions-ui'
import { incidentNote, isTopRated, largeShareNote, liveWarning } from '@/features/hermes/routes'
import { Side, SolscanLink } from '@/features/hermes/sign'
import { errorText, followTransaction, isDeclined } from '@/features/hermes/solana'
import { edgeText } from '@/features/hermes/router-label'
import { fonts, radius, tabular, type, useTheme } from '@/features/hermes/theme'
import {
  Button,
  Field,
  LabelCaps,
  Loading,
  Logo,
  Notice,
  Page,
  Plaque,
  Row,
  Serif,
  Txt,
  stepWords,
  useSpoken,
} from '@/features/hermes/ui'

// Reroute: move a position into another route, as the website's move dialog does
// (frontend/components/app/move-dialog.tsx). Hermes proposes, the wallet signs. For the same token, a staking token to a
// staking token is one Jupiter swap, and anything with lending in it is a withdrawal and a deposit. Into another token
// (Kamino Lend USDC to JitoSOL): a withdrawal first out of a position, one swap, a deposit last into a position. Legs
// share a signature when they fit one transaction (the quote's groups), so one to three signatures. Each step after the
// first is built from what the step before paid into the wallet (POST /api/move/finish). If a step fails, the funds
// wait in the wallet.

type Status =
  | 'ready'
  | 'building'
  | 'rent-ready' // a first signature that opens an account: its one-time rent is shown before it is signed
  | 'signing' // step 1, or the only step
  | 'confirming'
  | 'finishing' // building the next step from what the step before paid in
  | 'next-ready' // the next step carries a one-time rent: shown before it is signed
  | 'next-signing'
  | 'next-confirming'
  | 'next-error'
  | 'success'
  | 'error'
  | 'unknown' // the wallet stopped after it had the transaction, or it never showed on chain: it may have gone out

interface Landed {
  step: number
  signature: string
  through: number // the legs done once this step landed, which the next step starts after
}

const DEBOUNCE_MS = 400

export default function MoveScreen() {
  const { c } = useTheme()
  const { id, to: initialTo } = useLocalSearchParams<{ id: string; to?: string }>()
  const { account, signAndSendTransaction, signAndSendTransactions } = useMobileWallet()
  const queryClient = useQueryClient()
  const owner = account?.address

  const portfolio = usePortfolio(owner)
  const routes = useRoutes()
  const status = useStatus()
  const stable = useStable()
  const allRoutes = routes.data?.routes ?? []

  // The position as it stood when the screen opened: once it is moved, Portfolio's next read drops it
  const live = portfolio.data?.positions.find((p) => p.routeId === id && p.holding.amount > 0)
  const [pinned, setPinned] = useState<HeldPosition | null>(null)
  if (live && !pinned) setPinned(live)
  const position = pinned ?? live ?? null

  const lending = position?.category === 'lending'
  const unit = position ? (lending ? position.token : position.holding.symbol) : ''
  const heldStart = position ? (lending ? (position.value ?? 0) : position.holding.amount) : 0
  const decimals = position?.token === 'SOL' ? 9 : 6

  // Where to start: the proposed route, or the first route for the position's own token (or the first token with one)
  const [toToken, setToToken] = useState<string | null>(null)
  const [to, setTo] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const tokens = position ? moveTokens(allRoutes, position) : []
  const started = toToken !== null
  // Set once, as soon as the position and the routes are in
  if (!started && position && routes.data) {
    const startToken = allRoutes.find((r) => r.id === initialTo)?.token ?? tokens[0] ?? position.token
    const choices = moveTargets(allRoutes, position, startToken)
    const start = choices.find((r) => r.id === initialTo)?.id ?? choices[0]?.id ?? null
    setToToken(startToken)
    setTo(start)
    setShowAll(!!start && !choices.filter(isTopRated).some((r) => r.id === start))
  }

  const targets = position && toToken ? moveTargets(allRoutes, position, toToken) : []
  const topRated = targets.filter(isTopRated)
  const shown = showAll ? targets : topRated.length > 0 ? topRated : targets
  const target = targets.find((r) => r.id === to) ?? null

  const [typed, setTyped] = useState('')
  const [all, setAll] = useState(true)
  const [step, setStep] = useState<Status>('ready')
  // In-app events (features/hermes/analytics.ts): a quote asked for, and left unsigned if it closes before signing
  useQuoteTracking('reroute', id, step)
  const [error, setError] = useState<string | null>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [built, setBuilt] = useState<MoveQuote | null>(null) // the quote the first step was built from
  const [done, setDone] = useState<Landed | null>(null) // the last step confirmed
  const [finish, setFinish] = useState<MoveFinish | null>(null) // the next step, built from what it paid in
  const sent = useRef<MoveParams | null>(null) // what step 1 was built for: each later step asks for the same
  // Set when the screen closes, so a step still in flight stops quietly
  const gone = useRef(false)
  useEffect(
    () => () => {
      gone.current = true
    },
    [],
  )
  const next = (done?.step ?? 0) + 1

  // A quote waits a moment after typing stops
  const [settled, setSettled] = useState(typed)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [typed])
  const typing = !all && typed !== settled
  const wanted = all || Number(settled) > 0
  const locked = !['ready', 'error'].includes(step) || done !== null
  const params: MoveParams | null =
    owner && position && to
      ? { from: id, to, userPublicKey: owner, ...(all ? { all: true } : { amount: settled }) }
      : null

  const quote = useQuery({
    queryKey: ['move-quote', id, to, owner, all ? 'all' : settled],
    queryFn: () => Positions.moveQuote(params!),
    enabled: Boolean(params && wanted) && !locked,
    refetchInterval: 15_000,
    retry: false,
  })
  // Once signing starts, the quote the first step was built from; before, the live one
  const q = locked && built ? built : wanted ? quote.data : undefined
  useSpoken(
    q ? `${all ? 'all' : settled}:${to}` : null,
    q ? `You get about ${exact(q.outAmount)} ${q.outputToken.symbol}.` : '',
  )
  useSpoken(step, stepWords(step, 'Reroute confirmed.'))
  const held = q ? Number(q.held) : heldStart
  // The whole position, as the API counts it
  const amountShown = all ? (q?.inAmount ?? amountInput(heldStart, decimals)) : typed

  // Deposits paused across Hermes, or maintenance: a Reroute deposits too, so it waits. Withdrawals stay open.
  const closed = status.data
    ? status.data.maintenance.on
      ? (status.data.maintenance.message ??
        'Hermes is under maintenance. Deposits are off for now. Withdrawals stay open.')
      : !status.data.deposits.open
        ? (status.data.deposits.reason ?? 'Deposits are paused for now. Withdrawals stay open.')
        : null
    : null

  function pick(routeId: string) {
    setTo(routeId)
    setError(null)
    if (step === 'error') setStep('ready')
  }

  function onToken(token: string) {
    if (!position || token === toToken) return
    const choices = moveTargets(allRoutes, position, token)
    setToToken(token)
    setTo(choices[0]?.id ?? null)
    setShowAll(choices.filter(isTopRated).length === 0)
    setError(null)
    if (step === 'error') setStep('ready')
  }

  // How each send goes is reported for this Reroute, under the route the position leaves (Engine IV)
  const reportTo = { kind: 'move' as const, routeId: id }

  function landedAll() {
    setStep('success')
    afterTransaction(queryClient)
    // Alerts that follow the wallet take in the new route
    if (to) syncHeld([to], false)
  }

  function stopped(err: unknown, onError: Status) {
    if (gone.current) return
    if (err instanceof MaybeSent) {
      setError(err.message)
      setStep('unknown')
      return
    }
    setError(isDeclined(err) ? 'You declined in your wallet. Nothing was sent.' : errorText(err))
    setStep(onError)
  }

  // The next step: build it from what the step before paid in (a swap, or the deposit), then sign it, unless it carries
  // a one-time rent to show first. A step that doesn't land in the new route leads on to the one after.
  // `ready` is the step already built and shown (a one-time rent to confirm), so a later step never reuses it
  async function runNext(prev: Landed, ready: MoveFinish | null) {
    if (!sent.current) return
    const stepNo = prev.step + 1
    try {
      let built = ready
      if (!built) {
        setError(null)
        setStep('finishing')
        built = await Positions.moveFinish({
          ...sent.current,
          signature: prev.signature,
          step: stepNo,
          done: prev.through,
        })
        if (gone.current) return
        setFinish(built)
        if (Number(built.quote.setupCostSol) > 0) {
          setStep('next-ready')
          return
        }
      }
      const nothing = built.leg === 'swap' ? 'Nothing was swapped.' : 'Nothing was deposited.'
      setStep('next-signing')
      const encoded = built.transactions?.length ? built.transactions : [built.transaction]
      // More than one transaction (a stake pool's update first): one approval, the wallet sends them in order
      const sigs =
        encoded.length > 1
          ? await signAndSendMany(signAndSendTransactions, encoded, built.usageId, reportTo)
          : [await signAndSendOne(signAndSendTransaction, encoded[0], built.usageId, reportTo)]
      const last = sigs[sigs.length - 1]
      setSignature(last)
      setStep('next-confirming')
      for (const [index, sig] of sigs.entries()) {
        const landing = await followTransaction(sig, built.lastValidBlockHeight)
        // One end for the step: the last transaction's, or the first that didn't land
        if (index === sigs.length - 1 || landing !== 'confirmed') reportLanding(built.usageId, reportTo, landing)
        if (gone.current) return
        if (landing === 'failed') throw new Error(`Step ${stepNo} failed on chain. ${nothing}`)
        if (landing === 'expired') {
          setError(`Hermes couldn’t confirm step ${stepNo} landed. Check Solscan before you try again.`)
          setStep('unknown')
          return
        }
      }
      if (built.final) {
        landedAll()
        return
      }
      afterTransaction(queryClient)
      // Landed, and the move goes on: the next step is built from what this one paid in
      const landed = {
        step: stepNo,
        signature: last,
        through: built.through ?? prev.through + (built.legs?.length ?? 1),
      }
      setDone(landed)
      setFinish(null)
      await runNext(landed, null)
    } catch (err) {
      // A failed build or a declined signature starts the step over with a fresh transaction
      if (!gone.current) setFinish(null)
      stopped(err, 'next-error')
    }
  }

  // `rentSeen`: the one-time rent of a first signature that deposits was shown, so this build is signed straight away
  async function onMove(rentSeen = false) {
    if (!params) return
    try {
      setError(null)
      setStep('building')
      sent.current = params
      const result = await Positions.moveBuild(params)
      if (gone.current) return
      setBuilt(result.quote)
      // The deposit rides in the first signature and opens the new route's accounts: show their rent before signing
      if (Number(result.quote.setupCostSol) > 0 && !rentSeen) {
        setStep('rent-ready')
        return
      }
      setStep('signing')
      const sig = await signAndSendOne(signAndSendTransaction, result.transaction, result.usageId, reportTo)
      setSignature(sig)
      setStep('confirming')
      const landing = await followTransaction(sig, result.lastValidBlockHeight)
      reportLanding(result.usageId, reportTo, landing)
      if (gone.current) return
      if (landing === 'failed') {
        throw new Error(
          result.quote.legs[0] === 'withdraw'
            ? 'The withdrawal failed on chain. Nothing left your position.'
            : 'The swap failed on chain. Nothing was rerouted.',
        )
      }
      if (landing === 'expired') {
        setError('Hermes couldn’t confirm it landed. Check Solscan before you try again.')
        setStep('unknown')
        return
      }
      if (result.steps === 1) {
        landedAll()
        return
      }
      const landed = { step: 1, signature: sig, through: result.through ?? 1 }
      setDone(landed)
      afterTransaction(queryClient)
      await runNext(landed, null)
    } catch (err) {
      // A failed build or a declined signature quotes afresh. One that may have gone out keeps what it was built from.
      if (!gone.current && !(err instanceof MaybeSent)) setBuilt(null)
      stopped(err, 'error')
    }
  }

  const busy = ['building', 'signing', 'confirming', 'finishing', 'next-signing', 'next-confirming'].includes(step)
  const cost = q ? Number(q.cost) : 0
  const costShare = q && Number(q.valueIn) > 0 ? cost / Number(q.valueIn) : 0
  const extra = q ? Number(q.extraPerYear) : 0
  const limited = q?.available !== null && q?.available !== undefined && Number(q.available) < held
  const lowerScore =
    target?.safety &&
    position?.safety !== null &&
    position?.safety !== undefined &&
    target.safety.score < position.safety
  const cross = q?.kind === 'cross'
  // Route names repeat across tokens (Kamino Lend SOL and USDC): across tokens, each name carries its token
  const across = target !== null && position !== null && target.token !== position.token
  const named = (name: string, token: string) => (across && !name.includes(token) ? `${name} ${token}` : name)
  const targetName = target ? named(target.name, target.token) : ''
  const fromName = position ? named(position.name, position.token) : ''
  const lastLeg = q?.legs[q.legs.length - 1]
  // What waits in the wallet after a confirmed step: the old route's token before a swap, the new one's before a deposit
  const nextLeg = q?.legs[done?.through ?? 0]
  // Signatures in all: the next step, once built, may carry more legs than expected
  const totalSteps = finish?.steps ?? q?.steps ?? 1
  const waiting = nextLeg === 'swap' ? q?.token : (q?.toToken ?? position?.token)
  const doneText =
    q && target
      ? lastLeg === 'swap'
        ? `Reroute confirmed. About ${exact(finish?.quote.outAmount ?? q.outAmount)} ${q.outputToken.symbol} is in your wallet.`
        : `Reroute confirmed. ${exact(finish?.value ?? q.outAmount)} ${q.toToken} went into ${targetName}.`
      : 'Reroute confirmed.'
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/portfolio'))
  const warnings = target && step !== 'success' && step !== 'unknown' ? target : null

  const main = !position ? null : step === 'success' ? (
    <Button kind="soft" size={52} onPress={leave}>
      Close
    </Button>
  ) : step === 'unknown' ? (
    <Button kind="soft" size={52} onPress={leave}>
      Open Portfolio
    </Button>
  ) : step === 'rent-ready' ? (
    <Button size={52} onPress={() => void onMove(true)}>
      Sign and reroute
    </Button>
  ) : step === 'next-ready' || step === 'next-error' ? (
    <Button size={52} onPress={() => done && void runNext(done, step === 'next-ready' ? finish : null)}>
      {step === 'next-ready' ? `Sign step ${next}` : `Try step ${next} again`}
    </Button>
  ) : (
    <Button
      size={52}
      busy={busy}
      // A failed build keeps its quote, so it can be tried again. A failed quote leaves none.
      disabled={!q || busy || typing || !account || !to || closed !== null}
      onPress={() => void onMove()}
    >
      {step === 'building'
        ? 'Building…'
        : step === 'signing'
          ? (q?.steps ?? 1) > 1
            ? 'Approve step 1 in your wallet'
            : 'Approve in your wallet'
          : step === 'confirming'
            ? (q?.steps ?? 1) > 1
              ? 'Confirming step 1…'
              : 'Confirming…'
            : step === 'finishing'
              ? `Building step ${next}…`
              : step === 'next-signing'
                ? `Approve step ${next} in your wallet`
                : step === 'next-confirming'
                  ? `Confirming step ${next}…`
                  : closed !== null
                    ? status.data?.maintenance.on
                      ? 'Under maintenance'
                      : 'Deposits paused'
                    : step === 'error' && q
                      ? 'Try again'
                      : target
                        ? `Reroute to ${targetName}`
                        : 'Reroute'}
    </Button>
  )

  return (
    <Page
      close
      title="Reroute"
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

      {owner && (portfolio.isLoading || routes.isLoading) ? <Loading /> : null}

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
              <Serif size="title" style={{ lineHeight: 24 }}>{`Reroute from ${position.name}`}</Serif>
              <Txt muted style={[type.small, tabular]}>
                {`${exact(held)} ${unit} ${lending ? `in ${position.name}` : 'in your wallet'}${
                  position.apy !== null ? ` · ${pctText(position.apy)} APY` : ''
                }`}
              </Txt>
            </View>
          </View>

          {closed ? <Notice>{closed}</Notice> : null}

          {routes.data && started && targets.length === 0 ? (
            <Notice tone="ink">No other route takes deposits in Hermes right now.</Notice>
          ) : null}

          {targets.length > 0 ? (
            <Plaque innerStyle={{ gap: 10 }}>
              {/* Another token's routes too, the way Pay with offers another token in */}
              {tokens.length > 1 && toToken ? (
                <TokenToggle label="Reroute to" options={tokens} value={toToken} onChange={onToken} disabled={locked} />
              ) : (
                <LabelCaps>Reroute to</LabelCaps>
              )}
              <View accessibilityRole="radiogroup" accessibilityLabel="Route to reroute to" style={{ gap: 6 }}>
                {shown.map((route) => {
                  const selected = route.id === to
                  return (
                    <Pressable
                      key={route.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected, disabled: locked }}
                      accessibilityLabel={`${route.name}, ${pctText(route.apy)} APY`}
                      disabled={locked}
                      onPress={() => pick(route.id)}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: radius.row,
                        borderWidth: 1,
                        borderColor: selected ? c.inkLine : c.hairline,
                        backgroundColor: selected ? c.accent : pressed ? c.secondary : 'transparent',
                        opacity: locked && !selected ? 0.6 : 1,
                      })}
                    >
                      <Logo routeId={route.id} size={32} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Txt style={{ fontFamily: fonts.semibold }} numberOfLines={1}>
                          {route.name}
                        </Txt>
                        <Txt muted style={type.micro} numberOfLines={1}>
                          {`${route.safety ? `Safety ${route.safety.score}` : 'Not scored'}${isTopRated(route) ? ' · Top rated' : ''}`}
                        </Txt>
                      </View>
                      <Txt style={[{ fontFamily: fonts.semibold, color: selected ? c.ink : c.foreground }, tabular]}>
                        {pctText(route.apy)}
                      </Txt>
                    </Pressable>
                  )
                })}
              </View>
              {topRated.length > 0 && topRated.length < targets.length ? (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  disabled={locked}
                  onPress={() => setShowAll((value) => !value)}
                  style={{ alignSelf: 'flex-start', opacity: locked ? 0.5 : 1 }}
                >
                  <Txt
                    style={{ ...type.small, fontFamily: fonts.medium, color: c.ink, textDecorationLine: 'underline' }}
                  >
                    {showAll ? 'Top rated only' : `Show all ${targets.length} routes`}
                  </Txt>
                </Pressable>
              ) : null}
            </Plaque>
          ) : null}

          {targets.length > 0 ? (
            <Side
              label="Amount"
              right={
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  disabled={locked}
                  onPress={() => {
                    setTyped('')
                    setAll(true)
                  }}
                  style={{ opacity: locked ? 0.5 : 1 }}
                >
                  <Txt
                    style={{ ...type.small, fontFamily: fonts.medium, color: c.ink, textDecorationLine: 'underline' }}
                  >
                    Max
                  </Txt>
                </Pressable>
              }
            >
              <AmountInput
                label="Amount to reroute"
                value={amountShown}
                onChange={(value) => {
                  setAll(false)
                  setTyped(value)
                  setError(null)
                  if (step === 'error') setStep('ready')
                }}
                unit={unit}
                editable={!locked}
              />
            </Side>
          ) : null}

          {quote.isError && wanted && !locked && to ? (
            <Notice tone="destructive">
              {quote.error instanceof Error ? quote.error.message : 'No quote right now.'}
            </Notice>
          ) : null}

          {q ? (
            <Field style={{ gap: 12 }}>
              <WideRow
                label="You get"
                value={`${q.kind !== 'two-step' || q.outputToken.symbol !== q.toToken ? '≈ ' : ''}${exact(q.outAmount)} ${q.outputToken.symbol}${
                  target && q.outputToken.symbol === q.toToken ? ` in ${targetName}` : ''
                }`}
              />
              <Row
                label="APY"
                value={
                  <>
                    {`${pctText(q.fromApy)} → `}
                    <Txt
                      style={[
                        type.small,
                        tabular,
                        { fontFamily: fonts.semibold, color: q.toApy > q.fromApy ? c.ink : c.foreground },
                      ]}
                    >
                      {pctText(q.toApy)}
                    </Txt>
                  </>
                }
              />
              <Row
                label="Cost to reroute"
                value={
                  cost <= 0
                    ? '0%'
                    : costShare < 0.0001
                      ? '<0.01%'
                      : // The amount only when it shows: under 0.0001 SOL or 0.01 USDC, the share alone
                        cost < (q.token === 'SOL' ? 0.00005 : 0.005)
                        ? percent(costShare)
                        : `${percent(costShare)} (${tokenAmount(cost, q.token)} ${q.token})`
                }
                valueStyle={costShare > 0.005 ? { color: c.warning } : undefined}
              />
              {/* What lands against what leaves, at CoinGecko's prices: a move between positions in one token has
                  nothing to price */}
              <PriceCheckRow
                from={{ mint: q.inputToken.mint, amount: Number(q.inAmount) }}
                to={{ mint: q.outputToken.mint, amount: Number(q.outAmount) }}
              />
              <Row
                label="A year at today’s rates"
                value={`${tokenAmount(Math.abs(extra), q.token)} ${q.token} ${extra >= 0 ? 'more' : 'less'}`}
                valueStyle={extra < 0 ? { color: c.warning } : undefined}
              />
              {q.breakEvenDays !== null && q.breakEvenDays > 0 ? (
                <Row label="Makes the cost back in" value={`About ${q.breakEvenDays} days`} />
              ) : null}
              <Row label="Steps" value={stepsText(groupsOf(q))} />
              {edgeText(q.beat) ? <Row label="Next best route" value={edgeText(q.beat)!} /> : null}
              {step === 'rent-ready' && Number(q.setupCostSol) > 0 ? (
                <Row label="One-time account rent" value={`${exact(q.setupCostSol ?? 0)} SOL`} />
              ) : null}
              {q.jitoTipSol ? <Row label="MEV protection" value={`Jito tip · ${q.jitoTipSol.toFixed(6)} SOL`} /> : null}
              {limited && q.available ? (
                <Row
                  label="Can leave right now"
                  value={`${exact(q.available, 2)} ${q.inputToken.symbol}`}
                  valueStyle={{ color: c.warning }}
                />
              ) : null}
              {q.rentBackSol && Number(q.rentBackSol) > 0 ? (
                <Row label="Account rent back" value={`${exact(q.rentBackSol)} SOL`} />
              ) : null}
              <Row label="Hermes fee" value="0%" />
            </Field>
          ) : wanted && to && quote.isFetching ? (
            <Loading label="Fetching quote" />
          ) : null}

          {/* What is true of the new route right now, as in the deposit dialog */}
          {warnings && q && largeShareNote(warnings, Number(q.valueOut)) ? (
            <Notice>{largeShareNote(warnings, Number(q.valueOut))}</Notice>
          ) : null}
          {warnings && liveWarning(warnings) ? <Notice>{liveWarning(warnings)}</Notice> : null}
          {warnings && incidentNote(warnings) ? <Notice tone="destructive">{incidentNote(warnings)}</Notice> : null}
          {warnings && cross && stableWarning(stable.data, warnings.token) ? (
            <Notice>{stableWarning(stable.data, warnings.token)}</Notice>
          ) : null}
          {lowerScore && target?.safety && step !== 'success' ? (
            <Notice tone="ink">{`${targetName} scores ${target.safety.score}, lower than ${fromName}’s ${position.safety}.`}</Notice>
          ) : null}
          {cross && q && step !== 'success' ? (
            <Notice tone="ink">
              {`This swaps your ${q.token} for ${q.toToken}. From then on, what you hold moves with ${q.toToken}’s price. `}
              <Text
                accessibilityRole="link"
                onPress={() => void Linking.openURL(`${HERMES_SITE}/docs/rerouting#other-token`)}
                style={{ ...type.small, color: c.ink, textDecorationLine: 'underline' }}
              >
                How it works
              </Text>
            </Notice>
          ) : null}
          {q?.firstKaminoDeposit && !(finish && finish.leg === 'deposit') && step !== 'success' ? (
            <Notice tone="ink">
              {`A first Kamino deposit pays one-time account rent (about 0.03 SOL). Hermes shows it before you sign step ${totalSteps}.`}
            </Notice>
          ) : null}

          {done && q && step !== 'success' ? (
            <Notice tone="ink">
              {`Step ${done.step} of ${totalSteps} confirmed. ${finish ? `${exact(finish.received)} ${waiting}` : `The ${waiting}`} is in your wallet.${
                finish?.kept ? ` ${exact(finish.kept)} ${waiting} stays there.` : ''
              }`}
            </Notice>
          ) : null}
          {step === 'rent-ready' && q ? (
            <Notice tone="ink">
              {`This reroute deposits into ${targetName} in the same signature, and a first deposit opens your account there: ${exact(q.setupCostSol ?? 0)} SOL of one-time account rent.`}
            </Notice>
          ) : null}
          {step === 'next-ready' && finish ? (
            <Notice tone="ink">
              {`Step ${next} ${finish.legs?.includes('swap') ? 'swaps and deposits about' : 'deposits'} ${exact(finish.quote.inAmount)} ${finish.quote.inputToken.symbol} into ${targetName}. A first deposit pays ${exact(finish.quote.setupCostSol ?? 0)} SOL of one-time account rent.`}
            </Notice>
          ) : null}
          {step === 'error' && error ? <Notice tone="destructive">{error}</Notice> : null}
          {step === 'next-error' && done ? (
            <Notice tone="destructive">
              {`Step ${next} didn’t go through: ${error ?? ''} The ${waiting} from step ${done.step} is safe in your wallet. Try step ${next} again${
                nextLeg === 'deposit' ? ', or deposit it from Routes.' : '.'
              }`}
            </Notice>
          ) : null}
          {step === 'unknown' && error ? <Notice>{error}</Notice> : null}
          {step === 'success' ? <Notice tone="ink">{doneText}</Notice> : null}
          {signature ? (
            <View style={{ alignItems: 'center' }}>
              <SolscanLink signature={signature} />
            </View>
          ) : null}
          {step === 'confirming' || step === 'next-confirming' ? (
            <Txt muted style={[type.small, tabular, { textAlign: 'center', fontFamily: fonts.regular }]}>
              Sent. Waiting for it to land…
            </Txt>
          ) : null}
        </>
      ) : null}
    </Page>
  )
}
