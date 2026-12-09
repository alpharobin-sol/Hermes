import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AppIdentity } from '@wallet-ui/react-native-kit'
import { MobileWalletProvider } from '@wallet-ui/react-native-kit'
import { StatusBar } from 'expo-status-bar'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { cluster } from '@/features/hermes/solana'
import { colors } from '@/features/hermes/theme'

// What the wallet shows when it asks you to connect or sign: the name, the site, and its icon (relative to the site)
const identity: AppIdentity = { name: 'Hermes Peg Watch', uri: 'https://www.hermesagg.xyz', icon: 'brand/icon-192.png' }
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <MobileWalletProvider cluster={cluster} identity={identity}>
            <View style={{ flex: 1, backgroundColor: colors.background }}>
              {children}
              <StatusBar style="light" />
            </View>
          </MobileWalletProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
