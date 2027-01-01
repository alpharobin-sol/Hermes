import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Platform, TextInput, View } from 'react-native'

import { useAmountText } from '@/features/hermes/amount'
import { syncHeld } from '@/features/hermes/alerts'
import { useQuoteTracking } from '@/features/hermes/analytics'
import { Hermes } from '@/features/hermes/api'
import { useBalance, useRoutes, useStable, useStatus } from '@/features/hermes/data'
import { stableWarning } from '@/features/hermes/market-cards'
import { amountText, pctText } from '@/features/hermes/format'
import { markStep } from '@/features/hermes/onboarding'
import {
  incidentNote,
  largeShareNote,
  liveWarning,
  routeLabel,
  routePaused,
  type DepositToken,
} from '@/features/hermes/routes'
import {
  decodeTransaction,
  errorText,
  followTransaction,
  isDeclined,
  landingResult,
  minContextSlot,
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
  TokenMark,
  Txt,
  stepWords,
  useSpoken,
} from '@/features/hermes/ui'
import { PriceCheckRow } from '@/features/hermes/market-check'
import { Amount, SeamArrow, SendState, Side, type SendStep as Step } from '@/features/hermes/sign'
import { routerLabel } from '@/features/hermes/router-label'
import { useHermesConnect } from '@/features/hermes/history-pass'

const SHARES = [
  { label: '25%', share: 0.25 },
  { label: '50%', share: 0.5 },
  { label: 'Max', share: 1 },
] as const

// A deposit into one route. Hermes builds the transaction and simulates it; your wallet signs and sends it, so nothing
// passes through Hermes. The same API and checks as the website's deposit dialog.
export default function DepositScreen() {
  const { c } = useTheme()
  const { id, amount: preset } = useLocalSearchParams<{ id: string; amount?: string }>()
  const { account, signAndSendTransaction } = useMobileWallet()
  const connect = useHermesConnect()
  const queryClient = useQueryClient()
  const routes = useRoutes()
  const status = useStatus()
  const stable = useStable()
  const route = routes.data?.routes.find((r) => r.id === id)
  const token = (route?.token ?? 'SOL') as DepositToken
  const balance = useBalance(account?.address, token)
  const sol = useBalance(account?.address, 'SOL')
  const [input, setInput] = useState(preset ?? '')
  const box = useAmountText(input, setInput)
  const [amount, setAmount] = useState(preset ?? '') // the typed amount, settled for quoting
  const [step, setStep] = useState<Step>({ kind: 'review' })
  // In-app events (features/hermes/analytics.ts): a quote asked for, and left unsigned if it closes before signing
  useQuoteTracking('deposit', id, step.kind === 'failed' && step.signature ? 'landing' : step.kind)
  const [connectError, setConnectError] = useState<string | null>(null)

  // Quote once typing pauses
  useEffect(() => {
    const timer = setTimeout(() => setAmount(input.trim()), 400)
    return () => clearTimeout(timer)
  }, [input])

  const reserve = route?.solReserve ?? 0
  const spendable =
    balance.data === undefined ? null : Math.max(0, token === 'SOL' ? balance.data - reserve : balance.data)
  const value = Number(amount)
  const valid = amount !== '' && Number.isFinite(value) && value > 0
  const overCap = valid && route?.depositCap !== null && route?.depositCap !== undefined && value > route.depositCap
  const overBalance = valid && spendable !== null && value > spendable + 1e-12
  const shortSol = token !== 'SOL' && sol.data !== undefined && sol.data < reserve
  const open = route ? (status.data?.deposits.open ?? true) && !routePaused(route) && route.deposit !== null : false

  const quote = useQuery({
    queryKey: ['deposit-quote', id, amount, account?.address],
    queryFn: () => Hermes.depositQuote({ routeId: id, amount, userPublicKey: account?.address }),
    enabled: Boolean(route && valid && !overCap && open) && step.kind === 'review',
    refetchInterval: 15_000,
    retry: false,
  })
  const q = quote.data
  useSpoken(q ? `${amount}` : null, q ? `You get about ${amountText(q.outAmount)} ${q.outputToken.symbol}.` : '')
  useSpoken(step.kind, stepWords(step.kind, 'Deposit confirmed.'))

  async function onConnect() {
    setConnectError(null)
    try {
      await connect()
    } catch (error) {
      setConnectError(isDeclined(error) ? 'You closed the wallet before connecting.' : errorText(error))
    }
  }

  function setShare(share: number) {
    if (spendable === null) return
    const decimals = token === 'SOL' ? 6 : 2
    const factor = 10 ** decimals
    setInput(String(Math.floor(spendable * share * factor) / factor))
  }

  async function onDeposit() {
    if (!account || !route) return
    setStep({ kind: 'building' })
    let signature: string | undefined
    // How each send goes is reported for this deposit and its route (Engine IV), never the wallet
    let usageId: string | null | undefined
    let asking = false
    const report = (step: 'wallet-send' | 'end', result: string, reason: string | null = null) =>
      Hermes.reportSend(usageId, { kind: 'deposit', routeId: route.id, step, result, reason })
    try {
      const built = await Hermes.depositBuild({ routeId: route.id, amount, userPublicKey: account.address })
      usageId = built.usageId
      // Mainnet builds one transaction. Devnet may add pool updates first, signed and sent in order.
      const list = built.transactions?.length ? built.transactions : [built.transaction]
      for (const [index, base64] of list.entries()) {
        const transaction = decodeTransaction(base64)
        const slot = await minContextSlot()
        setStep({ kind: 'signing' })
        asking = true
        signature = signatureText(await signAndSendTransaction(transaction, slot))
        asking = false
        report('wallet-send', 'sent')
        if (index === list.length - 1) Hermes.reportUsage(built.usageId, signature)
        setStep({ kind: 'landing', signature })
        const landing = await followTransaction(signature, built.lastValidBlockHeight)
        report('end', landingResult(landing))
        if (landing === 'failed') {
          setStep({
            kind: 'failed',
            signature,
            message: 'The deposit failed on chain, so your funds stayed in your wallet.',
          })
          return
        }
        if (landing === 'expired') {
          setStep({
            kind: 'failed',
            signature,
            message: "Hermes couldn't confirm it landed. Check Solscan before you try again.",
          })
          return
        }
      }
      setStep({ kind: 'done', signature: signature! })
      void queryClient.invalidateQueries({ queryKey: ['portfolio'] })
      void queryClient.invalidateQueries({ queryKey: ['balance'] })
      // Alerts that follow the wallet take in the new route, and Getting started ticks its deposit step
      syncHeld([route.id], false)
      markStep('deposit')
    } catch (error) {
      if (asking) {
        const result = sendResult(error)
        report('wallet-send', result.send, result.reason)
        report('end', result.end, result.reason)
      }
      setStep({
        kind: 'failed',
        signature,
        message: isDeclined(error) ? 'You declined in your wallet. Nothing was sent.' : errorText(error),
      })
    }
  }

  if (!route) {
    return (
      <Page close title="Deposit">
        {routes.isLoading ? <Loading /> : <Txt>This route isn’t listed right now.</Txt>}
      </Page>
    )
  }

  const busy = step.kind === 'building' || step.kind === 'signing' || step.kind === 'landing'
  const blocker = !open
    ? 'Deposits are paused right now. Withdrawals stay open.'
    : overCap
      ? `In beta a deposit is up to ${route.depositCap?.toLocaleString('en-US')} ${token}.`
      : overBalance
        ? token === 'SOL'
          ? `Your wallet has ${amountText(spendable, 4)} SOL to deposit after ${reserve.toFixed(4)} SOL kept for fees and accounts.`
          : `Your wallet has ${amountText(spendable, 2)} ${token}.`
        : null
  const path = q
    ? q.method === 'direct'
      ? `${route.name}, direct`
      : q.routeLabels.length
        ? routerLabel([...new Set(q.routeLabels)], ', ')
        : 'Jupiter'
    : null

  const main = !account ? (
    <Button onPress={() => void onConnect()}>Connect wallet</Button>
  ) : step.kind === 'done' ? (
    <Button kind="soft" onPress={() => router.replace('/portfolio')}>
      Open Portfolio
    </Button>
  ) : step.kind === 'failed' ? (
    <Button kind="soft" onPress={() => setStep({ kind: 'review' })}>
      Back to the quote
    </Button>
  ) : (
    <Button disabled={!q || Boolean(blocker) || step.kind === 'landing'} busy={busy} onPress={() => void onDeposit()}>
      {step.kind === 'building'
        ? 'Building…'
        : step.kind === 'signing'
          ? 'Approve in your wallet'
          : step.kind === 'landing'
            ? 'Landing…'
            : 'Sign and deposit'}
    </Button>
  )

  return (
    <Page
      close
      title="Review deposit"
      footer={
        <>
          {main}
          {connectError ? <Notice>{connectError}</Notice> : null}
          <Txt muted style={{ ...type.micro, textAlign: 'center' }}>
            Hermes builds and simulates it. Your wallet signs and sends it.
          </Txt>
        </>
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Logo routeId={route.id} size={44} />
        <View style={{ flex: 1, gap: 2 }}>
          <Serif size="title" style={{ lineHeight: 24 }}>{`Deposit into ${routeLabel(route)}`}</Serif>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <SafetyText score={route.safety?.score} />
            <Txt muted style={[type.small, tabular]}>{`· ${pctText(route.apy)} APY`}</Txt>
          </View>
        </View>
      </View>

      <Plaque innerStyle={{ padding: 12, gap: 0 }}>
        <Side
          label="You pay"
          right={
            account
              ? `Balance: ${balance.data === undefined ? '…' : amountText(balance.data, token === 'SOL' ? 4 : 2)}`
              : 'Balance: —'
          }
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              {...box}
              placeholder="0.00"
              placeholderTextColor={c.placeholder}
              keyboardType="decimal-pad"
              editable={!busy}
              accessibilityLabel={`Amount in ${token}`}
              maxFontSizeMultiplier={1.2}
              style={[
                {
                  flex: 1,
                  minWidth: 0,
                  color: c.foreground,
                  fontFamily: fonts.semibold,
                  fontSize: 26,
                  lineHeight: 32,
                  paddingVertical: 2,
                },
                tabular,
                Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
              ]}
            />
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                height: 40,
                borderRadius: 20,
                paddingLeft: 6,
                paddingRight: 14,
                backgroundColor: c.secondary,
              }}
            >
              <TokenMark token={token} size={28} />
              <Txt style={{ fontFamily: fonts.semibold }}>{token}</Txt>
            </View>
          </View>
          {account ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {SHARES.map((option) => (
                <Button
                  key={option.label}
                  kind="soft"
                  size={32}
                  disabled={busy || spendable === null}
                  onPress={() => setShare(option.share)}
                  style={{ backgroundColor: c.card }}
                >
                  {option.label}
                </Button>
              ))}
            </View>
          ) : null}
        </Side>
        <SeamArrow />
        <Side label="You get">
          {quote.isLoading ? <Loading /> : null}
          {!valid ? <Amount value="0.00" unit={route.receipt ?? token} muted /> : null}
          {q ? (
            <>
              <Amount value={`≈ ${amountText(q.outAmount)}`} unit={q.outputToken.symbol} />
              <Txt muted style={type.small}>
                {q.position ? `Held in your own ${q.position} account, not in your wallet.` : 'Lands in your wallet.'}
              </Txt>
            </>
          ) : null}
        </Side>
      </Plaque>

      {shortSol ? (
        <Notice>{`A first deposit here needs about ${reserve.toFixed(4)} SOL beside your ${token} for fees and accounts.`}</Notice>
      ) : null}
      {blocker && valid ? <Notice>{blocker}</Notice> : null}
      {quote.isError ? (
        <Notice tone="destructive">{quote.error instanceof Error ? quote.error.message : 'No quote right now.'}</Notice>
      ) : null}

      {q && valid && !blocker ? (
        <Field style={{ gap: 12 }}>
          <Row label="Path" value={path} />
          {q.method === 'jupiter-swap' ? (
            <>
              <Row label="At least" value={`${amountText(q.minOutAmount)} ${q.outputToken.symbol}`} />
              <Row label="Price impact" value={pctText(q.priceImpactPct / 100)} />
              <Row label="Slippage limit" value={`${(q.slippageBps / 100).toFixed(2)}%`} />
            </>
          ) : null}
          {q.compared?.map((other) => (
            <Row
              key={`${other.method}-${other.label ?? ''}`}
              label={`Checked: ${other.label ?? (other.method === 'direct' ? `${route.name}, direct` : 'Jupiter')}`}
              value={`${amountText(other.outAmount)} ${q.outputToken.symbol}`}
              valueStyle={{ color: c.muted }}
            />
          ))}
          {/* What lands against what leaves, at CoinGecko's prices. A lending position is no token to price */}
          {!q.position ? (
            <PriceCheckRow
              from={{ mint: q.inputToken.mint, amount: Number(q.inAmount) }}
              to={{ mint: q.outputToken.mint, amount: Number(q.outAmount) }}
            />
          ) : null}
          {q.setupCostSol && Number(q.setupCostSol) > 0 ? (
            <Row label="One-time account rent" value={`${amountText(q.setupCostSol, 4)} SOL`} />
          ) : null}
          {q.jitoTipSol ? <Row label="MEV protection" value={`Jito tip · ${q.jitoTipSol.toFixed(6)} SOL`} /> : null}
          <Row label="Hermes fee" value="0%" />
        </Field>
      ) : null}

      {largeShareNote(route, value) ? <Notice>{largeShareNote(route, value)}</Notice> : null}
      {liveWarning(route) ? <Notice>{liveWarning(route)}</Notice> : null}
      {stableWarning(stable.data, route.token) ? <Notice>{stableWarning(stable.data, route.token)}</Notice> : null}
      {incidentNote(route) ? <Notice tone="destructive">{incidentNote(route)}</Notice> : null}

      <SendState step={step} doneText={`Done. Your deposit into ${route.name} landed.`} />
    </Page>
  )
}
