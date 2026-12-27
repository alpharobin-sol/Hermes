import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Share, Text, View } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'

import { Hermes } from '@/features/hermes/api'
import {
  ClaimError,
  claimErrorText,
  claimUrl,
  Claims,
  forgetLink,
  lockSecret,
  newLinkWallet,
  rememberLink,
  updateLink,
} from '@/features/hermes/claim-links'
import { SwitchRow, TextField } from '@/features/hermes/claim-ui'
import {
  afterTransaction,
  exact,
  MaybeSent,
  reportFailure,
  reportLanding,
  usePortfolio,
} from '@/features/hermes/positions'
import { useBalance } from '@/features/hermes/data'
import { TOKEN_NAMES, type DepositToken } from '@/features/hermes/routes'
import { AmountInput } from '@/features/hermes/positions-ui'
import { SolscanLink } from '@/features/hermes/sign'
import {
  decodeTransaction,
  followTransaction,
  minContextSlot,
  nothingSent,
  signatureText,
} from '@/features/hermes/solana'
import { fonts, tabular, type, useTheme } from '@/features/hermes/theme'
import { Button, Field, LabelCaps, Loading, Logo, Notice, Page, Plaque, Serif, Txt } from '@/features/hermes/ui'

// Gift part of a position through a link, as Portfolio's Gift does on the website (frontend/components/app/
// gift-dialog.tsx). The phone makes a one-time wallet, Hermes builds the transaction moving the tokens into it, your
// wallet signs and sends it, and the link carries the one-time wallet's key. The link is kept on this phone before
// anything is signed, so a closed app never strands a gift. An optional question locks the link with its answer.

// What can be gifted: a position, or the wallet's own SOL, USDC or JupUSD
interface Gifted {
  routeId: string
  name: string
  holding: { amount: number; symbol: string }
}

type Status = 'ready' | 'building' | 'signing' | 'confirming' | 'done' | 'error' | 'unknown'

export default function GiftScreen() {
  const { c } = useTheme()
  const { id } = useLocalSearchParams<{ id: string }>()
  const { account, signAndSendTransaction } = useMobileWallet()
  const queryClient = useQueryClient()
  const owner = account?.address
  const portfolio = usePortfolio(owner)

  // The wallet's own SOL, USDC or JupUSD (token-SOL and the like) can be gifted too, as on the website
  const plainToken = id?.startsWith('token-') ? (id.slice(6) as DepositToken) : null
  const plain = useBalance(plainToken ? owner : undefined, plainToken ?? 'SOL')
  const plainPosition: Gifted | null =
    plainToken && plain.data !== undefined && plain.data > 0
      ? {
          routeId: id!,
          name: TOKEN_NAMES[plainToken] ?? plainToken,
          holding: { amount: plain.data, symbol: plainToken },
        }
      : null
  // The position as it stood when the screen opened: a whole gift empties it
  const live = plainPosition ?? portfolio.data?.positions.find((p) => p.routeId === id && p.holding.amount > 0)
  const [pinned, setPinned] = useState<Gifted | null>(null)
  if (live && !pinned) setPinned(live)
  const position = pinned ?? live ?? null
  // Plain SOL keeps back the gift's fee, the link's account and the wallet's minimum (more with Sponsor gas)
  const native = plainToken === 'SOL'
  const symbol = position?.holding.symbol ?? ''

  const [amount, setAmount] = useState('')
  const [all, setAll] = useState(false)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  // Sponsor gas: the gift also carries the claim's network fee, so the person claiming needs no SOL
  const [sponsor, setSponsor] = useState(false)
  const held = native
    ? Math.max(0, Math.floor(((position?.holding.amount ?? 0) - 0.0035 - (sponsor ? 0.001 : 0)) * 1e6) / 1e6)
    : (position?.holding.amount ?? 0)
  const [status, setStatus] = useState<Status>('ready')
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const gone = useRef(false)
  useEffect(
    () => () => {
      gone.current = true
    },
    [],
  )

  const typed = Number(amount)
  const asking = question.trim().length > 0
  const questionReady = !asking || (question.trim().length >= 3 && answer.trim().length >= 1)
  const valid = (all || (typed > 0 && typed <= held)) && questionReady
  const busy = status === 'building' || status === 'signing' || status === 'confirming'

  async function create() {
    if (!owner || !position || !valid) return
    let kept: string | null = null
    let signed = false
    try {
      setError(null)
      setStatus('building')
      const { secret, wallet } = await newLinkWallet()
      // A question link carries the secret locked with the answer; the phone keeps the plain secret to take it back
      const asked = asking ? question.trim() : null
      const shared = asked ? claimUrl(await lockSecret(secret, asked, answer)) : claimUrl(secret)
      const built = await Claims.gift({
        sender: owner,
        link: wallet.address,
        routeId: position.routeId,
        sponsor,
        ...(all ? { all: true } : { amount }),
      })
      if (gone.current) return
      kept = wallet.address
      // Kept before signing: if the app closes mid-send, the link is still under Sent links in Portfolio
      rememberLink({
        link: wallet.address,
        secret,
        routeId: position.routeId,
        name: position.name,
        symbol: built.symbol,
        amount: built.amount,
        createdAt: Date.now(),
        signature: null,
        ...(asked ? { question: asked, url: shared } : {}),
      })
      setStatus('signing')
      const report = { kind: 'gift', routeId: position.routeId } as const
      let sig: string
      try {
        sig = signatureText(await signAndSendTransaction(decodeTransaction(built.transaction), await minContextSlot()))
      } catch (err) {
        reportFailure(built.usageId, report, err)
        if (nothingSent(err)) throw err
        throw new MaybeSent(
          'Your wallet stopped before Hermes heard back, so the gift may have gone out. Check Sent links in Portfolio before you try again.',
        )
      }
      signed = true
      Hermes.reportSend(built.usageId, { ...report, step: 'wallet-send', result: 'sent' })
      Hermes.reportUsage(built.usageId, sig)
      setSignature(sig)
      setStatus('confirming')
      const landing = await followTransaction(sig, built.lastValidBlockHeight)
      reportLanding(built.usageId, report, landing)
      if (gone.current) return
      if (landing === 'failed') {
        forgetLink(wallet.address)
        throw new ClaimError('The gift failed on chain. Nothing left your wallet.')
      }
      if (landing === 'expired') {
        setError('Hermes couldn’t confirm the gift landed. Check Sent links in Portfolio before you try again.')
        setStatus('unknown')
        return
      }
      updateLink(wallet.address, { signature: sig })
      setUrl(shared)
      setStatus('done')
      afterTransaction(queryClient)
    } catch (err) {
      // A link the wallet never sent (declined, cancelled, refused before signing) leaves Sent links again
      if (kept && !(err instanceof MaybeSent) && !signed) forgetLink(kept)
      if (gone.current) return
      if (err instanceof MaybeSent) {
        setError(err.message)
        setStatus('unknown')
        return
      }
      setError(claimErrorText(err, 'Nothing left your wallet.'))
      setStatus('error')
    }
  }

  async function copy() {
    if (!url) return
    await Clipboard.setStringAsync(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/portfolio'))

  const footer = !position ? null : status === 'done' && url ? (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Button size={52} icon={copied ? 'checkmark' : 'copy-outline'} style={{ flex: 1 }} onPress={() => void copy()}>
        {copied ? 'Copied' : 'Copy link'}
      </Button>
      <Button kind="soft" size={52} icon="share-outline" onPress={() => void Share.share({ message: url })}>
        Share
      </Button>
    </View>
  ) : status === 'unknown' ? (
    <Button kind="soft" size={52} onPress={leave}>
      Open Portfolio
    </Button>
  ) : (
    <Button size={52} icon="gift-outline" busy={busy} disabled={!owner || !valid || busy} onPress={() => void create()}>
      {status === 'building'
        ? 'Preparing…'
        : status === 'signing'
          ? 'Approve in your wallet'
          : status === 'confirming'
            ? 'Confirming…'
            : 'Create claim link'}
    </Button>
  )

  return (
    <Page title={position ? `Gift ${symbol}` : 'Gift'} close footer={footer}>
      {!owner ? (
        <Plaque>
          <Txt>Connect your wallet in Portfolio first.</Txt>
        </Plaque>
      ) : !position ? (
        portfolio.isLoading ? (
          <Loading label="Reading your position" />
        ) : (
          <Plaque>
            <Txt>{`You don’t hold this position now.`}</Txt>
            <Button kind="soft" onPress={leave}>
              Back
            </Button>
          </Plaque>
        )
      ) : status === 'done' && url ? (
        <Plaque innerStyle={{ gap: 16 }}>
          <Serif size="title">Your claim link is ready</Serif>
          <Txt muted style={type.small}>
            {plainToken ? 'Send it to the person it’s for.' : 'It keeps earning until someone claims it.'}
          </Txt>
          <Field style={{ gap: 8 }}>
            <LabelCaps>Claim link</LabelCaps>
            <Text
              selectable
              maxFontSizeMultiplier={1.2}
              style={[type.small, { fontFamily: fonts.medium, color: c.foreground }]}
            >
              {url}
            </Text>
          </Field>
          {signature ? <SolscanLink signature={signature} /> : null}
          <Txt muted style={type.small}>
            Anyone with this link can claim it. Send it only to the person it’s for, and never post it in public. Until
            it’s claimed, you can take it back from Sent links in Portfolio.
          </Txt>
        </Plaque>
      ) : (
        <Plaque innerStyle={{ gap: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Logo routeId={position.routeId} size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt style={{ fontFamily: fonts.semibold }} numberOfLines={1}>
                {position.name}
              </Txt>
              <Txt muted style={[type.small, tabular]} numberOfLines={1}>
                {`${exact(held)} ${symbol} in your wallet`}
              </Txt>
            </View>
          </View>
          <Field style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <LabelCaps>You gift</LabelCaps>
              <Button
                kind="soft"
                size={32}
                disabled={busy}
                onPress={() => {
                  setAmount(String(held))
                  // Every token but plain SOL can go whole; SOL leaves what the fee and accounts need
                  setAll(!native)
                }}
              >
                Max
              </Button>
            </View>
            <AmountInput
              value={amount}
              onChange={(value) => {
                setAmount(value)
                setAll(false)
              }}
              unit={symbol}
              editable={!busy}
              label={`Amount of ${symbol} to gift`}
            />
          </Field>
          <SwitchRow label="Sponsor gas" on={sponsor} onChange={setSponsor} disabled={busy} />
          <TextField
            label="Question (optional)"
            value={question}
            onChange={setQuestion}
            placeholder="They answer it to open the gift"
            maxLength={140}
            editable={!busy}
          />
          {asking ? (
            <TextField
              label="Answer"
              value={answer}
              onChange={setAnswer}
              placeholder="Your answer"
              maxLength={60}
              editable={!busy}
            />
          ) : null}
          {typed > held && !all ? <Notice>{`You hold ${exact(held)} ${symbol}.`}</Notice> : null}
          {error ? <Notice tone="destructive">{error}</Notice> : null}
          {status === 'confirming' && signature ? (
            <Txt muted style={[type.small, { color: c.muted }]}>
              Sent. Waiting for it to land…
            </Txt>
          ) : null}
        </Plaque>
      )}
    </Page>
  )
}
