import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AppIdentity } from '@wallet-ui/react-native-kit'
import { MobileWalletProvider } from '@wallet-ui/react-native-kit'
import type { ReactNode } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { cluster } from '@/features/hermes/solana'
import { ThemeProvider } from '@/features/hermes/theme'
import { restoreQueryCache } from './query-cache'

// What the wallet shows when it asks you to connect or sign: the name, the site, and its icon (relative to the site)
const identity: AppIdentity = { name: 'Hermes', uri: 'https://www.hermesagg.xyz', icon: 'brand/icon-192.png' }
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })
restoreQueryCache(queryClient)

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <MobileWalletProvider cluster={cluster} identity={identity}>
              {children}
            </MobileWalletProvider>
          </QueryClientProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
