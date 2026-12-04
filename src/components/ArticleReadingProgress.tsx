import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native'
import { dailyArticleGoal, dailyWordGoal, type DailyReadingProgress } from '../learning/reading-goal'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { useReduceMotion } from './AnchoredMenu'
import { Text } from './ui'

const diameter = 24
const radius = diameter / 2

export const ArticleReadingProgress = memo(function ArticleReadingProgress({ daily, articlePercent, durationMs, surface, style }: {
  daily: DailyReadingProgress
  articlePercent: number
  durationMs: number
  surface: (pressed: boolean) => ReactNode
  style: StyleProp<ViewStyle>
}) {
  const { t, formatNumber } = useI18n()
  const { dark } = usePalette()
  const { width } = useWindowDimensions()
  const ink = dark ? '#fff' : '#111'
  const secondary = dark ? '#b8b8b8' : '#595959'
  const ringTrack = dark ? '#fff4' : '#0003'
  const reduceMotion = useReduceMotion()
  const control = useRef<View>(null)
  const [anchor, setAnchor] = useState<{ top: number; right: number }>()
  const target = Math.min(1, Math.max(daily.articles / dailyArticleGoal, daily.words / dailyWordGoal))
  const [fill] = useState(() => new Animated.Value(target))
  useEffect(() => {
    if (reduceMotion) {
      fill.setValue(target)
      return
    }
    const animation = Animated.timing(fill, {
      toValue: target, duration: 220, easing: Easing.out(Easing.poly(4)),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    })
    animation.start()
    return () => animation.stop()
  }, [fill, target, reduceMotion])
  const firstHalf = fill.interpolate({ inputRange: [0, 0.5], outputRange: ['0deg', '180deg'], extrapolate: 'clamp' })
  const secondHalf = fill.interpolate({ inputRange: [0.5, 1], outputRange: ['0deg', '180deg'], extrapolate: 'clamp' })
  const percentage = formatNumber(target, { style: 'percent' })
  const articlePercentage = formatNumber(articlePercent / 100, { style: 'percent' })
  const seconds = Math.floor(durationMs / 1000)
  const duration = t(`${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`, `${Math.floor(seconds / 60)}m ${seconds % 60}s`)
  const close = () => setAnchor(undefined)
  const cardWidth = Math.min(width - 32, 272)

  return <>
    <Pressable ref={control} testID="article-reading-progress" accessibilityRole="button" style={style}
      accessibilityLabel={t('今日阅读进度', 'Daily reading progress')}
      accessibilityState={{ expanded: !!anchor }}
      accessibilityHint={t('查看今天的阅读目标', 'Shows today’s reading goal')}
      accessibilityValue={{ min: 0, max: 100, now: Math.floor(target * 100), text: percentage }}
      onPress={() => control.current?.measureInWindow((x, y, w, h) => setAnchor({
        top: y + h + 6, right: Math.max(12, Math.min(width - x - w, width - cardWidth - 12)),
      }))}>
      {({ pressed }) => <>
        {surface(pressed)}
        <View pointerEvents="none" style={[styles.ring, pressed && styles.pressed]}>
          <View style={[styles.stroke, { borderColor: ringTrack }]} />
          <View style={[styles.half, styles.right]}>
            <Animated.View style={[styles.rotor, { left: -radius, transform: [{ rotate: firstHalf }] }]}>
              <View style={styles.half}><View style={[styles.stroke, { borderColor: ink }]} /></View>
            </Animated.View>
          </View>
          <View style={styles.half}>
            <Animated.View style={[styles.rotor, { transform: [{ rotate: secondHalf }] }]}>
              <View style={[styles.half, styles.right]}>
                <View style={[styles.stroke, { left: -radius, borderColor: ink }]} />
              </View>
            </Animated.View>
          </View>
        </View>
      </>}
    </Pressable>
    {!!anchor && <Modal transparent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={close}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel={t('关闭阅读进度', 'Close reading progress')} />
      <View testID="article-reading-goal-menu" accessibilityViewIsModal style={[styles.card, {
        ...anchor, width: cardWidth, backgroundColor: dark ? '#222' : '#fff', borderColor: dark ? '#ffffff26' : '#0002',
      }]}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: ink }]}>{t('今日阅读', 'Today’s Reading')}</Text>
          <Text style={[styles.metric, { color: secondary }]}>{daily.checkedIn ? t('已打卡', 'Goal reached') : percentage}</Text>
        </View>
        <View style={styles.row}>
          <Text style={{ color: ink }}>{t('已读完文章', 'Articles finished')}</Text>
          <Text style={[styles.metric, { color: ink }]}>{formatNumber(daily.articles)} / {dailyArticleGoal}</Text>
        </View>
        <View style={styles.row}>
          <Text style={{ color: ink }}>{t('已阅读词数', 'Words read')}</Text>
          <Text style={[styles.metric, { color: ink }]}>{formatNumber(daily.words)} / {formatNumber(dailyWordGoal)}</Text>
        </View>
        <Text style={[styles.note, { color: secondary }]}>{t('达成任一目标即可打卡', 'Reach either goal to check in')}</Text>
        <View style={[styles.row, styles.article, { borderColor: ringTrack }]}>
          <Text style={{ color: secondary }}>{t('本文进度', 'This article')}</Text>
          <Text style={[styles.metric, { color: secondary }]}>{articlePercentage} · {duration}</Text>
        </View>
      </View>
    </Modal>}
  </>
})

const styles = StyleSheet.create({
  ring: { width: diameter, height: diameter },
  stroke: { position: 'absolute', top: 0, left: 0, width: diameter, height: diameter, borderRadius: radius, borderWidth: 2.25 },
  rotor: { position: 'absolute', width: diameter, height: diameter, top: 0, left: 0 },
  half: { position: 'absolute', top: 0, left: 0, width: radius, height: diameter, overflow: 'hidden' },
  right: { left: radius },
  pressed: { opacity: 0.68 },
  card: { position: 'absolute', borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 16, gap: 10,
    boxShadow: '0px 6px 24px #00000026' },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 17, fontWeight: '700' },
  metric: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'], textAlign: 'right' },
  note: { fontSize: 12 },
  article: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 9 },
})
