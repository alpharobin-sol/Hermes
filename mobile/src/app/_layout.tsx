import '../global.css'
import '@/features/hermes/alerts' // defines the background peg check before anything else runs

import { useFonts } from 'expo-font'
import * as Notifications from 'expo-notifications'
import { router, Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'
import { Platform } from 'react-native'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { colors, fontFiles, fonts } from '@/features/hermes/theme'

void SplashScreen.preventAutoHideAsync()

export default function Layout() {
  const [loaded, error] = useFonts(fontFiles)

  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync()
  }, [loaded, error])

  // A tapped peg alert opens that token, whether it started the app or found it open
  useEffect(() => {
    if (Platform.OS === 'web') return
    const open = (response: Notifications.NotificationResponse | null) => {
      const id = response?.notification.request.content.data?.id
      if (typeof id === 'string' && id) router.push({ pathname: '/peg/[id]', params: { id } })
    }
    void Notifications.getLastNotificationResponseAsync().then(open)
    const subscription = Notifications.addNotificationResponseReceivedListener(open)
    return () => subscription.remove()
  }, [])

  if (!loaded && !error) return null

  return (
    <AppProviders>
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.background },
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerTintColor: colors.foreground,
          headerTitleStyle: { fontFamily: fonts.semibold, color: colors.foreground },
          animation: 'fade',
          animationDuration: 200,
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="peg/[id]" options={{ title: '', headerBackTitle: 'Peg watch' }} />
        <Stack.Screen name="exit/[id]" options={{ title: 'Exit to SOL', presentation: 'modal' }} />
      </Stack>
    </AppProviders>
  )
}
