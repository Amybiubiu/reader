import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { dailyArticleGoal, dailyWordGoal, type DailyReadingProgress } from '../learning/reading-goal'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { useReduceMotion } from './AnchoredMenu'
import { ArticleReadingCelebration } from './ArticleReadingCelebration'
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
  const { left, right } = useSafeAreaInsets()
  const ink = dark ? '#fff' : '#111'
  const secondary = dark ? '#b8b8b8' : '#595959'
  const ringTrack = dark ? '#fff4' : '#0003'
  const reduceMotion = useReduceMotion()
  const control = useRef<View>(null)
  const [anchor, setAnchor] = useState<{ x: number; y: number; width: number; height: number }>()
  const replayCount = useRef(0)
  const [replay, setReplay] = useState<number>()
  const goalReached = daily.checkedIn
  const progress = Math.max(0, Math.min(100, articlePercent))
  const [fill] = useState(() => new Animated.Value(progress / 100))
  useEffect(() => {
    if (reduceMotion) {
      fill.setValue(progress / 100)
      return
    }
    const animation = Animated.timing(fill, {
      toValue: progress / 100, duration: 220, easing: Easing.out(Easing.poly(4)),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    })
    animation.start()
    return () => animation.stop()
  }, [fill, progress, reduceMotion])
  const firstHalf = fill.interpolate({ inputRange: [0, 0.5], outputRange: ['0deg', '180deg'], extrapolate: 'clamp' })
  const secondHalf = fill.interpolate({ inputRange: [0.5, 1], outputRange: ['0deg', '180deg'], extrapolate: 'clamp' })
  const dailyProgress = Math.min(1, Math.max(daily.articles / dailyArticleGoal, daily.words / dailyWordGoal))
  const dailyPercentage = formatNumber(dailyProgress, { style: 'percent' })
  const articlePercentage = formatNumber(progress / 100, { style: 'percent' })
  const seconds = Math.floor(durationMs / 1000)
  const duration = t(`${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`, `${Math.floor(seconds / 60)}m ${seconds % 60}s`)
  const close = () => {
    setAnchor(undefined)
    setReplay(undefined)
  }
  const playCelebration = () => setReplay(++replayCount.current)
  const dismissReplay = useCallback(() => setReplay((current) => current === replay ? undefined : current), [replay])
  const cardMargin = 16
  const cardWidth = Math.min(width - left - right - cardMargin * 2, 272)

  return <>
    <Pressable ref={control} testID="article-reading-progress" accessibilityRole="button" style={style}
      accessibilityLabel={t('本文阅读进度', 'Article reading progress')}
      accessibilityState={{ expanded: !!anchor }}
      accessibilityHint={t('查看今天的阅读目标', 'Shows today’s reading goal')}
      accessibilityValue={{ min: 0, max: 100, now: progress, text: articlePercentage }}
      onPress={() => control.current?.measureInWindow((x, y, w, h) => {
        setAnchor({ x, y, width: w, height: h })
        if (goalReached) playCelebration()
      })}>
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
      {goalReached && <Pressable testID="article-reading-progress-replay" accessibilityRole="button"
        accessibilityLabel={t('重播庆祝动画', 'Replay celebration')} onPress={playCelebration}
        style={{ position: 'absolute', left: anchor.x, top: anchor.y, width: anchor.width, height: anchor.height }} />}
      <View testID="article-reading-goal-menu" accessibilityViewIsModal style={[styles.card, {
        top: anchor.y + anchor.height + 6,
        right: right + cardMargin,
        width: cardWidth, backgroundColor: dark ? '#222' : '#fff', borderColor: dark ? '#ffffff26' : '#0002',
      }]}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: ink }]}>{t('今日阅读', 'Today’s Reading')}</Text>
          <Text style={[styles.metric, { color: secondary }]}>{goalReached ? t('已打卡', 'Goal reached') : dailyPercentage}</Text>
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
      {goalReached && replay !== undefined && <ArticleReadingCelebration key={replay} celebration={{ kind: 'daily' }} onDone={dismissReplay} />}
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
