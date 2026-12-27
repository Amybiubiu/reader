import { useOfflineImage } from '../learning/offline-media'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import * as Browser from 'expo-web-browser'
import type { ComponentProps, PropsWithChildren } from 'react'
import {
  ActivityIndicator, Alert, Pressable, StyleSheet, Text as NativeText,
  View, type TextProps, type TextStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { message, origin, webUrl } from '../lib/api'
import { useI18n, type AppLocale } from '../lib/i18n'
import { useAllowTextScaling, usePalette } from '../lib/state'
import { useNativeGlass } from '../lib/useNativeGlass'
import { GlassControlSurface, GlassPressable } from './GlassControl'
import { ReedGlyph, type ReedGlyphName } from './ReedGlyph'

export type IconName = ComponentProps<typeof Ionicons>['name']

export function Text({ style, ...props }: TextProps) {
  const palette = usePalette()
  const allowScaling = useAllowTextScaling()
  return <NativeText dynamicTypeRamp="body" {...props} allowFontScaling={allowScaling && props.allowFontScaling !== false}
    style={[{ color: palette.foreground }, style]} />
}

const roundedIcons: Partial<Record<IconName, ReedGlyphName>> = {
  add: 'add',
  'bookmark-outline': 'bookmark',
  bookmark: 'bookmark-active',
  'chevron-back': 'back',
  'chevron-forward': 'forward',
  checkmark: 'check',
  close: 'close',
  'copy-outline': 'copy',
  'ellipsis-horizontal': 'more',
  'globe-outline': 'globe',
  'heart-outline': 'heart',
  heart: 'heart-active',
  'home-outline': 'home',
  'images-outline': 'photo',
  'language-outline': 'languages',
  'link-outline': 'link',
  'notifications-outline': 'notifications',
  refresh: 'reload',
  'search-outline': 'search',
}

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color?: string }) {
  const palette = usePalette()
  const ink = color ?? palette.foreground
  const glyph = roundedIcons[name]
  return glyph ? <ReedGlyph name={glyph} size={size} color={ink} />
    : <Ionicons accessible={false} name={name} size={size} color={ink} />
}

export function MenuGlyph({ overPhoto = false }: { overPhoto?: boolean }) {
  const p = usePalette()
  const glass = useNativeGlass()
  return <View style={{
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: glass ? undefined : overPhoto ? '#1618168c' : p.raised,
  }}>
    <GlassControlSurface radius={18} tintColor={overPhoto ? '#1618168c' : undefined} />
    <ReedGlyph name="more" size={22} color={overPhoto ? '#fff' : p.foreground} />
  </View>
}

export function IconButton({ name, label, onPress, color, count }: {
  name: IconName; label: string; onPress: () => void; color?: string; count?: number
}) {
  const { formatNumber } = useI18n()
  return <GlassPressable
    accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [styles.target, pressed && styles.pressed]}
  >
    <Icon name={name} color={color} />
    {!!count && <Text dynamicTypeRamp="caption2" style={{ fontSize: 11, color }}>{formatNumber(count)}</Text>}
  </GlassPressable>
}

export function Button({ label, onPress, secondary = false, disabled = false }: {
  label: string; onPress: () => void; secondary?: boolean; disabled?: boolean
}) {
  const p = usePalette()
  const glass = useNativeGlass()
  const backgroundColor = glass ? undefined : secondary ? p.raised : p.green
  const color = secondary ? p.foreground : glass ? p.green : p.background
  return <GlassPressable accessibilityRole="button" disabled={disabled} onPress={onPress} glassTint={secondary ? undefined : p.green + '28'}
    style={({ pressed }) => [styles.button, { backgroundColor }, (pressed || disabled) && styles.pressed]}>
    <Text dynamicTypeRamp="headline" style={{ fontSize: 15, fontWeight: '600', color }}>{label}</Text>
  </GlassPressable>
}

const avatarColors = ['#55708f', '#6c5b86', '#8b6255', '#4f7b72', '#806d49', '#7d5870', '#567d8a', '#6b704f']

export function avatarColor(userId: number) {
  const hash = Array.from(String(userId)).reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0, 0)
  return avatarColors[hash % avatarColors.length]
}

export function Avatar({ uri, name, size = 32, local = false, userId, fallbackFontSize, fallbackFontWeight, testID }: {
  uri?: string; name?: string; size?: number; local?: boolean; userId?: number; fallbackFontSize?: number
  fallbackFontWeight?: TextStyle['fontWeight']
  testID?: string
}) {
  const p = usePalette()
  const { t } = useI18n()
  const url = useOfflineImage(local ? uri : webUrl(uri))
  const fallback = userId != null
  const backgroundColor = fallback ? avatarColor(userId) : p.raised
  return <View testID={testID}
    style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor, alignItems: 'center', justifyContent: 'center' }}>
    {(!url || fallback) && <Text style={{ color: fallback ? '#fff' : p.green, fontWeight: fallbackFontWeight ?? (fallback ? '600' : '400'),
      fontSize: fallbackFontSize ?? size * 0.45 }} maxFontSizeMultiplier={1}>{Array.from(name?.trim() || (fallback ? '?' : t('芦', 'R')))[0]}</Text>}
    {url && <Image source={url} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={url}
      cachePolicy="memory-disk" />}
  </View>
}

export function Status({ loading, error, label, action, actionLabel }: {
  loading?: boolean; error?: unknown; label?: string; action?: () => void; actionLabel?: string
}) {
  const p = usePalette()
  const { locale, t } = useI18n()
  return <View style={styles.status}>
    {loading ? <ActivityIndicator color={p.green} accessibilityLabel={t('正在加载', 'Loading')} />
      : <><Text style={{ color: p.secondary, textAlign: 'center', fontSize: 15 }}>{error ? message(error, locale) : label ?? t('暂无内容', 'Nothing here yet')}</Text>
      {action && <Button secondary label={actionLabel ?? t('重试', 'Try again')} onPress={action} />}</>}
  </View>
}

export function Page({ children, footer = false }: PropsWithChildren<{ footer?: boolean }>) {
  const p = usePalette()
  const { bottom } = useSafeAreaInsets()
  return <View style={{ flex: 1, backgroundColor: p.background, paddingBottom: footer ? bottom : 0 }}>{children}</View>
}

export function MenuRow({ title, detail, icon, onPress }: { title: string; detail?: string; icon?: IconName; onPress: () => void }) {
  const p = usePalette()
  return <Pressable accessibilityRole="button" onPress={onPress}
    style={({ pressed }) => [styles.menuRow, { borderColor: p.border, backgroundColor: pressed ? p.raised : p.background }]}>
    {icon && <Icon name={icon} size={19} />}
    <Text style={{ flex: 1, fontSize: 16 }}>{title}</Text>
    {!!detail && <Text style={{ color: p.tertiary }}>{detail}</Text>}
    <Icon name="chevron-forward" size={15} color={p.tertiary} />
  </Pressable>
}

export function back() {
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

export function openUrl(value?: string, locale?: AppLocale) {
  const url = webUrl(value)
  if (!url) return
  const target = new URL(url)
  // Protocols opened from the native app should be content-only in the H5 shell.
  // A normal browser visit keeps its own page header and navigation.
  if (target.origin === origin && /^\/reed\/(?:protocol(?:\/|$)|delete-account(?:\/|$))/.test(target.pathname)) {
    target.searchParams.set('client', 'app')
  }
  void Browser.openBrowserAsync(target.toString()).catch((error) => Alert.alert(message(error, locale)))
}

export const styles = StyleSheet.create({
  target: { minHeight: 44, minWidth: 44, flexDirection: 'row', gap: 3, justifyContent: 'center', alignItems: 'center' },
  pressed: { opacity: 0.55 },
  button: { paddingVertical: 11, paddingHorizontal: 18, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  status: { alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, minHeight: 180 },
  menuRow: { minHeight: 54, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 9 },
})
