import { requireOptionalNativeModule } from 'expo-modules-core'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Animated, Easing, Platform, StyleSheet, View, type ScrollViewProps } from 'react-native'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { useReduceMotion } from './AnchoredMenu'
import { GlassControlSurface } from './GlassControl'

const releaseDistance = 60
const slotHeight = 36
const indicatorSize = 20
const minimumDisplay = 230
const feedback = Platform.OS === 'ios'
  ? requireOptionalNativeModule<{
    preparePullRefreshFeedback?: () => Promise<void>
    pullRefreshFeedback?: () => Promise<void>
  }>('ReedReaderText')
  : null

export function usePullToRefresh({
  enabled, refreshing, onRefresh, offset: externalOffset, onScroll: externalScroll, onScrollEndDrag: onEndDrag,
}: {
  enabled: boolean
  refreshing: boolean
  onRefresh: () => void | Promise<unknown>
  offset?: Animated.Value
  onScroll?: ScrollViewProps['onScroll']
  onScrollEndDrag?: ScrollViewProps['onScrollEndDrag']
}) {
  const custom = Platform.OS === 'ios' && enabled
  const reduceMotion = useReduceMotion()
  const [internalOffset] = useState(() => new Animated.Value(0))
  const [hold] = useState(() => new Animated.Value(0))
  const started = useRef<number | null>(null)
  const [displaying, setDisplaying] = useState(false)
  const offset = externalOffset ?? internalOffset

  useEffect(() => () => hold.stopAnimation(), [hold])
  useEffect(() => {
    if (!custom) {
      if (started.current != null || displaying) {
        started.current = null
        hold.setValue(0)
        setDisplaying(false)
      }
      return
    }
    if (refreshing && started.current == null) {
      started.current = Date.now()
      setDisplaying(true)
      Animated.timing(hold, {
        toValue: slotHeight, duration: reduceMotion ? 0 : 115, easing: Easing.out(Easing.cubic),
        isInteraction: false, useNativeDriver: true,
      }).start()
      return
    }
    if (refreshing || started.current == null) return
    const timer = setTimeout(() => {
      started.current = null
      Animated.timing(hold, {
        toValue: 0, duration: reduceMotion ? 0 : 155, easing: Easing.out(Easing.quad),
        isInteraction: false, useNativeDriver: true,
      }).start(({ finished }) => { if (finished) setDisplaying(false) })
    }, Math.max(0, minimumDisplay - (Date.now() - started.current)))
    return () => clearTimeout(timer)
  }, [custom, displaying, hold, reduceMotion, refreshing])

  const scroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], {
    useNativeDriver: true,
  }), [offset])
  const onScrollBeginDrag = useCallback<NonNullable<ScrollViewProps['onScrollBeginDrag']>>(({ nativeEvent }) => {
    if (custom && !refreshing && nativeEvent.contentOffset.y + nativeEvent.contentInset.top <= 8) {
      void feedback?.preparePullRefreshFeedback?.().catch(() => {})
    }
  }, [custom, refreshing])
  const onScrollEndDrag = useCallback<NonNullable<ScrollViewProps['onScrollEndDrag']>>((event) => {
    onEndDrag?.(event)
    const { contentOffset, contentInset } = event.nativeEvent
    if (!custom || refreshing || contentOffset.y + contentInset.top > -releaseDistance) return
    void feedback?.pullRefreshFeedback?.().catch(() => {})
    void onRefresh()
  }, [custom, onEndDrag, onRefresh, refreshing])

  const motion = useMemo(() => {
    const atTop = offset.interpolate({ inputRange: [0, 12, 48], outputRange: [1, 1, 0], extrapolate: 'clamp' })
    // Translate the viewport as a unit while it is at the top. UIKit keeps ownership of its insets and bounce.
    const gap = Animated.multiply(hold, atTop)
    const space = Animated.subtract(gap, offset).interpolate({
      inputRange: [0, slotHeight], outputRange: [0, slotHeight], extrapolate: 'clamp',
    })
    return {
      gap,
      opacity: space.interpolate({ inputRange: [15, 29], outputRange: [0, 1], extrapolate: 'clamp' }),
      position: Animated.subtract(Animated.multiply(space, 0.5), indicatorSize / 2),
    }
  }, [hold, offset])

  return { custom, refreshing, displaying, ...motion, onScroll: externalScroll ?? scroll, onScrollBeginDrag, onScrollEndDrag }
}

export function PullRefreshIndicator({ pull, top = 0, overCover = false, accessibilityLabel }: {
  pull: ReturnType<typeof usePullToRefresh>
  top?: number
  overCover?: boolean
  accessibilityLabel?: string
}) {
  const p = usePalette()
  const { t } = useI18n()
  if (!pull.custom) return null
  return <View pointerEvents="none" style={[styles.band, { top }]}>
      <Animated.View
        style={[styles.indicator, overCover && styles.coverIndicator, { opacity: pull.opacity, transform: [{ translateY: pull.position }] }]}
        accessible={pull.refreshing}
        accessibilityLabel={pull.refreshing ? accessibilityLabel ?? t('正在刷新', 'Refreshing') : undefined}
        accessibilityRole="progressbar"
        accessibilityState={{ busy: pull.refreshing }}>
        {overCover && <GlassControlSurface radius={13} tintColor="#14161475" />}
        <ActivityIndicator size="small" color={overCover ? '#fff' : p.secondary} animating={pull.displaying}
          hidesWhenStopped={false} style={styles.smallIndicator} />
      </Animated.View>
    </View>
}

const styles = StyleSheet.create({
  band: { position: 'absolute', left: 0, right: 0, height: slotHeight, alignItems: 'center', overflow: 'hidden', zIndex: 2 },
  indicator: { width: indicatorSize, height: indicatorSize, alignItems: 'center', justifyContent: 'center' },
  coverIndicator: { width: 26, height: 26, marginTop: -3, borderRadius: 13, backgroundColor: '#1416143d' },
  smallIndicator: { transform: [{ scale: 0.9 }] },
})
