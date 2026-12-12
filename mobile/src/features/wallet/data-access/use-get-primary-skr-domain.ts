import { getPrimarySkrDomain } from '@solana-mobile/skr-domain'
import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { mainnetRpc } from '@/features/wallet/data-access/mainnet-rpc'

// The wallet's .skr name, read on chain; nothing until a wallet connects
export function useGetPrimarySkrDomain(address: Address | undefined) {
  return useQuery({
    queryFn: () => getPrimarySkrDomain(mainnetRpc, address!),
    queryKey: ['get-primary-skr-domain', address],
    enabled: Boolean(address),
    // Primary names rarely change; don't hit the public mainnet RPC on every mount.
    staleTime: 60 * 60 * 1000,
  })
}
