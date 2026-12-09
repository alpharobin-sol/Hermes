import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { colors, fonts } from '@/features/hermes/theme'

export default function TabsLayout() {
  // Each tab is 5 + 28 (icon) + 14 (label) + 5 = 52 tall, above the gesture bar
  const insets = useSafeAreaInsets()
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarActiveTintColor: colors.foreground,
        tabBarInactiveTintColor: colors.muted,
        tabBarHideOnKeyboard: true,
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 14 },
        tabBarStyle: {
          backgroundColor: colors.plate,
          borderTopWidth: 0,
          height: 62 + insets.bottom,
          paddingTop: 5,
          paddingBottom: 5 + insets.bottom,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Peg watch',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'pulse' : 'pulse-outline'} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="positions"
        options={{
          title: 'Your tokens',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'layers' : 'layers-outline'} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="wallet"
        options={{
          title: 'Wallet',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'wallet' : 'wallet-outline'} size={size} />
          ),
        }}
      />
    </Tabs>
  )
}
