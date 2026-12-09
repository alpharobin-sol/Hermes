import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Linking, Pressable, View } from 'react-native'

import { Hermes } from '@/features/hermes/api'
import { usePeg } from '@/features/hermes/data'
import { amountText, gapText, pctText } from '@/features/hermes/format'
import {
  decodeTransaction,
  errorText,
  followTransaction,
  isDeclined,
  minContextSlot,
  signatureText,
} from '@/features/hermes/solana'
import { fonts, type } from '@/features/hermes/theme'
import { PriceCheckRow } from '@/features/hermes/market-check'
import {
  Button,
  Card,
  Eyebrow,
  Loading,
  Logo,
  Notice,
  Num,
  Row,
  Screen,
  Segmented,
  StatePill,
  Txt,
} from '@/features/hermes/ui'

type Step =
  | { kind: 'review' }
  | { kind: 'building' }
  | { kind: 'signing' }
  | { kind: 'landing'; signature: string }
  | { kind: 'done'; signature: string }
  | { kind: 'failed'; message: string; signature?: string }

const SHARES = [
  { value: '0.25', label: '25%' },
  { value: '0.5', label: '50%' },
  { value: '1', label: 'Max' },
] as const

// Takes a position out, the same way Portfolio's Withdraw does on the website: a staking token swaps back to SOL on
// Jupiter, a lending position comes back through the protocol's own withdrawal. Hermes builds and simulates it, your
// wallet signs and sends it.
export default function WithdrawScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { account, signAndSendTransaction } = useMobileWallet()
  const queryClient = useQueryClient()
  const [share, setShare] = useState<'0.25' | '0.5' | '1'>('1')
  const [step, setStep] = useState<Step>({ kind: 'review' })

  const portfolio = useQuery({
    queryKey: ['portfolio', account?.address],
    queryFn: () => Hermes.portfolio(account!.address),
    enabled: Boolean(account),
  })
  const peg = usePeg()
  const position = portfolio.data?.positions.find((p) => p.routeId === id && p.holding.amount > 0)
  const token = peg.data?.tokens.find((t) => t.id === id)

  // Lending counts in the route's token, a staking token or vault in what the wallet holds (the website's rule)
  const lending = position?.category === 'lending'
  const unit = position ? (lending ? position.token : position.holding.symbol) : ''
  const held = position ? (lending ? (position.value ?? 0) : position.holding.amount) : 0
  const all = share === '1'
  const amount = trimAmount(held * Number(share))
  const params = account
    ? { routeId: id, userPublicKey: account.address as string, ...(all ? { all: true } : { amount }) }
    : null

  const quote = useQuery({
    queryKey: ['withdraw-quote', id, account?.address, all ? 'all' : amount],
    queryFn: () => Hermes.withdrawQuote(params!),
    enabled: Boolean(params && position) && step.kind === 'review',
    refetchInterval: 15_000,
    retry: false,
  })
  const q = quote.data
  const cost = q
    ? (q.cost ?? (q.value && Number(q.value) > 0 ? 1 - Number(q.outAmount) / Number(q.value) : null))
    : null
  const path = q
    ? q.method === 'direct'
      ? (q.position ?? position?.name ?? 'The protocol')
      : q.routeLabels.length
        ? `Jupiter via ${[...new Set(q.routeLabels)].join(', ')}`
        : 'Jupiter'
    : null

  async function onWithdraw() {
    if (!params) return
    setStep({ kind: 'building' })
    let signature: string | undefined
    try {
      const built = await Hermes.withdrawBuild(params)
      const transaction = decodeTransaction(built.transaction)
      const slot = await minContextSlot()
      setStep({ kind: 'signing' })
      signature = signatureText(await signAndSendTransaction(transaction, slot))
      Hermes.reportUsage(built.usageId, signature)
      setStep({ kind: 'landing', signature })
      const landing = await followTransaction(signature, built.lastValidBlockHeight)
      if (landing === 'confirmed') {
        setStep({ kind: 'done', signature })
        void queryClient.invalidateQueries({ queryKey: ['portfolio'] })
        void queryClient.invalidateQueries({ queryKey: ['balance'] })
      } else if (landing === 'failed') {
        setStep({
          kind: 'failed',
          signature,
          message: 'The withdrawal failed on chain, so your position stayed as it was.',
        })
      } else {
        setStep({
          kind: 'failed',
          signature,
          message: "Hermes couldn't confirm it landed. Check Solscan before you try again.",
        })
      }
    } catch (error) {
      setStep({
        kind: 'failed',
        signature,
        message: isDeclined(error) ? 'You declined in your wallet. Nothing was sent.' : errorText(error),
      })
    }
  }

  const busy = step.kind === 'building' || step.kind === 'signing' || step.kind === 'landing'

  return (
    <Screen>
      <Stack.Screen options={{ title: position ? `Withdraw from ${position.name}` : 'Withdraw' }} />

      {!account ? (
        <Card>
          <Txt>Connect your wallet in Portfolio first.</Txt>
          <Button kind="soft" onPress={() => router.back()}>
            Back
          </Button>
        </Card>
      ) : null}

      {account && portfolio.isLoading ? <Loading /> : null}

      {account && portfolio.data && !position ? (
        <Card>
          <Txt>This wallet holds nothing in this route right now.</Txt>
          <Button kind="soft" onPress={() => router.back()}>
            Back
          </Button>
        </Card>
      ) : null}

      {position ? (
        <>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Logo routeId={id} />
              <View style={{ flex: 1, gap: 2 }}>
                <Txt muted style={type.small}>
                  You withdraw
                </Txt>
                <Num style={{ ...type.title, fontFamily: fonts.semibold }}>
                  {amountText(all ? held : Number(amount))} {unit}
                </Num>
              </View>
              {token ? <StatePill state={token.state} /> : null}
            </View>
            <Segmented label="How much" options={[...SHARES]} value={share} onChange={setShare} disabled={busy} />
          </Card>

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
                  ≈ {amountText(q.outAmount)} {q.outputToken.symbol}
                </Num>
                <View style={{ gap: 8 }}>
                  <Row label="Quote" value={path} />
                  {q.method !== 'direct' ? (
                    <Row label="At least" value={`${amountText(q.minOutAmount)} ${q.outputToken.symbol}`} />
                  ) : null}
                  {q.value ? <Row label="Pool value" value={`${amountText(q.value)} SOL`} /> : null}
                  {cost !== null && q.value ? <Row label="Cost against pool value" value={pctText(cost)} /> : null}
                  {q.method !== 'direct' ? (
                    <Row label="Slippage limit" value={`${(q.slippageBps / 100).toFixed(2)}%`} />
                  ) : null}
                  {q.available !== null && q.available !== undefined && Number(q.available) < held ? (
                    <Row label="Can leave right now" value={`${amountText(q.available, 2)} ${position.token}`} />
                  ) : null}
                  {q.rentBackSol && Number(q.rentBackSol) > 0 ? (
                    <Row label="Account rent back" value={`${amountText(q.rentBackSol, 4)} SOL`} />
                  ) : null}
                  {q.jitoTipSol ? (
                    <Row label="MEV protection" value={`Jito tip · ${q.jitoTipSol.toFixed(6)} SOL`} />
                  ) : null}
                  {token ? <Row label="Market gap now" value={gapText(token.gap)} /> : null}
                  {q.method !== 'direct' ? (
                    <PriceCheckRow
                      from={{ mint: q.inputToken.mint, amount: Number(q.inAmount) }}
                      to={{ mint: q.outputToken.mint, amount: Number(q.outAmount) }}
                    />
                  ) : null}
                  <Row label="Hermes fee" value="None" />
                </View>
              </>
            ) : null}
          </Card>

          {step.kind === 'review' || step.kind === 'building' || step.kind === 'signing' ? (
            <Button disabled={!q} busy={busy} onPress={() => void onWithdraw()}>
              {step.kind === 'building'
                ? 'Building…'
                : step.kind === 'signing'
                  ? 'Approve in your wallet'
                  : 'Sign and withdraw'}
            </Button>
          ) : null}

          {step.kind === 'landing' ? <Status text="Sent. Waiting for it to land…" signature={step.signature} /> : null}
          {step.kind === 'done' ? (
            <>
              <Status
                text={`Done. The ${q?.outputToken.symbol ?? 'funds'} is in your wallet.`}
                signature={step.signature}
              />
              <Button kind="soft" onPress={() => router.back()}>
                Close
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
            Hermes builds and checks the withdrawal, your wallet signs and sends it. Real funds on mainnet.
          </Txt>
        </>
      ) : null}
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

function trimAmount(value: number): string {
  return value.toFixed(9).replace(/\.?0+$/, '')
}
