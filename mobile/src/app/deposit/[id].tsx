import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Linking, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native'

import { Hermes } from '@/features/hermes/api'
import { useBalance, useRoutes, useStable, useStatus } from '@/features/hermes/data'
import { stableWarning } from '@/features/hermes/market-cards'
import { amountText, pctText } from '@/features/hermes/format'
import {
  incidentNote,
  liveWarning,
  routeLabel,
  routePaused,
  safetyText,
  type DepositToken,
} from '@/features/hermes/routes'
import {
  decodeTransaction,
  errorText,
  followTransaction,
  isDeclined,
  minContextSlot,
  signatureText,
} from '@/features/hermes/solana'
import { colors, fonts, radius, tabular, type } from '@/features/hermes/theme'
import { Button, Card, Eyebrow, Loading, Logo, Notice, Num, Row, Screen, Txt } from '@/features/hermes/ui'
import { PriceCheckRow } from '@/features/hermes/market-check'

type Step =
  | { kind: 'review' }
  | { kind: 'building' }
  | { kind: 'signing' }
  | { kind: 'landing'; signature: string }
  | { kind: 'done'; signature: string }
  | { kind: 'failed'; message: string; signature?: string }

const SHARES = [
  { label: '25%', share: 0.25 },
  { label: '50%', share: 0.5 },
  { label: 'Max', share: 1 },
] as const

// A deposit into one route. Hermes builds the transaction and simulates it; your wallet signs and sends it, so nothing
// passes through Hermes. The same API and checks as the website's deposit dialog.
export default function DepositScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { account, connect, signAndSendTransaction } = useMobileWallet()
  const queryClient = useQueryClient()
  const routes = useRoutes()
  const status = useStatus()
  const stable = useStable()
  const route = routes.data?.routes.find((r) => r.id === id)
  const token = (route?.token ?? 'SOL') as DepositToken
  const balance = useBalance(account?.address, token)
  const sol = useBalance(account?.address, 'SOL')
  const [input, setInput] = useState('')
  const [amount, setAmount] = useState('') // the typed amount, settled for quoting
  const [step, setStep] = useState<Step>({ kind: 'review' })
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
    try {
      const built = await Hermes.depositBuild({ routeId: route.id, amount, userPublicKey: account.address })
      // Mainnet builds one transaction. Devnet may add pool updates first, signed and sent in order.
      const list = built.transactions?.length ? built.transactions : [built.transaction]
      for (const [index, base64] of list.entries()) {
        const transaction = decodeTransaction(base64)
        const slot = await minContextSlot()
        setStep({ kind: 'signing' })
        signature = signatureText(await signAndSendTransaction(transaction, slot))
        if (index === list.length - 1) Hermes.reportUsage(built.usageId, signature)
        setStep({ kind: 'landing', signature })
        const landing = await followTransaction(signature, built.lastValidBlockHeight)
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
    } catch (error) {
      setStep({
        kind: 'failed',
        signature,
        message: isDeclined(error) ? 'You declined in your wallet. Nothing was sent.' : errorText(error),
      })
    }
  }

  if (!route) {
    return <Screen>{routes.isLoading ? <Loading /> : <Txt>This route isn’t listed right now.</Txt>}</Screen>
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
        ? `Jupiter via ${[...new Set(q.routeLabels)].join(', ')}`
        : 'Jupiter'
    : null

  return (
    <Screen>
      <Stack.Screen options={{ title: `Deposit into ${routeLabel(route)}` }} />

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Logo routeId={route.id} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt style={{ fontFamily: fonts.semibold }}>{route.name}</Txt>
            <Txt muted style={type.small}>
              {safetyText(route)} · {pctText(route.apy)} APY
            </Txt>
          </View>
        </View>

        <View style={styles.field}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt muted style={type.small}>
              Amount
            </Txt>
            <Txt muted style={[type.small, tabular]}>
              {account
                ? `Balance: ${balance.data === undefined ? '…' : amountText(balance.data, token === 'SOL' ? 4 : 2)} ${token}`
                : 'Balance: —'}
            </Txt>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              value={input}
              onChangeText={(text) => setInput(text.replace(',', '.').replace(/[^0-9.]/g, ''))}
              placeholder="0.00"
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              editable={!busy}
              accessibilityLabel={`Amount in ${token}`}
              style={[styles.input, tabular]}
              maxFontSizeMultiplier={1.4}
            />
            <Txt style={{ ...type.lead, fontFamily: fonts.semibold }}>{token}</Txt>
          </View>
          {account ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {SHARES.map((option) => (
                <Pressable
                  key={option.label}
                  accessibilityRole="button"
                  disabled={busy || spendable === null}
                  onPress={() => setShare(option.share)}
                  style={({ pressed }) => [styles.chip, pressed && { opacity: 0.8 }]}
                >
                  <Txt style={{ ...type.small, fontFamily: fonts.semibold }}>{option.label}</Txt>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
        {shortSol ? (
          <Notice>{`A first deposit here needs about ${reserve.toFixed(4)} SOL beside your ${token} for fees and accounts.`}</Notice>
        ) : null}
        {blocker && valid ? <Notice>{blocker}</Notice> : null}
      </Card>

      {valid && !blocker ? (
        <Card>
          <Eyebrow>You get</Eyebrow>
          {quote.isLoading ? <Loading /> : null}
          {quote.isError ? (
            <Notice tone="destructive">
              {quote.error instanceof Error ? quote.error.message : 'No quote right now.'}
            </Notice>
          ) : null}
          {q ? (
            <>
              <Num style={{ fontFamily: fonts.serif, fontSize: 34, lineHeight: 40 }}>
                {`≈ ${amountText(q.outAmount)} ${q.outputToken.symbol}`}
              </Num>
              <Txt muted style={type.small}>
                {q.position ? `Held in your own ${q.position} account, not in your wallet.` : 'Lands in your wallet.'}
              </Txt>
              <View style={{ gap: 8 }}>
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
                    valueStyle={{ color: colors.muted }}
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
                {q.jitoTipSol ? (
                  <Row label="MEV protection" value={`Jito tip · ${q.jitoTipSol.toFixed(6)} SOL`} />
                ) : null}
                <Row label="Hermes fee" value="None" />
              </View>
            </>
          ) : null}
        </Card>
      ) : null}

      {liveWarning(route) ? <Notice>{liveWarning(route)}</Notice> : null}
      {stableWarning(stable.data, route.token) ? <Notice>{stableWarning(stable.data, route.token)}</Notice> : null}
      {incidentNote(route) ? <Notice tone="destructive">{incidentNote(route)}</Notice> : null}

      {!account ? (
        <>
          <Button onPress={() => void onConnect()}>Connect wallet</Button>
          {connectError ? <Notice>{connectError}</Notice> : null}
        </>
      ) : step.kind === 'review' || step.kind === 'building' || step.kind === 'signing' ? (
        <Button disabled={!q || Boolean(blocker)} busy={busy} onPress={() => void onDeposit()}>
          {step.kind === 'building'
            ? 'Building…'
            : step.kind === 'signing'
              ? 'Approve in your wallet'
              : 'Sign and deposit'}
        </Button>
      ) : null}

      {step.kind === 'landing' ? <Status text="Sent. Waiting for it to land…" signature={step.signature} /> : null}
      {step.kind === 'done' ? (
        <>
          <Status text={`Done. Your deposit into ${route.name} landed.`} signature={step.signature} />
          <Button kind="soft" onPress={() => router.replace('/portfolio')}>
            Open Portfolio
          </Button>
        </>
      ) : null}
      {step.kind === 'failed' ? (
        <>
          <Notice tone="destructive">{step.message}</Notice>
          {step.signature ? <SolscanLink signature={step.signature} /> : null}
          <Button kind="soft" onPress={() => setStep({ kind: 'review' })}>
            Back to the quote
          </Button>
        </>
      ) : null}

      <Txt muted style={{ ...type.micro, textAlign: 'center' }}>
        Hermes builds and simulates the deposit, your wallet signs and sends it. Real funds on mainnet, start small.
      </Txt>
    </Screen>
  )
}

function Status({ text, signature }: { text: string; signature: string }) {
  return (
    <Card style={{ gap: 8 }}>
      <Txt style={{ fontFamily: fonts.semibold }}>{text}</Txt>
      <SolscanLink signature={signature} />
    </Card>
  )
}

function SolscanLink({ signature }: { signature: string }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`https://solscan.io/tx/${signature}`)}>
      <Txt muted style={{ ...type.small, textDecorationLine: 'underline' }}>
        See it on Solscan
      </Txt>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  field: { backgroundColor: colors.plate, borderRadius: radius.field, padding: 12, gap: 8 },
  input: {
    flex: 1,
    // A web TextInput keeps a width of its own (20 characters) unless allowed to shrink, which pushed the token off
    minWidth: 0,
    color: colors.foreground,
    fontFamily: fonts.semibold,
    fontSize: 28,
    lineHeight: 34,
    paddingVertical: 4,
    // The field's own fill marks it; the browser's focus ring is for the web preview only
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  chip: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: colors.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
