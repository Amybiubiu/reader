import { GlassView } from 'expo-glass-effect'
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core'
import type { ComponentPropsWithRef } from 'react'
import { Platform, Pressable, StyleSheet, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'
import { usePalette } from '../lib/state'
import { useNativeGlass } from '../lib/useNativeGlass'

const readerMaterial = Platform.OS === 'ios'
  ? requireOptionalNativeModule<{
    supportsHomeHeaderBackdrop?: boolean
    supportsDockFeather?: boolean
    supportsSystemHomeScrollEdge?: boolean
    supportsSoftScrollEdgeStyle?: boolean
    supportsProfileEdgeTail?: boolean
    supportsHomeScrollEdgeLabels?: boolean
  }>('ReedProfileMaterial') : null
const EdgeMaterialView = readerMaterial?.supportsHomeHeaderBackdrop
  ? requireNativeViewManager<ViewProps & {
    variant: 'homeLight' | 'homeDark' | 'dockLight' | 'dockDark'
    featherHeight: number
    surfaceColor: string
  }>('ReedProfileMaterial') : null

export const hasGlassEdgeBlur = EdgeMaterialView != null
export const hasSoftScrollEdgeStyle = readerMaterial?.supportsSoftScrollEdgeStyle === true
export const hasProfileEdgeTail = readerMaterial?.supportsProfileEdgeTail === true
export const SystemHomeScrollEdge = readerMaterial?.supportsSystemHomeScrollEdge
  ? requireNativeViewManager<ViewProps & {
      scrollHostTag: number | null
      fallbackColor: string
      automaticStyle?: boolean
      softStyle?: boolean
    }>('ReedProfileMaterial', 'ReedHomeScrollEdgeView') : null
export const SystemHomeChannelLabel = readerMaterial?.supportsHomeScrollEdgeLabels
  ? requireNativeViewManager<ViewProps & {
    title: string; ink: string; scalesText: boolean; pointSize?: number; medium?: boolean; edgeTail?: number
  }>('ReedProfileMaterial', 'ReedHomeChannelLabelView') : null

export function GlassEdgeBlur({ edge = 'top', surface = 'default', featherHeight, style }: {
  edge?: 'top' | 'bottom'
  surface?: 'default' | 'dock'
  featherHeight: number
  style: StyleProp<ViewStyle>
}) {
  const p = usePalette()
  const glass = useNativeGlass()
  // Paper already has a warm opaque surface. A system blur feather adds a visible
  // white-to-yellow glow at the bottom, so keep the dock edge flat in this theme.
  if (!glass || !EdgeMaterialView || p.grouped) return null
  const dock = surface === 'dock' && readerMaterial?.supportsDockFeather
  const variant = dock ? (p.dark ? 'dockDark' : 'dockLight') : (p.dark ? 'homeDark' : 'homeLight')
  return <EdgeMaterialView pointerEvents="none" accessible={false} accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" variant={variant}
    featherHeight={featherHeight} surfaceColor={p.background}
    style={[style, edge === 'bottom' && { transform: [{ scaleY: -1 }] }]} />
}

export function GlassControlSurface({ radius = 22, style, pressed, tintColor, interactive = true }: {
  radius?: number
  style?: StyleProp<ViewStyle>
  pressed?: boolean
  tintColor?: string
  interactive?: boolean
}) {
  const glass = useNativeGlass()
  const p = usePalette()
  if (!glass) return null
  const pressedTint = p.dark ? '#ffffff18' : '#15171514'
  const surfaceTint = tintColor ?? (p.grouped ? p.background : undefined)
  return <GlassView pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFillObject, { borderRadius: radius }, style]}
    glassEffectStyle="regular" isInteractive={interactive} colorScheme={p.dark ? 'dark' : 'light'}
    tintColor={pressed ? pressedTint : surfaceTint} />
}

export function GlassPressable({ children, glassRadius, glassTint, ...props }: ComponentPropsWithRef<typeof Pressable> & {
  glassRadius?: number
  glassTint?: string
}) {
  const glass = useNativeGlass()
  if (!glass) return <Pressable {...props}>{children}</Pressable>
  return <Pressable {...props}>
    {(state) => <>
      <GlassControlSurface radius={glassRadius} pressed={state.pressed} tintColor={glassTint} />
      {typeof children === 'function' ? children(state) : children}
    </>}
  </Pressable>
}
