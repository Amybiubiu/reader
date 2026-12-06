import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core'
import type { ReactNode } from 'react'
import { Platform, StyleSheet, View, type ColorValue, type NativeSyntheticEvent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'
import { useNativeGlass } from '../lib/useNativeGlass'

export type NativeMenuAction = {
  id?: string
  label: string
  symbol?: string
  destructive?: boolean
  disabled?: boolean
  selected?: boolean
  children?: readonly NativeMenuAction[]
  run: () => void
}

type MenuItem = Omit<NativeMenuAction, 'id' | 'run' | 'children'> & { id: string; children?: MenuItem[] }
type NativeProps = ViewProps & {
  buttonLabel: string
  buttonTestID?: string
  glassDark?: boolean
  clearGlass?: boolean
  items: MenuItem[]
  onMenuAction: (event: NativeSyntheticEvent<{ id: string }>) => void
}

const nativeMenu = Platform.OS === 'ios'
  ? requireOptionalNativeModule<{
    available: boolean; supportsGlassButtons?: boolean; supportsClearGlassButtons?: boolean; supportsVocabularyGlassButton?: boolean
  }>('ReedNativeMenu')
  : null
const MenuView = nativeMenu?.available === true
  ? requireNativeViewManager<NativeProps>('ReedNativeMenu')
  : null

export const hasNativeMenu = MenuView != null
export const hasClearGlassButtons = nativeMenu?.supportsClearGlassButtons === true
export const hasVocabularyGlassButton = nativeMenu?.supportsVocabularyGlassButton === true
export const SystemGlassAction = nativeMenu?.supportsGlassButtons
  ? requireNativeViewManager<ViewProps & {
    icon?: 'back' | 'close' | 'vocabulary'; title?: string; dark: boolean; disabled?: boolean; clearGlass?: boolean; alignLeading?: boolean; ink?: ColorValue
    buttonLabel: string; buttonTestID?: string; onGlassPress: () => void
  }>('ReedNativeMenu', 'ReedGlassActionView') : null

function menuItem({ id, label, symbol, destructive = false, disabled = false, selected = false, children }: NativeMenuAction): MenuItem {
  return { id: id ?? label, label, symbol, destructive, disabled, selected, children: children?.map(menuItem) }
}

function findAction(actions: readonly NativeMenuAction[], id: string): NativeMenuAction | undefined {
  for (const action of actions) {
    if ((action.id ?? action.label) === id) return action
    const nested = action.children && findAction(action.children, id)
    if (nested) return nested
  }
}

export function NativeMenuButton({ label, actions, fallback, children, style, testID, hitSlop = 0, glassDark, clearGlass }: {
  label: string
  actions: readonly NativeMenuAction[]
  fallback: ReactNode
  children: ReactNode
  style?: StyleProp<ViewStyle>
  testID?: string
  hitSlop?: number
  glassDark?: boolean
  clearGlass?: boolean
}) {
  const nativeGlass = useNativeGlass() && nativeMenu?.supportsGlassButtons && glassDark !== undefined
  if (!MenuView || !actions.length) return fallback

  const items = actions.map(menuItem)
  return <View style={style} pointerEvents="box-none">
    {!nativeGlass && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {children}
    </View>}
    <MenuView style={[StyleSheet.absoluteFill, hitSlop > 0 && {
      top: -hitSlop, bottom: -hitSlop, left: -hitSlop, right: -hitSlop,
    }]} buttonLabel={label} buttonTestID={testID} items={items} {...nativeGlass && { glassDark }}
      {...nativeGlass && hasClearGlassButtons && { clearGlass }}
      onMenuAction={({ nativeEvent }) => {
        const action = findAction(actions, nativeEvent.id)
        if (action && !action.disabled) action.run()
      }} />
  </View>
}
