import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { useNativeGlass } from '../lib/useNativeGlass'
import { GlassControlSurface } from './GlassControl'
import { hasClearGlassButtons, SystemGlassAction } from './NativeMenuButton'
import { ReedGlyph } from './ReedGlyph'
import { back } from './ui'

export const backButtonSize = 44
const usesModernNavigationBar = Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26
export const backButtonInset = usesModernNavigationBar ? 20 : 16
const surfaceSize = 36
const surfaceInset = (backButtonSize - surfaceSize) / 2

export function BackButton({ label, onPress = back, overPhoto = false, tintColor, style, glassDark, clearGlass }: {
  label?: string
  onPress?: () => void
  overPhoto?: boolean
  tintColor?: string
  style?: StyleProp<ViewStyle>
  glassDark?: boolean
  clearGlass?: boolean
}) {
  const { t } = useI18n()
  const p = usePalette()
  const glass = useNativeGlass()
  if (glass && SystemGlassAction && glassDark !== undefined) return <SystemGlassAction icon="back" dark={glassDark}
    {...hasClearGlassButtons && { clearGlass }}
    style={[styles.target, style]} buttonTestID="page-back" buttonLabel={label ?? t('返回', 'Back')} onGlassPress={onPress} />
  return <Pressable testID="page-back" accessibilityRole="button" accessibilityLabel={label ?? t('返回', 'Back')}
    onPress={onPress} style={[styles.target, style]}>
    {({ pressed }) => <>
      {glass
        ? <GlassControlSurface radius={surfaceSize / 2} style={styles.surface} pressed={pressed}
          tintColor={overPhoto ? '#1618168c' : undefined} />
        : <View pointerEvents="none" style={[styles.surface, styles.fallback, {
          backgroundColor: overPhoto ? '#1618168c' : p.raised,
        }]} />}
      <View pointerEvents="none" style={pressed && styles.pressed}>
        <ReedGlyph name="back" size={22}
          color={overPhoto ? '#fff' : tintColor ?? p.foreground} />
      </View>
    </>}
  </Pressable>
}

export function stackBackButton({ canGoBack, label, tintColor }: {
  canGoBack?: boolean; label?: string; tintColor?: string
}) {
  return canGoBack ? <BackButton label={label} tintColor={tintColor} /> : null
}

const styles = StyleSheet.create({
  target: { width: backButtonSize, height: backButtonSize, alignItems: 'center', justifyContent: 'center' },
  surface: { position: 'absolute', top: surfaceInset, bottom: surfaceInset, left: surfaceInset, right: surfaceInset },
  fallback: { borderRadius: surfaceSize / 2 },
  pressed: { opacity: 0.72 },
})
