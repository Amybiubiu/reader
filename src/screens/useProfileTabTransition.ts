import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Animated, Platform, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView, type ScrollViewProps } from 'react-native'
import type { ProfileTab } from './useProfileActivity'

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>
type Motion = { phase: 'dragging' } | { phase: 'released'; target?: number } | { phase: 'selecting'; target: number }
const useNativeDriver = Platform.OS !== 'web'
const snapTolerance = 1

function pageAt(offset: number, width: number, lastPage: number) {
  return Math.max(0, Math.min(lastPage, Math.round(offset / width)))
}

export function useProfileTabTransition({
  tabs, tab, width, enabled, reduced, activate, onDragStart,
}: {
  tabs: readonly ProfileTab[]
  tab: ProfileTab
  width: number
  enabled: boolean
  reduced: boolean
  activate: (tab: ProfileTab) => void
  onDragStart?: (event: ScrollEvent) => void
}) {
  const index = tabs.indexOf(tab)
  const lastPage = tabs.length - 1
  const pageWidth = Math.max(1, width)
  const pagerRef = useRef<ScrollView>(null)
  const [contentOffset] = useState(() => ({ x: index * pageWidth, y: 0 }))
  const [offset] = useState(() => new Animated.Value(contentOffset.x))
  const [settledPage, setSettledPage] = useState<number | null>(index)
  const selected = useRef(index)
  const motion = useRef<Motion | null>(null)
  const settings = useRef({ tabs, pageWidth, enabled, reduced, activate, onDragStart })
  settings.current = { tabs, pageWidth, enabled, reduced, activate, onDragStart }
  const aligned = useRef<{ view: ScrollView; width: number; pages: number } | null>(null)

  const scrollToPage = useCallback((page: number, animated: boolean) => {
    const x = page * settings.current.pageWidth
    if (!animated) offset.setValue(x)
    pagerRef.current?.scrollTo({ x, animated })
  }, [offset])

  const commit = useCallback((page: number) => {
    if (selected.current === page) return
    const next = settings.current.tabs[page]
    if (!next) return
    selected.current = page
    settings.current.activate(next)
  }, [])

  const select = useCallback((next: ProfileTab) => {
    const page = settings.current.tabs.indexOf(next)
    const distance = Math.abs(page - selected.current)
    if (page < 0 || distance === 0) return
    // A tap owns the scroll immediately. Completion events from previous motions cannot select again.
    // UIKit can omit completion when a redirected tap asks for its current offset.
    const animated = motion.current === null && distance === 1 && !settings.current.reduced && pagerRef.current !== null
    motion.current = animated ? { phase: 'selecting', target: page } : null
    setSettledPage(animated ? null : page)
    commit(page)
    scrollToPage(page, animated)
  }, [commit, scrollToPage])

  useLayoutEffect(() => {
    if (index === selected.current) return
    selected.current = index
    motion.current = null
    scrollToPage(index, false)
    setSettledPage(index)
  }, [index, scrollToPage])

  useLayoutEffect(() => {
    // The content-size event aligns the native pager once the rotated lanes have their new width.
    motion.current = null
    setSettledPage(null)
    offset.setValue(selected.current * pageWidth)
  }, [offset, pageWidth])

  const onContentSizeChange = useCallback((contentWidth: number) => {
    const view = pagerRef.current
    const { pageWidth: width, tabs: { length: pages } } = settings.current
    if (!view || Math.abs(contentWidth - width * pages) > snapTolerance) return
    if (aligned.current?.view === view && aligned.current.width === width && aligned.current.pages === pages) return
    aligned.current = { view, width, pages }
    motion.current = null
    scrollToPage(selected.current, false)
    setSettledPage(selected.current)
  }, [scrollToPage])

  const onScrollBeginDrag = useCallback((event: ScrollEvent) => {
    if (!settings.current.enabled) return
    motion.current = { phase: 'dragging' }
    setSettledPage(null)
    settings.current.onDragStart?.(event)
  }, [])

  const onScrollEndDrag = useCallback(({ nativeEvent }: ScrollEvent) => {
    if (motion.current?.phase !== 'dragging') return
    const x = nativeEvent.contentOffset.x
    const { tabs, pageWidth: width } = settings.current
    const lastPage = tabs.length - 1
    const destination = nativeEvent.targetContentOffset?.x
    const target = destination == null ? undefined : pageAt(destination, width, lastPage)
    motion.current = { phase: 'released', target }
    // iOS sends no momentum event when UIKit stops at the release offset.
    if (destination != null && Math.abs(x - destination) <= snapTolerance) {
      const page = target ?? pageAt(x, width, lastPage)
      motion.current = null
      if (Math.abs(x - page * width) > snapTolerance) scrollToPage(page, false)
      commit(page)
      setSettledPage(page)
    }
  }, [commit, scrollToPage])

  const onMomentumScrollEnd = useCallback(({ nativeEvent }: ScrollEvent) => {
    const finished = motion.current
    if (finished?.phase !== 'released' && finished?.phase !== 'selecting') return
    const x = nativeEvent.contentOffset.x
    const { tabs, pageWidth: width } = settings.current
    const page = pageAt(x, width, tabs.length - 1)
    if (finished.target != null && finished.target !== page) return
    if (finished.phase === 'selecting' && Math.abs(x - page * width) > snapTolerance) return
    motion.current = null
    commit(page)
    setSettledPage(page)
  }, [commit])

  const onScroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { x: offset } } }], {
    useNativeDriver,
  }), [offset])
  const underline = useMemo(() => offset.interpolate<number>({
    inputRange: [0, pageWidth * lastPage], outputRange: [0, lastPage], extrapolate: 'clamp',
  }), [lastPage, offset, pageWidth])
  const pagerProps = useMemo<ScrollViewProps>(() => ({
    horizontal: true,
    pagingEnabled: true,
    // UIKit's full-width paging keeps its own short-drag threshold.
    snapToInterval: Platform.OS === 'android' ? pageWidth : undefined,
    disableIntervalMomentum: true,
    directionalLockEnabled: true,
    nestedScrollEnabled: true,
    scrollEnabled: enabled,
    showsHorizontalScrollIndicator: false,
    scrollsToTop: false,
    bounces: false,
    overScrollMode: 'never',
    contentInsetAdjustmentBehavior: 'never',
    decelerationRate: 'fast',
    scrollEventThrottle: 16,
    removeClippedSubviews: false,
    contentOffset,
    onContentSizeChange,
    onScroll,
    onScrollBeginDrag,
    onScrollEndDrag,
    onMomentumScrollEnd,
  }), [contentOffset, enabled, onContentSizeChange, onMomentumScrollEnd, onScroll, onScrollBeginDrag, onScrollEndDrag, pageWidth])

  return { underline, select, pagerRef, pagerProps, settledPage }
}
