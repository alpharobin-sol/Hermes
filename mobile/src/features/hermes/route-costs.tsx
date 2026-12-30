import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useState } from 'react'
import { View } from 'react-native'

import type { Route } from './api'
import { FactTiles, type MarketFact } from './route-facts'
import { full, useHoldBacks, type SolReservePart } from './route-data'
import { type } from './theme'
import { Button, Plaque, SectionHead, Txt } from './ui'
import { useHermesConnect } from './history-pass'

// What a deposit into the route costs and keeps back, part by part, as in the website's route details
// (frontend/components/app/hold-back.tsx). Counted for the connected wallet when it is known (an account it already
// holds costs nothing, read through GET /api/deposit/hold-backs), else for a first deposit.

// Two significant figures, so 0.000754 reads 0.00075 and 0.000305 reads 0.0003
const formatPart = (sol: number) => String(Number(sol.toPrecision(2)))

function describe(part: SolReservePart, route: Route): MarketFact {
  const sol = `${formatPart(part.sol)} SOL`
  switch (part.kind) {
    case 'token-account':
      return part.opened
        ? {
            label: `Your ${route.receipt ?? route.token} account`,
            value: 'Already open',
            note: 'Your wallet holds it, so nothing to pay.',
          }
        : {
            label: `Your ${route.receipt ?? route.token} account`,
            value: sol,
            note: 'Once, on a first deposit. Comes back when you withdraw everything.',
          }
    case 'protocol-accounts':
      return part.opened
        ? {
            label: `Your ${route.name} account`,
            value: 'Already open',
            note: 'Your wallet has one, so nothing to pay.',
          }
        : {
            label: `Your ${route.name} account`,
            value: sol,
            note: 'Once, on a first deposit. Comes back when you withdraw everything.',
          }
    case 'swap-account':
      return {
        label: 'Wrapped SOL account',
        value: sol,
        note: 'Opened and closed in the same transaction, so it comes straight back.',
      }
    case 'wallet-minimum':
      return {
        label: 'Your wallet’s minimum',
        value: sol,
        note: 'The least SOL the network lets a wallet hold. It stays yours.',
      }
    case 'fees':
      return {
        label: 'Network fee',
        value: `Up to ${sol}`,
        note: 'The most one transaction pays. It usually pays a small share of it.',
      }
  }
}

export function DepositCosts({ route }: { route: Route }) {
  const { account } = useMobileWallet()
  const connect = useHermesConnect()
  const [connecting, setConnecting] = useState(false)
  const address = account?.address ? String(account.address) : undefined
  const mine = useHoldBacks(address)
  const first = full(route)
  const own = address ? mine.data?.[route.id] : undefined
  const parts = own?.parts ?? first.solReserveParts ?? []
  const total = own?.total ?? first.solReserve
  if (!route.deposit || parts.length === 0 || total == null) return null
  const isSol = route.token === 'SOL'
  const tiles: MarketFact[] = [
    { label: 'Hermes fee', value: '0%', note: 'Hermes charges nothing today.' },
    ...parts.map((part) => describe(part, route)),
  ]

  return (
    <View style={{ gap: 16 }}>
      <SectionHead eyebrow="Costs" title="What a deposit costs" />
      <Plaque>
        <FactTiles facts={tiles} />
        <Txt muted style={type.small}>
          {isSol
            ? `Max keeps ${total} SOL back for these. What isn’t spent stays in your wallet.`
            : `A deposit needs ${total} SOL in your wallet beside the ${route.token}. What isn’t spent stays in it.`}
          {own
            ? ''
            : address
              ? ' Counted for a first deposit.'
              : ' Counted for a first deposit: connect a wallet to see yours.'}
        </Txt>
        {!address ? (
          <Button
            kind="frame"
            size={40}
            icon="wallet-outline"
            busy={connecting}
            style={{ alignSelf: 'flex-start' }}
            onPress={() => {
              setConnecting(true)
              connect()
                .catch(() => {})
                .finally(() => setConnecting(false))
            }}
          >
            Connect wallet
          </Button>
        ) : null}
      </Plaque>
    </View>
  )
}
