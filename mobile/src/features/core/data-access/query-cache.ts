import type { QueryClient } from '@tanstack/react-query'
import { createMMKV } from 'react-native-mmkv'

// The app kept nothing between opens, so every launch waited on the network before showing a single rate (owner's
// report, 1 Jan 2027: "slow to load even on Wifi"). The last answers to Hermes's public reads are kept on the phone and
// shown at once, with the time they were read, while the app asks for fresh ones. Only public data: every route and
// its rate, the admin's status line and the stablecoin prices. Nothing about the wallet is kept.
const KEPT = ['routes', 'status', 'stable', 'peg'] as const
const MAX_AGE_MS = 24 * 60 * 60 * 1000

const storage = createMMKV({ id: 'hermes-query-cache' })

interface Saved {
  data: unknown
  updatedAt: number
}

export function restoreQueryCache(client: QueryClient) {
  for (const key of KEPT) {
    try {
      const raw = storage.getString(key)
      if (!raw) continue
      const saved = JSON.parse(raw) as Saved
      if (Date.now() - saved.updatedAt > MAX_AGE_MS) continue
      // Kept as read, with its time: the query counts it stale and reads again at once
      client.setQueryData([key], saved.data, { updatedAt: saved.updatedAt })
    } catch {
      storage.remove(key)
    }
  }

  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return
    const key = event.query.queryKey
    if (key.length !== 1 || !KEPT.includes(key[0] as (typeof KEPT)[number])) return
    try {
      storage.set(
        key[0] as string,
        JSON.stringify({ data: event.query.state.data, updatedAt: event.query.state.dataUpdatedAt }),
      )
    } catch {
      // A full or broken store only means the next open waits on the network, as before
    }
  })
}
