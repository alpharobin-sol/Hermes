import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useLocalSearchParams } from 'expo-router'
import { useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'

import { syncHeld } from '@/features/hermes/alerts'
import { useQuoteTracking } from '@/features/hermes/analytics'
import { Hermes, type DepositQuote, type Route, type SplitBuild } from '@/features/hermes/api'
import { useRoutes } from '@/features/hermes/data'
import { amountText, pctText } from '@/features/hermes/format'
import { markStep } from '@/features/hermes/onboarding'
import { incidentNote, isTopRated, TOKENS, type DepositToken } from '@/features/hermes/routes'
import { Amount, Side, SolscanLink } from '@/features/hermes/sign'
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
import { fonts, radius, tabular, type, useTheme } from '@/features/hermes/theme'
import { Button, Field, Loading, Logo, Notice, Page, Row, Serif, Txt } from '@/features/hermes/ui'
import { useHermesConnect } from '@/features/hermes/history-pass'

type PartStatus = 'waiting' | 'sending' | 'landed' | 'failed'

interface PartState {
  status: PartStatus
  signature: string | null
  quote: DepositQuote | null // what Hermes built for this part
  note: string | null // why it didn't land
}

type SplitStatus = 'ready' | 'building' | 'signing' | 'landing' | 'done' | 'partial' | 'error' | 'unknown'

// A Top rated split, as on the website: every part an ordinary deposit that Hermes builds and simulates. The wallet
// signs them all in one approval and sends them, then each part is followed on chain. A part that fails or doesn't
// land in time stays in the wallet and can be tried again on its own. If the wallet stops before Hermes hears which
// parts went out, nothing is retried until Portfolio has been checked, so no part is ever deposited twice.
export default function SplitScreen() {
  const { c } = useTheme()
  const params = useLocalSearchParams<{ token?: string; ids?: string; amounts?: string }>()
  const { account, signAndSendTransactions } = useMobileWallet()
  const connect = useHermesConnect()
  const queryClient = useQueryClient()
  const routes = useRoutes()
  // The parts as they stood when the screen opened: what you review is what gets built
  const [{ token, ids, amounts }] = useState(() => ({
    token: (TOKENS as readonly string[]).includes(String(params.token)) ? (params.token as DepositToken) : null,
    ids: String(params.ids ?? '')
      .split(',')
      .filter(Boolean),
    amounts: String(params.amounts ?? '')
      .split(',')
      .filter(Boolean),
  }))
  const [status, setStatus] = useState<SplitStatus>('ready')
  // In-app events (features/hermes/analytics.ts): a quote asked for, and left unsigned if it closes before signing
  useQuoteTracking('split', undefined, status)
  const [error, setError] = useState<string | null>(null)
  const [parts, setParts] = useState<PartState[]>(() =>
    ids.map(() => ({ status: 'waiting', signature: null, quote: null, note: null })),
  )
  // The parts as this run sees them, kept beside the state so the end of a run reads them directly
  const current = useRef<PartState[]>(parts)
  const update = (index: number, change: Partial<PartState>) => {
    current.current = current.current.map((part, i) => (i === index ? { ...part, ...change } : part))
    setParts(current.current)
  }

  // What each part would land as right now. Paused once the split is built.
  const quotes = useQueries({
    queries: ids.map((id, i) => ({
      queryKey: ['deposit-quote', id, amounts[i], account?.address],
      queryFn: () => Hermes.depositQuote({ routeId: id, amount: amounts[i], userPublicKey: account?.address }),
      enabled: status === 'ready' && !!token,
      refetchInterval: 15_000,
      retry: false,
    })),
  })

  const valid = !!token && ids.length >= 1 && ids.length <= 3 && ids.length === amounts.length
  const found = ids.map((id) => routes.data?.routes.find((r) => r.id === id) ?? null)

  if (!valid || (routes.data && found.some((r) => !r))) {
    return (
      <Page close title="Review split">
        <Txt>
          {valid ? 'One of these routes isn’t listed right now.' : 'This split can’t be read.'} Go back and try again.
        </Txt>
      </Page>
    )
  }
  if (!routes.data) {
    return (
      <Page close title="Review split">
        <Loading />
      </Page>
    )
  }
  const list = found as Route[]
  const unit = token as DepositToken
  const digits = unit === 'SOL' ? 4 : 2
  const total = amounts.reduce((sum, amount) => sum + Number(amount), 0)
  const landedCount = parts.filter((part) => part.status === 'landed').length
  const unquoted = status === 'ready' ? quotes.findIndex((q) => q.isError) : -1
  // One Jito tip for each part that swaps, once Hermes built them (or from the quotes before)
  const jitoTip = parts.reduce((sum, part, i) => sum + ((part.quote ?? quotes[i]?.data)?.jitoTipSol ?? 0), 0)

  async function onConnect() {
    setError(null)
    try {
      await connect()
    } catch (err) {
      setError(isDeclined(err) ? 'You closed the wallet before connecting.' : errorText(err))
    }
  }

  async function onConfirm() {
    if (!account) return
    // The parts still to go: all of them, or on a retry the ones that didn't land
    const pending = current.current.map((part, i) => (part.status === 'landed' ? -1 : i)).filter((i) => i >= 0)
    setError(null)
    for (const i of pending) update(i, { status: 'waiting', note: null, signature: null })
    let asked = false // the wallet has the transactions: from here a failure may have sent some of them
    let built: SplitBuild | null = null
    try {
      setStatus('building')
      built = await Hermes.depositSplit({
        token: unit,
        userPublicKey: account.address,
        parts: pending.map((i) => ({ routeId: ids[i], amount: amounts[i] })),
      })
      const parts = built.parts
      parts.forEach((part, k) => update(pending[k], { quote: part.quote }))
      // Mainnet builds one transaction per part
      const plan = parts.map((part, k) => ({
        index: pending[k],
        usageId: part.usageId ?? null,
        lastValidBlockHeight: part.lastValidBlockHeight,
        transactions: part.transactions?.length ? part.transactions : [part.transaction],
      }))
      const slot = await minContextSlot()
      setStatus('signing')
      asked = true
      // One approval for every part. The wallet signs and sends them.
      const signed = await signAndSendTransactions(
        plan.flatMap((part) => part.transactions.map(decodeTransaction)),
        slot,
      )
      const signatures = signed.map(signatureText)
      // How each part's send goes is reported for the split and its route (Engine IV), never the wallet
      const report = (part: (typeof plan)[number], step: 'wallet-send' | 'end', result: string) =>
        Hermes.reportSend(part.usageId, { kind: 'split', routeId: ids[part.index], step, result })
      setStatus('landing')

      let cursor = 0
      await Promise.all(
        plan.map(async (part) => {
          const own = signatures.slice(cursor, cursor + part.transactions.length)
          cursor += part.transactions.length
          const last = own[own.length - 1]
          if (!last) {
            report(part, 'wallet-send', 'failed')
            report(part, 'end', 'wallet-failed')
            update(part.index, { status: 'failed', note: 'Your wallet didn’t send it.' })
            return
          }
          report(part, 'wallet-send', 'sent')
          Hermes.reportUsage(part.usageId, last)
          update(part.index, { status: 'sending', signature: last })
          for (const signature of own) {
            const landing = await followTransaction(signature, part.lastValidBlockHeight)
            if (landing !== 'confirmed' || signature === last) report(part, 'end', landingResult(landing))
            if (landing !== 'confirmed') {
              update(part.index, {
                status: 'failed',
                signature,
                note: landing === 'failed' ? 'It failed on chain.' : 'It didn’t land in time.',
              })
              return
            }
          }
          update(part.index, { status: 'landed' })
        }),
      )

      const landedIds = ids.filter((_, i) => current.current[i]?.status === 'landed')
      if (landedIds.length > 0) {
        void queryClient.invalidateQueries({ queryKey: ['portfolio'] })
        void queryClient.invalidateQueries({ queryKey: ['balance'] })
        // Landed parts join the positions alerts follow, and Getting started ticks its deposit step
        syncHeld(landedIds, false)
        markStep('deposit')
      }
      setStatus(current.current.every((part) => part.status === 'landed') ? 'done' : 'partial')
    } catch (err) {
      // The wallet's answer for the whole batch, reported once per part it held
      if (asked && built) {
        const result = sendResult(err)
        for (const part of built.parts) {
          Hermes.reportSend(part.usageId, {
            kind: 'split',
            routeId: part.routeId,
            step: 'wallet-send',
            result: result.send,
            reason: result.reason,
          })
          Hermes.reportSend(part.usageId, {
            kind: 'split',
            routeId: part.routeId,
            step: 'end',
            result: nothingSent(err) ? result.end : 'no-answer',
            reason: result.reason,
          })
        }
      }
      for (const i of pending) if (current.current[i].status !== 'landed') update(i, { status: 'waiting' })
      if (!asked || nothingSent(err)) {
        setError(isDeclined(err) ? 'You declined in your wallet. Nothing was sent.' : errorText(err))
        setStatus('error')
      } else {
        setError(
          'Your wallet stopped before Hermes heard back, so some parts may have gone out. Check Portfolio before you try again.',
        )
        setStatus('unknown')
        void queryClient.invalidateQueries({ queryKey: ['portfolio'] })
        void queryClient.invalidateQueries({ queryKey: ['balance'] })
      }
    }
  }

  const busy = status === 'building' || status === 'signing' || status === 'landing'
  const main = !account ? (
    <Button onPress={() => void onConnect()}>Connect wallet</Button>
  ) : status === 'done' || status === 'unknown' ? (
    <Button kind="soft" onPress={() => router.replace('/portfolio')}>
      Open Portfolio
    </Button>
  ) : (
    <Button disabled={busy || unquoted >= 0} busy={busy} onPress={() => void onConfirm()}>
      {status === 'building'
        ? 'Building each part…'
        : status === 'signing'
          ? 'Approve in your wallet'
          : status === 'landing'
            ? `Landing ${landedCount} of ${list.length}…`
            : status === 'partial'
              ? 'Try the rest again'
              : status === 'error'
                ? 'Try again'
                : `Confirm split · ${list.length} deposits`}
    </Button>
  )

  return (
    <Page
      close
      title="Review split"
      footer={
        <>
          {main}
          <Txt muted style={{ ...type.micro, textAlign: 'center' }}>
            Hermes builds and simulates each part. Your wallet signs and sends them.
          </Txt>
        </>
      }
    >
      <View style={{ gap: 2 }}>
        <Serif size="title" style={{ lineHeight: 26 }}>
          {list.every((r) => r && isTopRated(r)) ? 'Split across Top rated' : 'Split across the best scored'}
        </Serif>
        <Txt muted style={type.small}>{`${list.length} routes · even parts · one approval`}</Txt>
      </View>

      <Side label="You deposit">
        <Amount value={amountText(total, digits)} unit={unit} />
      </Side>

      {/* Each part: the route, its share and what lands */}
      <View style={{ gap: 4 }}>
        {list.map((route, i) => {
          const part = parts[i]
          const quote = part.quote ?? quotes[i]?.data ?? null
          const quoteError = status === 'ready' && quotes[i]?.isError ? quotes[i].error : null
          return (
            <View
              key={route.id}
              style={{
                gap: 6,
                padding: 12,
                borderRadius: radius.row,
                backgroundColor: part.status === 'landed' ? c.inkSurface : c.plate,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <PartIcon status={part.status} />
                <Logo routeId={route.id} size={32} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt style={{ fontFamily: fonts.semibold }} numberOfLines={1}>
                    {route.name}
                  </Txt>
                  <Txt muted style={[type.micro, tabular]}>
                    {`Safety ${route.safety?.score ?? '—'} · ${pctText(route.apy)} APY`}
                  </Txt>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <Txt style={[type.small, tabular, { fontFamily: fonts.semibold }]}>
                    {`${amountText(Number(amounts[i]), digits)} ${unit}`}
                  </Txt>
                  {quote ? (
                    <Txt muted style={[type.micro, tabular]}>
                      {quote.position
                        ? `in ${quote.position}`
                        : `≈ ${amountText(quote.outAmount)} ${quote.outputToken.symbol}`}
                    </Txt>
                  ) : null}
                </View>
              </View>
              {quoteError ? (
                <Txt style={{ ...type.small, color: c.destructive, paddingLeft: 26 }}>
                  {`No quote right now: ${quoteError instanceof Error ? quoteError.message : 'try again shortly'}`}
                </Txt>
              ) : null}
              {part.note ? (
                <Txt style={{ ...type.small, color: c.destructive, paddingLeft: 26 }}>
                  {`${part.note} Its ${amountText(Number(amounts[i]), digits)} ${unit} stays in your wallet.`}
                </Txt>
              ) : null}
              {part.signature ? (
                <View style={{ paddingLeft: 26 }}>
                  <SolscanLink signature={part.signature} />
                </View>
              ) : null}
            </View>
          )
        })}
      </View>

      <Field style={{ gap: 12 }}>
        <Row label="Approvals" value="One, for every part" />
        <Row label="Sent" value="By your wallet" />
        {jitoTip > 0 ? <Row label="MEV protection" value={`Jito tip · ${jitoTip.toFixed(6)} SOL`} /> : null}
        <Row label="Hermes fee" value="0%" />
      </Field>

      {/* Kept short for signing, like the single deposit: a part's recent incident only */}
      {status !== 'done'
        ? list.map((route) =>
            incidentNote(route) ? (
              <Notice key={route.id} tone="destructive">{`${route.name}. ${incidentNote(route)}`}</Notice>
            ) : null,
          )
        : null}

      {error && status === 'error' ? <Notice tone="destructive">{error}</Notice> : null}
      {error && status === 'unknown' ? <Notice>{error}</Notice> : null}
      {status === 'partial' ? (
        <Notice>
          {`${landedCount} of ${list.length} parts landed and show in your Portfolio. The rest stays in your wallet. Try them again, or deposit them into one route.`}
        </Notice>
      ) : null}
      {status === 'done' ? (
        <Notice tone="ink">
          Split confirmed. Each part is earning in its route. Withdraw any of them from your Portfolio.
        </Notice>
      ) : null}
    </Page>
  )
}

function PartIcon({ status }: { status: PartStatus }) {
  const { c } = useTheme()
  if (status === 'landed') return <Ionicons name="checkmark" size={16} color={c.ink} accessibilityLabel="Landed" />
  if (status === 'failed') {
    return <Ionicons name="alert-circle" size={16} color={c.destructive} accessibilityLabel="Didn’t land" />
  }
  if (status === 'sending') return <ActivityIndicator size="small" color={c.muted} style={{ width: 16, height: 16 }} />
  return (
    <View
      accessibilityElementsHidden
      style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: c.ornament }}
    />
  )
}
