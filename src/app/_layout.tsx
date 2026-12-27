import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native'
import { SplashScreen, Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useLayoutEffect } from 'react'
import { Appearance, Platform } from 'react-native'
import { ArticleZoomProvider } from '../components/ArticleDetailLink'
import { VocabularySheetProvider } from '../components/ArticleVocabularyDialog'
import { stackBackButton } from '../components/BackButton'
import { settingsBackground } from '../components/SettingsForm'
import { isOfflineReadingSupported, openReadingStore } from '../learning/store'
import { AppLocaleProvider, useI18n } from '../lib/i18n'
import { appearancePalette, preloadReadingSerifFonts, ReadingPreferencesProvider, useReadingPreferences } from '../lib/reading-preferences'
import { PaletteProvider, SessionProvider, useSystemPalette } from '../lib/state'
import { NativeGlassProvider } from '../lib/useNativeGlass'

export const unstable_settings = { initialRouteName: '(tabs)' }

const hasNativeContentBackswipe = Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26

void SplashScreen.preventAutoHideAsync().catch(() => {})

export default function Root() {
  useEffect(() => {
    if (isOfflineReadingSupported) void openReadingStore().catch(() => {})
  }, [])
  return <AppLocaleProvider><ReadingPreferencesProvider><AppNavigation /></ReadingPreferencesProvider></AppLocaleProvider>
}

function AppNavigation() {
  const { ready, locale, t } = useI18n()
  const { ready: readingReady, preferences: { appearance, fontStyle } } = useReadingPreferences()
  const p = appearancePalette(appearance, useSystemPalette())
  // Articles may ask for the serif even when the reader has no explicit choice, so warm it unless
  // they have settled on a sans face. The app stays usable while registration runs in the background.
  const warmSerif = fontStyle !== 'sans' && fontStyle !== 'sans-light'
  useEffect(() => {
    if (readingReady && warmSerif) void preloadReadingSerifFonts()
  }, [readingReady, warmSerif])
  useLayoutEffect(() => {
    if (readingReady && Platform.OS !== 'web') {
      Appearance.setColorScheme(appearance === 'dark' ? 'dark' : appearance === 'system' ? 'unspecified' : 'light')
    }
  }, [appearance, readingReady])
  useEffect(() => {
    if (ready && readingReady) SplashScreen.hide()
  }, [ready, readingReady])
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.lang = locale
  }, [locale])
  if (!ready || !readingReady) return null
  const theme = p.dark ? DarkTheme : DefaultTheme
  const settingsSurface = { backgroundColor: settingsBackground(p) }
  const settingsHeader = { backgroundColor: p.background }
  const settingsChrome = {
    headerStyle: settingsHeader,
    contentStyle: settingsSurface,
    ...(Platform.OS === 'ios' && { headerLeft: undefined, headerLeftBackgroundVisible: true, headerBackButtonDisplayMode: 'minimal' as const }),
  }
  return <PaletteProvider palette={p}><ThemeProvider value={{ ...theme, colors: {
    ...theme.colors, background: p.background, card: p.background,
    text: p.foreground, border: p.border, primary: p.green, notification: p.danger,
  } }}>
    <SessionProvider><NativeGlassProvider><ArticleZoomProvider><VocabularySheetProvider>
      <StatusBar style={p.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{
        headerShadowVisible: false,
        headerBackTitle: t('返回', 'Back'),
        headerLeft: stackBackButton,
        headerLeftBackgroundVisible: false,
        headerTintColor: p.foreground,
        headerStyle: { backgroundColor: p.background },
        contentStyle: { backgroundColor: p.background },
      }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="my" options={{ headerShown: false, fullScreenGestureEnabled: false }} />
        <Stack.Screen name="post/[id]" options={({ route }) => ({
          headerShown: false,
          fullScreenGestureEnabled: hasNativeContentBackswipe,
          ...(route.params && 'articleFade' in route.params && route.params.articleFade === '1' && {
            animation: 'fade',
            animationDuration: 120,
            animationTypeForReplace: 'push',
          }),
        })} />
        <Stack.Screen name="word-lookup" options={{
          headerShown: false,
          presentation: Platform.OS === 'web' ? 'modal' : 'formSheet',
          sheetAllowedDetents: [0.5, 0.9],
          sheetInitialDetentIndex: 0,
          sheetGrabberVisible: true,
          contentStyle: { backgroundColor: Platform.OS === 'ios' ? 'transparent' : p.background },
        }} />
        <Stack.Screen name="reader-appearance" options={{
          headerShown: false,
          presentation: Platform.OS === 'web' ? 'modal' : 'formSheet',
          sheetAllowedDetents: [0.53, 0.88],
          sheetGrabberVisible: true,
          contentStyle: { backgroundColor: Platform.OS === 'ios' ? 'transparent' : p.background },
        }} />
        <Stack.Screen name="user/[id]" options={{ headerShown: false, fullScreenGestureEnabled: false }} />
        <Stack.Screen name="subscription/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="record" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ ...settingsChrome, title: t('设置', 'Settings') }} />
        <Stack.Screen name="font-size-setting" options={{ ...settingsChrome, title: t('阅读外观与排版', 'Reading & Appearance') }} />
      </Stack>
    </VocabularySheetProvider></ArticleZoomProvider></NativeGlassProvider></SessionProvider>
  </ThemeProvider></PaletteProvider>
}
