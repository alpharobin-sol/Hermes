import { useQuery } from '@tanstack/react-query'

import { get, type Route } from './api'

// What a deposit keeps back in SOL for the connected wallet, route by route (GET /api/deposit/hold-backs/:address, as
// the website reads it): no rent for accounts the wallet already holds. Read again when the wallet's SOL changes, after
// a deposit or a withdrawal. Until it loads, or when Hermes can't say, each route's first-deposit figure holds, the larger
// one, so nothing is allowed that the API would refuse. The address goes to Hermes for this read only and isn't stored.
export interface HoldBack {
  total: number
  parts: { key: string; label: string; sol: number; note?: string | null }[]
}

export function useHoldBacks(address: string | undefined, solBalance: number | undefined) {
  return useQuery({
    queryKey: ['hold-backs', address, solBalance],
    queryFn: () =>
      get<Record<string, HoldBack>>(`/api/deposit/hold-backs/${encodeURIComponent(address!)}`, (json) =>
        json?.data && typeof json.data === 'object' ? json.data : {},
      ),
    enabled: Boolean(address),
    staleTime: 15_000,
    retry: false,
  })
}

// The routes with the wallet's own hold-back in place of the first-deposit one, which a split still counts per part
export function withHoldBacks(routes: Route[], holdBacks: Record<string, HoldBack> | undefined): Route[] {
  if (!holdBacks) return routes
  return routes.map((route) =>
    holdBacks[route.id]
      ? { ...route, solReserveFirst: route.solReserveFirst ?? route.solReserve, solReserve: holdBacks[route.id].total }
      : route,
  )
}
