import { address, getAddressEncoder, getProgramDerivedAddress } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { Hermes } from './api'
import { DECIMALS, MINTS, type DepositToken } from './routes'
import { rpc } from './solana'

// Every route Hermes lists, refreshed every minute like the website
export function useRoutes() {
  return useQuery({ queryKey: ['routes'], queryFn: Hermes.routes, refetchInterval: 60_000, staleTime: 30_000 })
}

// What the admin has switched on for everyone: deposits paused, maintenance, a banner
export function useStatus() {
  return useQuery({ queryKey: ['status'], queryFn: Hermes.status, refetchInterval: 60_000, staleTime: 30_000 })
}

// USDC and USDT against $1, from CoinGecko through Hermes
export function useStable() {
  return useQuery({ queryKey: ['stable'], queryFn: Hermes.stable, refetchInterval: 60_000, staleTime: 30_000 })
}

export function usePeg() {
  return useQuery({ queryKey: ['peg'], queryFn: Hermes.pegList, refetchInterval: 60_000, staleTime: 30_000 })
}

const TOKEN_PROGRAM = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
const ATA_PROGRAM = address('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')

// The wallet's own token account for a mint, where wallets keep USDC
async function tokenAccount(owner: string, mint: string) {
  const encode = getAddressEncoder().encode
  const [account] = await getProgramDerivedAddress({
    programAddress: ATA_PROGRAM,
    seeds: [encode(address(owner)), encode(TOKEN_PROGRAM), encode(address(mint))],
  })
  return account
}

// The wallet's SOL and USDC, read straight from the chain on the phone. USDC is read from the wallet's own token
// account: the public RPC refuses a search of every account a wallet owns ("indexed requests").
export async function readBalance(owner: string, token: DepositToken): Promise<number> {
  if (token === 'SOL') {
    const { value } = await rpc.getBalance(address(owner), { commitment: 'confirmed' }).send()
    return Number(value) / 10 ** DECIMALS.SOL
  }
  const account = await tokenAccount(owner, MINTS[token])
  const { value } = await rpc.getAccountInfo(account, { encoding: 'jsonParsed', commitment: 'confirmed' }).send()
  // No account yet means none of the token
  if (!value) return 0
  const data = value.data as { parsed?: { info?: { tokenAmount?: { uiAmountString?: string } } } }
  return Number(data.parsed?.info?.tokenAmount?.uiAmountString ?? 0)
}

export function useBalance(owner: string | undefined, token: DepositToken) {
  return useQuery({
    queryKey: ['balance', owner, token],
    queryFn: () => readBalance(owner!, token),
    enabled: Boolean(owner),
    refetchInterval: 30_000,
  })
}
