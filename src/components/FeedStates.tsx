import { useEffect, useState } from 'react'
import { ActivityIndicator, Animated, Easing, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { usePalette } from '../lib/state'
import { useReduceMotion } from './AnchoredMenu'
import { Text } from './ui'
import { useI18n } from '../lib/i18n'

export function FeedSkeleton({ active = true, detailed = true, count = 7 }: { active?: boolean; detailed?: boolean; count?: number }) {
  const { t } = useI18n()
  const p = usePalette()
  const { fill, motion } = useSkeleton(active)
  const border = { borderBottomColor: p.dark ? '#ffffff1a' : '#00000014' }

  return <Animated.View accessible accessibilityLabel={t('正在加载', 'Loading')} accessibilityState={{ busy: true }} style={motion}>
    {Array.from({ length: count }, (_, index) => <View key={index} style={[styles.skeletonRow, border]}>
      {detailed && <View style={styles.skeletonByline}>
        <View style={[styles.avatar, fill]} /><View style={[styles.name, fill]} />
      </View>}
      <View>
        <View style={[styles.skeletonTitle, fill]} />
        <View style={[styles.skeletonLine, fill]} />
        {(detailed || index % 2 === 1) && <View style={[styles.skeletonLine, styles.skeletonShortLine, fill]} />}
      </View>
      <View style={styles.skeletonActions}>{Array.from({ length: 4 }, (_, action) => (
        <View key={action} style={[styles.skeletonAction, fill]} />
      ))}</View>
    </View>)}
  </Animated.View>
}

export function RecommendationListState({ state, onRefresh, onChangeInterests }: {
  state: 'loading' | 'empty' | 'error'; onRefresh: () => void; onChangeInterests: () => void
}) {
  const { t } = useI18n()
  const p = usePalette()
  if (state === 'loading') return <View testID="recommendation-state-loading" accessible accessibilityLabel={t('正在加载推荐关注', 'Loading recommendations')}
    accessibilityState={{ busy: true }} style={styles.recommendationState}>
    <View style={styles.recommendationSpinner}><ActivityIndicator color={p.secondary} size="small" /></View>
    <Text accessibilityLiveRegion="polite" style={[styles.recommendationLoading, { color: p.secondary }]}>{t('正在为你推荐用户…', 'Finding people you might like…')}</Text>
  </View>

  const failed = state === 'error'
  return <View testID={'recommendation-state-' + state} style={styles.recommendationState}>
    <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.recommendationTitle, { color: p.foreground }]}>
      {failed ? t('推荐加载失败', 'Couldn’t load recommendations') : t('暂无推荐用户', 'No recommendations yet')}
    </Text>
    <Text style={[styles.recommendationDescription, { color: p.secondary }]}>
      {failed ? t('检查网络后再试一次。', 'Check your connection and try again.') : t('可以换一组兴趣，看看其他推荐。', 'Choose different interests to discover more people.')}
    </Text>
    <View style={styles.recommendationActions}>
      <Pressable accessibilityRole="button" onPress={onRefresh}
        style={({ pressed }) => [styles.recommendationButton, { backgroundColor: p.raised }, pressed && styles.pressed]}>
        <Text style={[styles.recommendationButtonText, { color: p.green }]}>{failed ? t('重试', 'Try again') : t('刷新', 'Refresh')}</Text>
      </Pressable>
      {!failed && <Pressable accessibilityRole="button" onPress={onChangeInterests}
        style={({ pressed }) => [styles.recommendationButton, pressed && styles.pressed]}>
        <Text style={[styles.recommendationButtonText, { color: p.secondary }]}>{t('重新选择兴趣', 'Choose interests again')}</Text>
      </Pressable>}
    </View>
  </View>
}

const topicSections = [
  { topicWidth: 136, items: [[82, 64, 46], [76, 58, 38], [88, 68, 42]] },
  { topicWidth: 118, items: [[72, 54, 34], [84, 62, 44], [78, 56, 36]] },
]

export function TopicListSkeleton({ active }: { active: boolean }) {
  const { t } = useI18n()
  const p = usePalette()
  const { fill, motion } = useSkeleton(active)
  return <Animated.View accessible accessibilityLabel={t('正在加载订阅', 'Loading subscriptions')} accessibilityState={{ busy: true }} style={[styles.topicSkeleton, motion]}>
    {topicSections.map(({ topicWidth, items }) => <View key={topicWidth}>
      <View style={styles.topicHeader}>
        <View style={[styles.topicAvatar, fill]} />
        <View style={[styles.topicName, { width: topicWidth }, fill]} />
      </View>
      <View style={styles.topicSkeletonList}>
        {items.map(([title, content, meta], index) => <View key={title} style={[
          styles.topicSkeletonRow,
          index < items.length - 1 && { borderBottomWidth: 1, borderBottomColor: p.dark ? '#ffffff0a' : '#0000000a' },
        ]}>
          <View style={[styles.topicTitleLine, { width: `${title}%` }, fill]} />
          <View style={[styles.topicContentLine, { width: `${content}%` }, fill]} />
          <View style={[styles.topicMetaLine, { width: `${meta}%` }, fill]} />
        </View>)}
      </View>
    </View>)}
  </Animated.View>
}

function useSkeleton(active: boolean) {
  const p = usePalette()
  const reduceMotion = useReduceMotion()
  const [opacity] = useState(() => new Animated.Value(0.76))
  useEffect(() => {
    opacity.setValue(0.76)
    if (reduceMotion || !active) return
    const animation = Animated.loop(Animated.sequence([1, 0.76].map((toValue) => Animated.timing(opacity, {
      toValue, duration: 750, easing: Easing.inOut(Easing.sin), useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    }))))
    animation.start()
    return () => animation.stop()
  }, [active, opacity, reduceMotion])

  return { fill: { backgroundColor: p.dark ? '#ffffff1b' : '#11111114' }, motion: { opacity } }
}

export function FeedMessage({ title, description, label, onPress }: {
  title: string; description: string; label: string; onPress: () => void
}) {
  const p = usePalette()
  const { height } = useWindowDimensions()
  return <View style={[styles.message, { minHeight: height * 0.6 }]}>
    <Text accessibilityRole="header" style={[styles.messageTitle, { color: p.dark ? p.foreground : '#000' }]}>{title}</Text>
    <Text style={[styles.messageBody, { color: p.secondary }]}>{description}</Text>
    <Pressable accessibilityRole="button" hitSlop={7} onPress={onPress}
      style={({ pressed }) => [styles.retry, { borderColor: p.dark ? '#ffffff66' : '#0006' }, pressed && styles.pressed]}>
      <Text style={styles.retryText}>{label}</Text>
    </Pressable>
  </View>
}

export function FeedFooter({ loading, end, newContent, retry }: {
  loading: boolean; end: boolean; newContent?: () => void; retry?: () => void
}) {
  const { t } = useI18n()
  const p = usePalette()
  return <View style={styles.footer}>
    {loading ? <ActivityIndicator size="small" color={p.dark ? p.tertiary : '#999'} accessibilityLabel={t('正在加载更多', 'Loading more')} />
      : newContent ? <>
        <Text style={[styles.footerText, { color: p.dark ? p.tertiary : '#8a8a8a' }]}>{t('有新的内容可以看了', 'New articles are available')}</Text>
        <Pressable accessibilityRole="button" onPress={newContent}
          style={({ pressed }) => [styles.moreButton, { backgroundColor: p.foreground }, pressed && styles.pressed]}>
          <Text style={[styles.moreText, { color: p.background }]}>{t('查看新内容', 'Show new articles')}</Text>
        </Pressable>
      </> : retry ? <Pressable accessibilityRole="button" hitSlop={8} onPress={retry}>
        <Text style={[styles.footerText, { color: p.secondary }]}>{t('加载失败，点击重试', 'Couldn’t load. Tap to retry.')}</Text>
      </Pressable> : end ? <Text style={[styles.footerText, { color: p.dark ? p.tertiary : '#999' }]}>{t('- 到底了 -', 'You’re all caught up')}</Text> : null}
  </View>
}

const styles = StyleSheet.create({
  skeletonRow: { padding: 16, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  skeletonByline: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  avatar: { width: 26, height: 26, borderRadius: 13 },
  name: { width: 96, height: 14, borderRadius: 4 },
  skeletonTitle: { width: '95%', height: 20, borderRadius: 4, marginBottom: 6 },
  skeletonLine: { height: 14, borderRadius: 4 },
  skeletonShortLine: { width: '80%', marginTop: 5 },
  skeletonActions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  skeletonAction: { width: 24, height: 12, borderRadius: 2, opacity: 0.6 },
  topicSkeleton: { gap: 32, paddingBottom: 80 },
  topicHeader: { minHeight: 28, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', gap: 12 },
  topicAvatar: { width: 24, height: 24, borderRadius: 12 },
  topicName: { height: 20, borderRadius: 5 },
  topicSkeletonList: { marginTop: 18 },
  topicSkeletonRow: { paddingVertical: 15, paddingHorizontal: 4 },
  topicTitleLine: { height: 18, borderRadius: 5 },
  topicContentLine: { height: 14, borderRadius: 4, marginTop: 10 },
  topicMetaLine: { height: 12, borderRadius: 4, marginTop: 16 },
  recommendationState: { alignItems: 'center', paddingVertical: 60, paddingHorizontal: 16 },
  recommendationSpinner: { height: 24, justifyContent: 'center', marginBottom: 12, transform: [{ scale: 1.2 }] },
  recommendationLoading: { fontSize: 14 },
  recommendationTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
  recommendationDescription: { fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: 'center' },
  recommendationActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
  recommendationButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 22 },
  recommendationButtonText: { fontSize: 14, fontWeight: '500' },
  message: { justifyContent: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 20 },
  messageTitle: { fontSize: 20, fontWeight: '700', marginBottom: 4 },
  messageBody: { fontSize: 15, lineHeight: 24, marginBottom: 24, textAlign: 'center' },
  retry: { paddingHorizontal: 16, paddingVertical: 6, borderRadius: 28, borderWidth: StyleSheet.hairlineWidth },
  retryText: { fontSize: 16, fontWeight: '500' },
  pressed: { opacity: 0.55 },
  footer: { alignItems: 'center', gap: 12, marginTop: 8, paddingTop: 30, paddingBottom: 120 },
  footerText: { fontSize: 13, lineHeight: 18 },
  moreButton: { minWidth: 118, minHeight: 36, paddingHorizontal: 18, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  moreText: { fontWeight: '600', fontSize: 14 },
})
