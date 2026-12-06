import type { BottomTabBarProps } from '@react-navigation/bottom-tabs'
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { Platform, Pressable, StyleSheet, View, type ColorValue, type NativeSyntheticEvent, type ViewProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useI18n } from '../lib/i18n'
import { usePalette, useSession } from '../lib/state'
import { ReedGlyph, type ReedGlyphName } from './ReedGlyph'

const icons: Record<string, { idle: ReedGlyphName; active: ReedGlyphName; legacySymbol: string; inkHeight: number }> = {
  index: { idle: 'home', active: 'home-active', legacySymbol: 'house', inkHeight: 55 },
  'for-you': { idle: 'for-you', active: 'for-you-active', legacySymbol: 'safari', inkHeight: 60 },
  messages: { idle: 'notifications', active: 'notifications-active', legacySymbol: 'bell', inkHeight: 54 },
}

// Kubai uses a 72-pixel canvas for each icon, with different amounts of transparent padding.
const publishGlyphSize = 30
const publishGlyphInkHeight = 54
const barHeight = 44
const nativeBarHostHeight = 82
const materialModule = Platform.OS === 'ios'
  ? requireOptionalNativeModule<{
    supportsSwiftUITabs?: boolean
    supportsCompactSwiftUITabs?: boolean
    floatingTabBarHeight?: number
  }>('ReedProfileMaterial') : null
const floatingBarHeight = materialModule?.floatingTabBarHeight
const nativeBarClearance = materialModule?.supportsCompactSwiftUITabs ? 54 : 60
const SwiftUITabBar = materialModule?.supportsSwiftUITabs
  ? requireNativeViewManager<ViewProps & {
    items: { id: string; title: string; symbol: string }[]
    selectedRoute: string
    publishTitle: string
    dark: boolean
    ink: ColorValue
    onTabSelected: (event: NativeSyntheticEvent<{ route: string }>) => void
    onPublish: () => void
  }>('ReedProfileMaterial', 'ReedSwiftUITabBarView') : null

function floatingBarBottom(safeBottom: number) {
  return Math.max(8, safeBottom - 10)
}

// Screens can hide the bar while presenting a full-screen transition over the tab content.
let barHidden = false
const barListeners = new Set<(hidden: boolean) => void>()

export function setReedTabBarHidden(hidden: boolean) {
  barHidden = hidden
  barListeners.forEach((listener) => listener(hidden))
}

function useReedTabBarHidden() {
  const [hidden, setHidden] = useState(barHidden)
  useEffect(() => {
    barListeners.add(setHidden)
    setHidden(barHidden)
    return () => { barListeners.delete(setHidden) }
  }, [])
  return hidden
}

export const usesNativeTabs = Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26

export function useReaderTabBarInset() {
  const { bottom } = useSafeAreaInsets()
  // The native tab controller reports the bar and accessory through its safe area.
  if (usesNativeTabs) return bottom
  if (floatingBarHeight && SwiftUITabBar) return floatingBarBottom(bottom) + floatingBarHeight + 8
  return SwiftUITabBar ? Math.max(nativeBarHostHeight, nativeBarClearance + bottom) : 0
}

export function ReedTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const p = usePalette()
  const { t } = useI18n()
  const { requireUser } = useSession()
  const insets = useSafeAreaInsets()
  const hidden = useReedTabBarHidden()
  const routes = state.routes.filter(({ name }) => name in icons)
  const selectedKey = state.routes[state.index]?.key
  const selectedName = routes.find(({ key }) => key === selectedKey)?.name ?? 'index'
  const publishTitle = t('发布', 'New post')

  function selectTab(name: string) {
    const route = routes.find((entry) => entry.name === name)
    if (!route) return
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
    if (route.key !== selectedKey && !event.defaultPrevented) navigation.navigate(route.name)
  }

  function publish() {
    if (requireUser()) router.push('/record')
  }

  if (hidden) return null

  if (SwiftUITabBar) {
    return <SwiftUITabBar
      style={floatingBarHeight
        ? [styles.floating, { height: floatingBarHeight, bottom: floatingBarBottom(insets.bottom) }]
        : [styles.native, { height: nativeBarHostHeight + insets.bottom }]}
      items={routes.map(({ name, key }) => ({ id: name, title: descriptors[key].options.title ?? name, symbol: icons[name].legacySymbol }))}
      selectedRoute={selectedName}
      publishTitle={publishTitle}
      dark={p.dark}
      ink={p.foreground}
      onTabSelected={({ nativeEvent }) => selectTab(nativeEvent.route)}
      onPublish={publish}
    />
  }

  return <View style={[styles.docked, {
    backgroundColor: p.background, borderTopColor: p.border, paddingBottom: insets.bottom,
    paddingLeft: insets.left + 8, paddingRight: insets.right + 8,
  }]}>
    {routes.map((route) => {
      const title = descriptors[route.key].options.title ?? route.name
      const active = route.name === selectedName
      const symbol = icons[route.name]
      const ink = active ? p.foreground : p.secondary
      return <Pressable key={route.key} testID={`reader-tab-${route.name}`} accessibilityRole="tab"
        accessibilityLabel={title} accessibilityState={{ selected: active }}
        onPress={() => selectTab(route.name)}
        onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
        style={({ pressed }) => [styles.item, active && { backgroundColor: p.raised }, pressed && styles.pressed]}>
        <ReedGlyph name={active ? symbol.active : symbol.idle}
          size={publishGlyphSize * publishGlyphInkHeight / symbol.inkHeight} color={ink} />
      </Pressable>
    })}
    <Pressable accessibilityRole="button" accessibilityLabel={publishTitle} testID="reader-publish" onPress={publish}
      style={({ pressed }) => [styles.publish, pressed && styles.pressed]}>
      <ReedGlyph name="add" size={publishGlyphSize} color={p.foreground} />
    </Pressable>
  </View>
}

const styles = StyleSheet.create({
  floating: { position: 'absolute', width: '100%', maxWidth: 366, alignSelf: 'center', zIndex: 1 },
  native: { position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 1 },
  docked: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: StyleSheet.hairlineWidth },
  publish: { width: barHeight, minHeight: barHeight, alignItems: 'center', justifyContent: 'center' },
  item: { flex: 1, minWidth: 0, minHeight: barHeight, alignItems: 'center', justifyContent: 'center', borderRadius: barHeight / 2 },
  pressed: { opacity: 0.68 },
})
