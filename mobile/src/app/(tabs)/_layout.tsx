import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { fonts, useTheme } from '@/features/hermes/theme'

type Glyph = keyof typeof Ionicons.glyphMap

// Three places: Home (the routes and the deposit), Portfolio, Settings. The current one in the text colour with its
// icon filled; the others in sand, outlined.
export default function TabsLayout() {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: c.background },
        tabBarActiveTintColor: c.foreground,
        tabBarInactiveTintColor: c.muted,
        tabBarHideOnKeyboard: true,
        tabBarAllowFontScaling: false,
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 14 },
        tabBarStyle: {
          backgroundColor: c.card,
          borderTopWidth: 0,
          height: 64 + insets.bottom,
          paddingTop: 4,
          paddingBottom: 6 + insets.bottom,
          elevation: 0,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Home', tabBarIcon: (p) => <TabIcon {...p} on="home" off="home-outline" /> }}
      />
      <Tabs.Screen
        name="portfolio"
        options={{ title: 'Portfolio', tabBarIcon: (p) => <TabIcon {...p} on="layers" off="layers-outline" /> }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: 'Settings', tabBarIcon: (p) => <TabIcon {...p} on="settings" off="settings-outline" /> }}
      />
    </Tabs>
  )
}

function TabIcon({ color, focused, on, off }: { color: unknown; focused: boolean; on: Glyph; off: Glyph }) {
  return <Ionicons color={color as string} name={focused ? on : off} size={22} />
}
