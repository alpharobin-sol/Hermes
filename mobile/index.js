// index.js
import './polyfill'
import 'expo-router/entry'
import { Platform } from 'react-native'
import { registerWidgetTaskHandler } from 'react-native-android-widget'

import { widgetTaskHandler } from './src/features/hermes/widget'

// The home screen widget draws from a headless task Android starts, with or without the app open
if (Platform.OS === 'android') registerWidgetTaskHandler(widgetTaskHandler)
