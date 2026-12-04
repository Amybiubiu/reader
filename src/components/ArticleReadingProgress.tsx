import { memo, useEffect, useState, type ReactNode } from 'react'
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { useReduceMotion } from './AnchoredMenu'
import { Text } from './ui'

export const ArticleReadingProgress = memo(function ArticleReadingProgress({ percent, onPress, surface }: {
  percent: number
  onPress?: () => void
  surface: (pressed: boolean) => ReactNode
}) {
  const { t, formatNumber } = useI18n()
  const { dark } = usePalette()
  const ink = dark ? '#fff' : '#111'
  const mutedInk = dark ? '#b8b8b8' : '#595959'
  const track = dark ? '#fff3' : '#0002'
  const reduceMotion = useReduceMotion()
  const [fill] = useState(() => new Animated.Value(percent / 100))
  useEffect(() => {
    const target = percent / 100
    if (reduceMotion) {
      fill.setValue(target)
      return
    }
    const animation = Animated.timing(fill, {
      toValue: target, duration: 240, easing: Easing.out(Easing.poly(4)),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    })
    animation.start()
    return () => animation.stop()
  }, [fill, percent, reduceMotion])
  const complete = percent === 100
  const percentage = formatNumber(percent / 100, { style: 'percent' })

  return <Pressable testID="article-reading-progress" accessibilityRole={onPress ? 'button' : 'progressbar'}
    accessibilityLabel={t('阅读进度', 'Reading progress')}
    accessibilityHint={onPress ? t('查看累计阅读时长', 'Shows total reading time') : undefined}
    accessibilityValue={{ min: 0, max: 100, now: percent, text: percentage }}
    onPress={onPress} style={styles.pill}>
    {({ pressed }) => <>
      {surface(pressed)}
      <View pointerEvents="none" style={[styles.content, pressed && styles.pressed]}>
        <View style={styles.labels}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.25} style={[styles.caption, { color: complete ? ink : mutedInk }]}>
            {complete ? t('已读完', 'Finished') : t('阅读进度', 'Reading')}
          </Text>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.25} style={[styles.value, { color: ink }]}>{percentage}</Text>
        </View>
        <View style={[styles.track, { backgroundColor: track }]}>
          <Animated.View style={[styles.fill, { backgroundColor: ink, transform: [{ scaleX: fill }] }]} />
        </View>
      </View>
    </>}
  </Pressable>
})

const styles = StyleSheet.create({
  pill: { flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: 14, justifyContent: 'center' },
  content: { gap: 4 },
  labels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  caption: { fontSize: 11, fontWeight: '600', flexShrink: 1 },
  value: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  track: { height: 3, borderRadius: 2, overflow: 'hidden' },
  fill: { ...StyleSheet.absoluteFillObject, borderRadius: 2, transformOrigin: 'left center' },
  pressed: { opacity: 0.72 },
})
