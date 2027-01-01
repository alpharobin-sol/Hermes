import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import { useRef, useState } from 'react'
import { Linking, View } from 'react-native'

import { Hermes, HERMES_SITE } from '@/features/hermes/api'
import {
  ClaimError,
  claimErrorText,
  Claims,
  readLocked,
  secretFromText,
  sendFromLink,
  walletFromSecret,
  type LinkContents,
  type LinkWallet,
  type LockedLink,
} from '@/features/hermes/claim-links'
import { TextField } from '@/features/hermes/claim-ui'
import { shortAddress } from '@/features/hermes/format'
import { afterTransaction, exact } from '@/features/hermes/positions'
import { SolscanLink } from '@/features/hermes/sign'
import { decodeTransaction, errorText, isDeclined } from '@/features/hermes/solana'
import { type, useTheme } from '@/features/hermes/theme'
import { Button, LabelCaps, LinkRow, Loading, Logo, Notice, Page, Plaque, Serif, Txt } from '@/features/hermes/ui'
import { useHermesConnect } from '@/features/hermes/history-pass'

// Claims a gift someone sent through a claim link, as the website's claim page does (frontend/components/app/
// claim-page.tsx). Paste the link: the key after the # stays on this phone, Hermes reads what the link holds by its
// public address, and nothing is claimed until you tap Claim. Your wallet approves the claim and pays its network fee;
// the link's one-time wallet signs for its tokens. A link with a question opens only with the right answer.

type Step =
  | { kind: 'paste' }
  | { kind: 'reading' }
  | { kind: 'question'; locked: LockedLink }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; contents: LinkContents }
  | { kind: 'empty' }
  | { kind: 'done'; signature: string; symbol: string; amount: string }

const usdText = (usd: number | null) =>
  usd === null ? null : usd.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

export default function ClaimScreen() {
  const { c } = useTheme()
  const { account, signTransaction } = useMobileWallet()
  const connect = useHermesConnect()
  const queryClient = useQueryClient()
  const wallet = useRef<LinkWallet | null>(null)
  const [view, setView] = useState<Step>({ kind: 'paste' })
  const [pasted, setPasted] = useState('')
  const [pasteWrong, setPasteWrong] = useState(false)
  const [answer, setAnswer] = useState('')
  const [checking, setChecking] = useState(false)
  const [wrong, setWrong] = useState(false)
  const [claiming, setClaiming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Opens the link wallet, reads what it holds and shows it
  async function openSecret(secret: string) {
    setView({ kind: 'reading' })
    const opened = await walletFromSecret(secret)
    if (!opened) {
      setView({ kind: 'paste' })
      setPasteWrong(true)
      return
    }
    wallet.current = opened
    try {
      const contents = await Claims.contents(opened.address)
      setView(contents.status === 'ready' ? { kind: 'ready', contents } : { kind: 'empty' })
    } catch (err) {
      setView({ kind: 'error', message: claimErrorText(err, 'Nothing has moved.') })
    }
  }

  function openText(text: string) {
    const secret = secretFromText(text)
    if (!secret) {
      setPasteWrong(true)
      return
    }
    setPasteWrong(false)
    const locked = readLocked(secret)
    if (locked) {
      setAnswer('')
      setWrong(false)
      setView({ kind: 'question', locked })
      return
    }
    void openSecret(secret)
  }

  async function tryAnswer() {
    if (view.kind !== 'question' || !answer.trim() || checking) return
    setChecking(true)
    setWrong(false)
    const secret = await view.locked.unlock(answer)
    setChecking(false)
    if (!secret) {
      setWrong(true)
      return
    }
    void openSecret(secret)
  }

  async function onConnect() {
    setError(null)
    try {
      await connect()
    } catch (err) {
      setError(isDeclined(err) ? 'You closed the wallet before connecting.' : errorText(err))
    }
  }

  async function claim() {
    if (!wallet.current || !account || view.kind !== 'ready' || claiming) return
    setClaiming(true)
    setError(null)
    try {
      const built = await Claims.build({ link: wallet.current.address, recipient: account.address })
      const sent = await sendFromLink(decodeTransaction(built.transaction), wallet.current, signTransaction, built)
      Hermes.reportUsage(built.usageId, sent.signature)
      if (sent.failed)
        throw new ClaimError('The claim failed on chain. Nothing moved, and the gift is still in the link. Try again.')
      setView({ kind: 'done', signature: sent.signature, symbol: built.symbol, amount: built.amount })
      afterTransaction(queryClient)
    } catch (err) {
      setError(claimErrorText(err, 'Nothing moved, and the gift is still in the link.'))
    } finally {
      setClaiming(false)
    }
  }

  const holding = view.kind === 'ready' ? view.contents.holdings[0] : null

  const footer =
    view.kind === 'paste' ? (
      <Button size={52} icon="gift-outline" disabled={!pasted.trim()} onPress={() => openText(pasted)}>
        Open the link
      </Button>
    ) : view.kind === 'question' ? (
      <Button
        size={52}
        icon="gift-outline"
        busy={checking}
        disabled={!answer.trim() || checking}
        onPress={() => void tryAnswer()}
      >
        {checking ? 'Checking…' : 'Open my gift'}
      </Button>
    ) : holding ? (
      account ? (
        <Button size={52} icon="gift-outline" busy={claiming} disabled={claiming} onPress={() => void claim()}>
          {claiming ? 'Claiming…' : `Claim to ${shortAddress(account.address)}`}
        </Button>
      ) : (
        <Button size={52} icon="wallet-outline" onPress={() => void onConnect()}>
          Connect wallet to claim
        </Button>
      )
    ) : view.kind === 'done' ? (
      <Button size={52} onPress={() => router.replace('/portfolio')}>
        Open Portfolio
      </Button>
    ) : view.kind === 'empty' || view.kind === 'error' ? (
      <Button kind="soft" size={52} onPress={() => setView({ kind: 'paste' })}>
        Open another link
      </Button>
    ) : null

  return (
    <Page title="Claim a gift" close footer={footer}>
      {view.kind === 'paste' ? (
        <Plaque innerStyle={{ gap: 16 }}>
          <GiftMark />
          <Serif size="title" style={{ textAlign: 'center' }}>
            Paste your claim link
          </Serif>
          <Txt muted style={{ ...type.small, textAlign: 'center' }}>
            The link someone sent you, starting hermesagg.xyz/c#. It stays on this phone: Hermes never sees its key.
          </Txt>
          <TextField
            label="Claim link"
            value={pasted}
            onChange={(value) => {
              setPasted(value)
              setPasteWrong(false)
            }}
            placeholder="hermesagg.xyz/c#…"
            returnKeyType="go"
            onSubmitEditing={() => openText(pasted)}
          />
          <Button
            kind="soft"
            size={36}
            icon="clipboard-outline"
            style={{ alignSelf: 'flex-start' }}
            onPress={() =>
              void Clipboard.getStringAsync().then((text) => {
                setPasted(text)
                if (text.trim()) openText(text)
              })
            }
          >
            Paste
          </Button>
          {pasteWrong ? (
            <Notice>
              That isn’t a whole claim link. Copy it again with everything after the #, or ask the sender for it.
            </Notice>
          ) : null}
        </Plaque>
      ) : null}

      {view.kind === 'reading' ? <Loading label="Opening your gift" /> : null}

      {view.kind === 'question' ? (
        <Plaque innerStyle={{ gap: 16 }}>
          <GiftMark />
          <LabelCaps style={{ textAlign: 'center' }}>Answer to open your gift</LabelCaps>
          <Serif size="title" style={{ textAlign: 'center' }}>
            {view.locked.question}
          </Serif>
          <TextField
            label="Your answer"
            value={answer}
            onChange={(value) => {
              setAnswer(value)
              setWrong(false)
            }}
            placeholder="Your answer"
            autoFocus
            returnKeyType="go"
            onSubmitEditing={() => void tryAnswer()}
          />
          {wrong ? <Notice>Not quite. Try again.</Notice> : null}
          <Txt muted style={{ ...type.micro, textAlign: 'center' }}>
            Case and spaces don’t count. A number counts to two figures, so 1.5k and 1,500 match.
          </Txt>
        </Plaque>
      ) : null}

      {view.kind === 'error' ? (
        <Plaque innerStyle={{ gap: 12 }}>
          <Serif size="title">Hermes couldn’t read this link</Serif>
          <Txt muted style={type.small}>
            {view.message}
          </Txt>
        </Plaque>
      ) : null}

      {view.kind === 'empty' ? (
        <Plaque innerStyle={{ gap: 12 }}>
          <GiftMark />
          <Serif size="title" style={{ textAlign: 'center' }}>
            Nothing left to claim
          </Serif>
          <Txt muted style={{ ...type.small, textAlign: 'center' }}>
            This link has already been claimed, or the sender took it back. A link can be claimed once.
          </Txt>
        </Plaque>
      ) : null}

      {holding ? (
        <Plaque innerStyle={{ gap: 16, alignItems: 'center' }}>
          <Logo routeId={holding.routeId} size={56} />
          <View style={{ gap: 4, alignItems: 'center' }}>
            <LabelCaps>Someone sent you</LabelCaps>
            <Serif size="displaySm" style={{ textAlign: 'center' }}>
              {`${exact(holding.amount)} ${holding.symbol}`}
            </Serif>
            <Txt muted style={{ ...type.small, textAlign: 'center' }}>
              {holding.routeId.startsWith('token-')
                ? usdText(holding.usd)
                  ? `About ${usdText(holding.usd)}.`
                  : holding.routeName
                : `${usdText(holding.usd) ? `About ${usdText(holding.usd)}, ` : ''}earning in ${holding.routeName}${
                    holding.apy !== null ? ` at ${(holding.apy * 100).toFixed(2)}% APY today` : ''
                  }.`}
            </Txt>
          </View>
          <Txt muted style={{ ...type.small, textAlign: 'center' }}>
            {`${view.kind === 'ready' && view.contents.sponsored ? 'Claim it into your own wallet. The sender covered the network fee, so you need no SOL.' : 'Claim it into your own wallet: your wallet approves it and pays the network fee, a tiny amount of SOL.'} It lands as ${holding.symbol}${holding.routeId.startsWith('token-') ? ', yours to keep, spend or put to work.' : ', which keeps earning, and you can withdraw it from Portfolio any time.'}`}
          </Txt>
          {error ? <Notice tone="destructive">{error}</Notice> : null}
          <Txt muted style={{ ...type.micro, textAlign: 'center' }}>
            The claim is one transaction on Solana, built by Hermes. Hermes charges no fee and never holds the gift.
          </Txt>
          <LinkRow
            label="How claim links work"
            external
            onPress={() => void Linking.openURL(`${HERMES_SITE}/docs/claim-links`)}
          />
        </Plaque>
      ) : null}

      {view.kind === 'done' ? (
        <Plaque innerStyle={{ gap: 12, alignItems: 'center' }}>
          <Ionicons name="checkmark-circle" size={40} color={c.ink} />
          <Serif size="title">It’s yours</Serif>
          <Txt muted style={{ ...type.small, textAlign: 'center' }}>
            {`${exact(view.amount)} ${view.symbol} is in your wallet${['SOL', 'USDC', 'JupUSD'].includes(view.symbol) ? '.' : ' and keeps earning.'}`}
          </Txt>
          <SolscanLink signature={view.signature} />
        </Plaque>
      ) : null}
    </Page>
  )
}

function GiftMark() {
  const { c } = useTheme()
  return (
    <View
      style={{
        alignSelf: 'center',
        width: 56,
        height: 56,
        borderRadius: 28,
        backgroundColor: c.secondary,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Ionicons name="gift-outline" size={24} color={c.muted} />
    </View>
  )
}
