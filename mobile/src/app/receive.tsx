import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import QRCode from 'qrcode'

import { useBalance } from '@/features/hermes/data'
import { MINTS, TOKENS, type DepositToken } from '@/features/hermes/routes'
import { fonts, type, useTheme } from '@/features/hermes/theme'
import { Button, Field, LabelCaps, Notice, Page, Plaque, Segmented, Txt } from '@/features/hermes/ui'

// Fund the wallet from an exchange or another wallet, as Portfolio's Deposit does on the website
// (frontend/components/app/receive-dialog.tsx). The QR is a Solana Pay link to this wallet, with the token's mint for
// USDC and JupUSD, so a wallet app that scans it fills in the address and the token. Nothing passes through Hermes.
function payLink(address: string, token: DepositToken): string {
  return token === 'SOL' ? `solana:${address}` : `solana:${address}?spl-token=${MINTS[token]}`
}

// The QR's dark modules as one SVG path, drawn by react-native-svg (no native module, so it ships over the air)
function qrPath(text: string): { size: number; d: string } {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const size = qr.modules.size
  let d = ''
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) if (qr.modules.get(x, y)) d += `M${x} ${y}h1v1h-1z`
  }
  return { size, d }
}

const INK = '#160B08'
const PAPER = '#FCF5E6'

export default function ReceiveScreen() {
  const { c } = useTheme()
  const { account } = useMobileWallet()
  const owner = account?.address
  const [token, setToken] = useState<DepositToken>('SOL')
  const [copied, setCopied] = useState(false)
  const balance = useBalance(owner, token)
  const qr = useMemo(() => (owner ? qrPath(payLink(owner, token)) : null), [owner, token])

  // While open, read the balance every 5 seconds and say when something lands
  const start = useRef<{ token: DepositToken; amount: number } | null>(null)
  const [arrived, setArrived] = useState<number | null>(null)
  useEffect(() => {
    const timer = setInterval(() => void balance.refetch(), 5000)
    return () => clearInterval(timer)
  }, [balance])
  useEffect(() => {
    if (balance.data === undefined) return
    if (!start.current || start.current.token !== token) {
      start.current = { token, amount: balance.data }
      setArrived(null)
      return
    }
    if (balance.data - start.current.amount > 1e-9) {
      setArrived(balance.data - start.current.amount)
      start.current = { token, amount: balance.data }
    }
  }, [balance.data, token])

  return (
    <Page title="Deposit" close>
      {!owner ? (
        <Plaque>
          <Txt>Connect your wallet in Portfolio first.</Txt>
        </Plaque>
      ) : (
        <Plaque innerStyle={{ gap: 16 }}>
          <Txt muted style={type.small}>
            {`Scan or copy your address to send ${token} to this wallet from an exchange or another wallet.`}
          </Txt>
          <Segmented
            label="Token"
            options={TOKENS.map((t) => ({ value: t, label: t }))}
            value={token}
            onChange={setToken}
          />
          {qr ? (
            <View
              style={{ alignSelf: 'center', padding: 8, borderRadius: 16, backgroundColor: PAPER }}
              accessible
              accessibilityLabel={`QR code of this wallet's address for ${token}`}
            >
              <Svg width={216} height={216} viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`}>
                <Rect x={-2} y={-2} width={qr.size + 4} height={qr.size + 4} fill={PAPER} />
                <Path d={qr.d} fill={INK} />
              </Svg>
            </View>
          ) : null}
          <Field style={{ gap: 8 }}>
            <LabelCaps>{`Your ${token} address on Solana`}</LabelCaps>
            <Text
              selectable
              maxFontSizeMultiplier={1.2}
              style={[type.small, { fontFamily: fonts.medium, color: c.foreground }]}
            >
              {owner}
            </Text>
          </Field>
          <Button
            kind="teal"
            size={44}
            icon={copied ? 'checkmark' : 'copy-outline'}
            onPress={() => {
              void Clipboard.setStringAsync(owner)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            {copied ? 'Copied' : 'Copy address'}
          </Button>
          {arrived !== null ? (
            <Notice tone="ink">{`${arrived.toLocaleString(undefined, { maximumFractionDigits: token === 'SOL' ? 4 : 2 })} ${token} arrived. It shows in Portfolio.`}</Notice>
          ) : (
            <Txt muted style={[type.small, { textAlign: 'center' }]}>
              Send only on the Solana network. Funds sent on another network can be lost.
            </Txt>
          )}
        </Plaque>
      )}
    </Page>
  )
}
