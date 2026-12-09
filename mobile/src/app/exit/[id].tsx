import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Linking, Pressable, StyleSheet, View } from 'react-native'

import { Hermes } from '@/features/hermes/api'
import { amountText, gapText, pctText } from '@/features/hermes/format'
import {
  decodeTransaction,
  errorText,
  followTransaction,
  isDeclined,
  minContextSlot,
  signatureText,
} from '@/features/hermes/solana'
import { colors, fonts, type } from '@/features/hermes/theme'
import { Button, Card, Eyebrow, Loading, Logo, Notice, Num, Row, Screen, StatePill, Txt } from '@/features/hermes/ui'

const SHARES = [
  { label: '25%', share: 0.25 },
  { label: '50%', share: 0.5 },
  { label: 'Max', share: 1 },
] as const

type Step =
  | { kind: 'review' }
  | { kind: 'building' }
  | { kind: 'signing' }
  | { kind: 'landing'; signature: string }
  | { kind: 'done'; signature: string }
  | { kind: 'failed'; message: string; signature?: string }

// Sells a staking token back to SOL on Jupiter. Hermes builds the swap and simulates it, your wallet signs and sends
// it: Hermes never holds the token or the SOL.
export default function ExitScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { account, signAndSendTransaction } = useMobileWallet()
  const queryClient = useQueryClient()
  const [share, setShare] = useState<number>(1)
  const [step, setStep] = useState<Step>({ kind: 'review' })

  const portfolio = useQuery({
    queryKey: ['portfolio', account?.address],
    queryFn: () => Hermes.portfolio(account!.address),
    enabled: Boolean(account),
  })
  const peg = useQuery({ queryKey: ['peg'], queryFn: Hermes.pegList })
  const position = portfolio.data?.positions.find((p) => p.routeId === id && p.holding.amount > 0)
  const token = peg.data?.tokens.find((t) => t.id === id)

  const all = share === 1
  const amount = position ? trimAmount(position.holding.amount * share) : undefined
  const params = account
    ? { routeId: id, userPublicKey: account.address as string, ...(all ? { all: true } : { amount }) }
    : null

  const quote = useQuery({
    queryKey: ['withdraw-quote', id, account?.address, all ? 'all' : amount],
    queryFn: () => Hermes.withdrawQuote(params!),
    enabled: Boolean(params && position) && step.kind === 'review',
    refetchInterval: 15_000,
  })
  const q = quote.data
  const cost = q
    ? (q.cost ?? (q.value && Number(q.value) > 0 ? 1 - Number(q.outAmount) / Number(q.value) : null))
    : null

  async function onExit() {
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
      } else if (landing === 'failed') {
        setStep({
          kind: 'failed',
          signature,
          message: 'The swap failed on chain, so your tokens stayed in your wallet.',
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
      <Stack.Screen options={{ title: position ? `Exit ${position.holding.symbol}` : 'Exit to SOL' }} />

      {!account ? (
        <Card>
          <Txt>Connect your wallet in Your tokens first.</Txt>
          <Button kind="soft" onPress={() => router.back()}>
            Back
          </Button>
        </Card>
      ) : null}

      {account && portfolio.isLoading ? <Loading /> : null}

      {account && portfolio.data && !position ? (
        <Card>
          <Txt>This wallet holds none of this token right now.</Txt>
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
                  You sell
                </Txt>
                <Num style={{ ...type.title, fontFamily: fonts.semibold }}>
                  {amountText(all ? position.holding.amount : Number(amount))} {position.holding.symbol}
                </Num>
              </View>
              {token ? <StatePill state={token.state} /> : null}
            </View>
            <View style={styles.segmented}>
              {SHARES.map((option) => (
                <Pressable
                  key={option.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: option.share === share }}
                  disabled={busy}
                  onPress={() => setShare(option.share)}
                  style={[styles.segment, option.share === share && { backgroundColor: colors.hairline }]}
                >
                  <Txt
                    style={{
                      ...type.small,
                      fontFamily: fonts.semibold,
                      color: option.share === share ? colors.foreground : colors.muted,
                    }}
                  >
                    {option.label}
                  </Txt>
                </Pressable>
              ))}
            </View>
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
                  <Row
                    label="Quote"
                    value={q.routeLabels.length ? `Jupiter via ${[...new Set(q.routeLabels)].join(', ')}` : 'Jupiter'}
                  />
                  <Row label="At least" value={`${amountText(q.minOutAmount)} ${q.outputToken.symbol}`} />
                  {q.value ? <Row label="Pool value" value={`${amountText(q.value)} SOL`} /> : null}
                  <Row label="Cost against pool value" value={cost === null ? '—' : pctText(cost)} />
                  <Row label="Slippage limit" value={`${(q.slippageBps / 100).toFixed(2)}%`} />
                  {q.jitoTipSol ? (
                    <Row label="MEV protection" value={`Jito · ${q.jitoTipSol.toFixed(6)} SOL tip`} />
                  ) : null}
                  {token ? <Row label="Market gap now" value={gapText(token.gap)} /> : null}
                  <Row label="Hermes fee" value="None" />
                </View>
              </>
            ) : null}
          </Card>

          {step.kind === 'review' || step.kind === 'building' || step.kind === 'signing' ? (
            <Button disabled={!q} busy={busy} onPress={() => void onExit()}>
              {step.kind === 'building'
                ? 'Building…'
                : step.kind === 'signing'
                  ? 'Approve in your wallet'
                  : 'Sign and exit'}
            </Button>
          ) : null}

          {step.kind === 'landing' ? <Status text="Sent. Waiting for it to land…" signature={step.signature} /> : null}
          {step.kind === 'done' ? (
            <>
              <Status text="Done. The SOL is in your wallet." signature={step.signature} />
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
            Hermes builds and checks the swap, your wallet signs and sends it. Real funds on mainnet.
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

const styles = StyleSheet.create({
  segmented: { flexDirection: 'row', backgroundColor: colors.background, borderRadius: 20, padding: 2 },
  segment: { flex: 1, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
})
