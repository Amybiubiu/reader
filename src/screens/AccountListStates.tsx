import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { Animated, Easing, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useReduceMotion } from '../components/AnchoredMenu'
import { Text } from '../components/ui'
import { usePalette } from '../lib/state'
import { useI18n } from '../lib/i18n'

export function AccountLoading({ size = 20, style, label }: {
  size?: number; style?: StyleProp<ViewStyle>; label?: string
}) {
  const { t } = useI18n()
  const reduced = useReduceMotion()
  const [rotation] = useState(() => new Animated.Value(0))

  useEffect(() => {
    if (reduced) return
    const animation = Animated.loop(Animated.timing(rotation, {
      toValue: 1, duration: 1000, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    }))
    animation.start()
    return () => animation.stop()
  }, [reduced, rotation])

  return <View accessible accessibilityLabel={label ?? t('正在加载', 'Loading')} accessibilityState={{ busy: true }} style={[styles.loading, style]}>
    <Animated.View style={{ transform: [{ rotate: rotation.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
      <Image accessible={false} source={require('../../assets/reed/icons/account-loader.png')} style={{ width: size, height: size }} />
    </Animated.View>
  </View>
}

export function AccountEmpty({ variant = 'articles', children, style }: {
  variant?: 'articles' | 'people' | 'plain'; children?: string; style?: StyleProp<ViewStyle>
}) {
  const { t } = useI18n()
  const p = usePalette()
  const people = variant === 'people'
  const plain = variant === 'plain'
  const size = people ? 60 : 70
  return <View style={[styles.empty, people && styles.peopleEmpty, plain && styles.plainEmpty, style]}>
    {!plain && <Image accessible={false} contentFit="contain" source={people ? require('../../assets/reed/icons/account-user-search.png')
      : require('../../assets/reed/icons/account-list-empty.png')} style={{ width: size, height: size }} />}
    <Text style={[styles.emptyText, { color: p.tertiary }, people && styles.peopleText, plain && styles.plainText]}>{children ?? t('还没有内容', 'Nothing here yet')}</Text>
  </View>
}

export function AccountRetry({ title, description, retry, label, style, compact = false }: {
  title?: string; description?: string; retry?: () => void; label?: string; style?: StyleProp<ViewStyle>; compact?: boolean
}) {
  const { t } = useI18n()
  const p = usePalette()
  return <View style={[styles.retry, compact && styles.compactRetry, style]}>
    {!!title && <Text accessibilityRole="header" style={compact ? styles.compactTitle : styles.retryTitle}>{title}</Text>}
    {!!description && <Text style={[styles.retryDescription, { color: p.secondary }]}>{description}</Text>}
    {!!retry && <Pressable accessibilityRole="button" onPress={retry}
      style={({ pressed }) => [styles.retryAction, !compact && { borderColor: p.secondary, borderWidth: StyleSheet.hairlineWidth }, pressed && styles.pressed]}>
      <Text style={[styles.retryLabel, compact && { fontSize: 14, color: p.green }]}>{label ?? t('重新加载', 'Reload')}</Text>
    </Pressable>}
  </View>
}

export function AccountListFooter({ loading, hasMore, onRetry, bottom = 120 }: {
  loading?: boolean; hasMore?: boolean; onRetry?: () => void; bottom?: number
}) {
  const { t } = useI18n()
  const p = usePalette()
  if (!loading && !onRetry && hasMore) return null
  return <View style={[styles.footer, { paddingBottom: bottom }]}>
    {loading ? <AccountLoading style={styles.footerLoading} label={t('正在加载更多', 'Loading more')} />
      : onRetry ? <Pressable onPress={onRetry} accessibilityRole="button" hitSlop={8}>
        <Text style={[styles.footerText, { color: p.green }]}>{t('加载失败，点击重试', 'Couldn’t load. Tap to retry.')}</Text>
      </Pressable> : <Text style={[styles.footerText, { color: p.dark ? p.tertiary : '#999' }]}>{t('- 到底了 -', 'You’re all caught up')}</Text>}
  </View>
}

export function AccountArticleSkeleton() {
  const { t } = useI18n()
  const p = usePalette()
  const fill = { backgroundColor: p.dark ? '#ffffff16' : '#1111110d' }
  return <View accessible accessibilityLabel={t('正在加载文章', 'Loading articles')} accessibilityState={{ busy: true }}>
    {Array.from({ length: 4 }, (_, index) => <View key={index} style={[styles.skeleton, { borderColor: p.border }]}>
      <View style={styles.skeletonByline}>
        <View style={[styles.skeletonAvatar, fill]} /><View style={[styles.skeletonAuthor, fill]} />
      </View>
      <View style={[styles.skeletonTitle, fill]} />
      <View style={[styles.skeletonBody, fill]} />
      <View style={[styles.skeletonBody, styles.skeletonShort, fill]} />
    </View>)}
  </View>
}

const styles = StyleSheet.create({
  loading: { paddingVertical: 20, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingTop: 64, paddingHorizontal: 24, paddingBottom: 24 },
  peopleEmpty: { paddingTop: 120 },
  plainEmpty: { paddingTop: 56, paddingBottom: 56 },
  emptyText: { textAlign: 'center', fontSize: 15, lineHeight: 22, marginTop: 16 },
  peopleText: { marginTop: 24 },
  plainText: { fontSize: 14, marginTop: 0 },
  retry: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, gap: 12 },
  compactRetry: { paddingVertical: 48, gap: 0 },
  retryTitle: { fontSize: 20, lineHeight: 26, fontWeight: '700', textAlign: 'center', marginBottom: 4 },
  compactTitle: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  retryDescription: { fontSize: 15, lineHeight: 24, textAlign: 'center', marginBottom: 24 },
  retryAction: { minHeight: 44, justifyContent: 'center', borderRadius: 28, paddingHorizontal: 16 },
  retryLabel: { fontSize: 16, lineHeight: 22, textAlign: 'center', fontWeight: '500' },
  pressed: { opacity: 0.65 },
  footer: { alignItems: 'center', paddingTop: 30, marginTop: 8 },
  footerLoading: { paddingVertical: 0 },
  footerText: { fontSize: 13, lineHeight: 20 },
  skeleton: { padding: 15, paddingTop: 16, paddingBottom: 20, borderBottomWidth: StyleSheet.hairlineWidth },
  skeletonByline: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  skeletonAvatar: { width: 22, height: 22, borderRadius: 11 },
  skeletonAuthor: { width: 82, height: 13, borderRadius: 4 },
  skeletonTitle: { width: '92%', height: 19, borderRadius: 4, marginBottom: 8 },
  skeletonBody: { width: '97%', height: 14, borderRadius: 4, marginBottom: 5 },
  skeletonShort: { width: '67%', marginBottom: 0 },
})
