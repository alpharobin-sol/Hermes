import { address } from '@solana/kit'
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

// The wallet's SOL and USDC, read straight from the chain on the phone
export async function readBalance(owner: string, token: DepositToken): Promise<number> {
  if (token === 'SOL') {
    const { value } = await rpc.getBalance(address(owner), { commitment: 'confirmed' }).send()
    return Number(value) / 10 ** DECIMALS.SOL
  }
  const { value } = await rpc
    .getTokenAccountsByOwner(
      address(owner),
      { mint: address(MINTS[token]) },
      { encoding: 'jsonParsed', commitment: 'confirmed' },
    )
    .send()
  let total = 0
  for (const account of value) {
    const data = account.account.data as { parsed?: { info?: { tokenAmount?: { uiAmountString?: string } } } }
    total += Number(data.parsed?.info?.tokenAmount?.uiAmountString ?? 0)
  }
  return total
}

export function useBalance(owner: string | undefined, token: DepositToken) {
  return useQuery({
    queryKey: ['balance', owner, token],
    queryFn: () => readBalance(owner!, token),
    enabled: Boolean(owner),
    refetchInterval: 30_000,
  })
}
