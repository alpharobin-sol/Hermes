import '../global.css'
import '@/features/hermes/alerts' // defines the background route check before anything else runs

import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useFonts } from 'expo-font'
import * as Notifications from 'expo-notifications'
import { router, Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'
import { Platform, View } from 'react-native'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { useWalletAnalytics } from '@/features/hermes/analytics'
import { fontFiles, motion, useTheme } from '@/features/hermes/theme'

void SplashScreen.preventAutoHideAsync()

export default function Layout() {
  const [loaded, error] = useFonts(fontFiles)

  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync()
  }, [loaded, error])

  // A tapped alert opens its route on Home, in detail, whether it started the app or found it open
  useEffect(() => {
    if (Platform.OS === 'web') return
    const open = (response: Notifications.NotificationResponse | null) => {
      const id = response?.notification.request.content.data?.id
      if (typeof id === 'string' && id) router.navigate({ pathname: '/', params: { route: id } })
    }
    void Notifications.getLastNotificationResponseAsync().then(open)
    const subscription = Notifications.addNotificationResponseReceivedListener(open)
    return () => subscription.remove()
  }, [])

  if (!loaded && !error) return null

  return (
    <AppProviders>
      <Themed />
    </AppProviders>
  )
}

// The pages, on the theme's ground, with the status bar's icons set to read on it
function Themed() {
  const { c, name } = useTheme()
  // In-app events (features/hermes/analytics.ts) carry the connected wallet, and count its connections
  const { account } = useMobileWallet()
  useWalletAnalytics(account?.address ?? null)
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.background)
  }, [c.background])
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: c.background },
          animation: 'fade',
          animationDuration: motion.fade,
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="deposit/[id]"
          options={{ animation: 'slide_from_bottom', animationDuration: motion.travel }}
        />
        <Stack.Screen
          name="withdraw/[id]"
          options={{ animation: 'slide_from_bottom', animationDuration: motion.travel }}
        />
        <Stack.Screen name="split" options={{ animation: 'slide_from_bottom', animationDuration: motion.travel }} />
        <Stack.Screen name="pay/[id]" options={{ animation: 'slide_from_bottom', animationDuration: motion.travel }} />
        <Stack.Screen name="move/[id]" options={{ animation: 'slide_from_bottom', animationDuration: motion.travel }} />
        <Stack.Screen name="gift/[id]" options={{ animation: 'slide_from_bottom', animationDuration: motion.travel }} />
        <Stack.Screen name="receive" options={{ animation: 'slide_from_bottom', animationDuration: motion.travel }} />
        <Stack.Screen name="claim" options={{ animation: 'slide_from_bottom', animationDuration: motion.travel }} />
      </Stack>
      <StatusBar style={name === 'night' ? 'light' : 'dark'} />
    </View>
  )
}
