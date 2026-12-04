import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Animated, Easing, PanResponder } from 'react-native'
import { useReduceMotion } from '../components/AnchoredMenu'

type Stop = 'full' | 'collapsed' | 'minimized'
type SheetState = { stop: Stop; settledStop: Stop; visible: boolean; animating: boolean; dragSource: 'sheet' | 'page' | null }
type Drag = { top: number; distance: number; lastMovedAt: number }
export type ArticlePageDrag = { phase: 'begin' | 'move' | 'end' | 'cancel'; distance: number; velocity: number }
const closed: SheetState = { stop: 'full', settledStop: 'full', visible: false, animating: false, dragSource: null }
export const immersiveAuthorHeight = 42

export function useArticleBrowserSheet(articleId: string, height: number, safeTop: number, safeBottom: number,
  canDrag: boolean, headerBottom: number, scrollOffset: RefObject<number>) {
  const reducedMotion = useReduceMotion()
  const minimizedTop = Math.max(2, height - safeBottom - immersiveAuthorHeight)
  const collapsedTop = Math.min(minimizedTop - 1, Math.max(safeTop + 120, height - Math.max(height * 0.22, 180) - 30))
  const stops = useMemo(() => ({ full: 0, collapsed: collapsedTop, minimized: minimizedTop }), [collapsedTop, minimizedTop])
  const position = useRef(new Animated.Value(0)).current
  const [state, setState] = useState(closed)
  const current = useRef(state)
  const generation = useRef(0)
  const startedInHeader = useRef(false)
  const captureDistance = useRef(0)
  const drag = useRef<Drag | null>(null)

  const update = useCallback((value: SheetState) => {
    current.current = value
    setState(value)
  }, [])

  const invalidateAnimation = useCallback(() => {
    generation.current++
    startedInHeader.current = false
    drag.current = null
    position.stopAnimation()
  }, [position])

  useLayoutEffect(() => {
    invalidateAnimation()
    position.setValue(0)
    update(closed)
    return invalidateAnimation
  }, [articleId, invalidateAnimation, position, update])

  useLayoutEffect(() => {
    const { stop, animating, dragSource } = current.current
    if (animating || dragSource) {
      invalidateAnimation()
      update({ stop, settledStop: stop, visible: stop !== 'full', animating: false, dragSource: null })
    }
    position.setValue(stops[stop])
  }, [invalidateAnimation, position, stops, update])

  const settle = useCallback((stop: Stop, releaseVelocity?: number) => {
    const previous = current.current
    if (previous.stop === stop && !previous.dragSource && !previous.animating) return
    drag.current = null
    const version = ++generation.current
    position.stopAnimation()
    const visible = stop !== 'full' || previous.visible
    if (!visible || reducedMotion) {
      position.setValue(stops[stop])
      update({ stop, settledStop: stop, visible: stop !== 'full', animating: false, dragSource: null })
      return
    }
    update({ ...previous, stop, visible, animating: true, dragSource: null })
    const animation = releaseVelocity === undefined ? Animated.timing(position, {
      toValue: stops[stop], duration: stop === 'full' ? 250 : 285,
      easing: Easing.bezier(0.22, 0.78, 0.25, 1), useNativeDriver: true, isInteraction: false,
    }) : Animated.spring(position, {
      toValue: stops[stop], velocity: releaseVelocity * 1000, mass: 1, stiffness: 360, damping: 36,
      overshootClamping: true, restSpeedThreshold: 5, restDisplacementThreshold: 0.5,
      useNativeDriver: true, isInteraction: false,
    })
    animation.start(({ finished }) => {
      if (generation.current !== version) return
      // The native driver can interrupt an animation as the surface relayouts.
      // A cancelled transition must still release the interaction lock.
      if (!finished) position.setValue(stops[stop])
      update({ stop, settledStop: stop, visible: stop !== 'full', animating: false, dragSource: null })
    })
  }, [position, reducedMotion, stops, update])

  const close = useCallback(() => { settle('full') }, [settle])
  const open = useCallback(() => { settle('collapsed') }, [settle])
  const limitDrag = useCallback((stop: Stop, value: number) => {
    const upper = stop === 'minimized' ? collapsedTop : 0
    const lower = stop === 'full' ? collapsedTop : minimizedTop
    return Math.max(upper, Math.min(lower, value))
  }, [collapsedTop, minimizedTop])

  const pageDrag = useCallback(({ phase, distance, velocity }: ArticlePageDrag) => {
    const active = current.current
    if (phase === 'begin') {
      if (!canDrag || !active.visible || active.stop !== 'collapsed' || active.animating || active.dragSource) return
      const top = Math.max(collapsedTop, Math.min(minimizedTop, collapsedTop + distance))
      drag.current = { top, distance, lastMovedAt: 0 }
      if (!reducedMotion) position.setValue(top)
      update({ ...active, dragSource: 'page' })
      return
    }
    const activeDrag = drag.current
    if (active.dragSource !== 'page' || !activeDrag) return
    if (phase === 'cancel') {
      settle('collapsed', 0)
      return
    }
    const delta = distance - activeDrag.distance
    activeDrag.distance = distance
    // Drop over-travel so the bar follows even the first sample of a reversal.
    const top = Math.max(collapsedTop, Math.min(minimizedTop, activeDrag.top + delta))
    if (top !== activeDrag.top) {
      activeDrag.top = top
      if (!reducedMotion) position.setValue(top)
    }
    if (phase === 'end') {
      const releaseVelocity = Number.isFinite(velocity) ? Math.max(-2, Math.min(2, velocity / 1000)) : 0
      const threshold = Math.min(28, (minimizedTop - collapsedTop) * 0.28)
      const projected = top - collapsedTop + releaseVelocity * 44
      settle(top > collapsedTop && projected > threshold ? 'minimized' : 'collapsed', releaseVelocity)
    }
  }, [canDrag, collapsedTop, minimizedTop, position, reducedMotion, settle, update])

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: ({ nativeEvent: { pageY } }) => {
      startedInHeader.current = pageY >= safeTop && pageY <= headerBottom
      return false
    },
    onMoveShouldSetPanResponderCapture: (_, { dx, dy, numberActiveTouches }) => {
      const active = current.current
      if (!canDrag || active.animating || active.dragSource || numberActiveTouches !== 1 || Math.abs(dy) < Math.max(7, Math.abs(dx) * 1.25)) return false
      // The toolbar can reveal the retained browser. The reading body owns its own
      // scroll and selection gestures, even after an original page has been opened.
      if (active.stop === 'full' && (!startedInHeader.current || dy <= 0 || scrollOffset.current > 2)) return false
      captureDistance.current = dy
      return true
    },
    onPanResponderGrant: ({ nativeEvent }) => {
      const active = current.current
      // PanResponder resets dy on grant. Apply the motion that earned capture before its next sample.
      const top = limitDrag(active.stop, stops[active.stop] + captureDistance.current)
      drag.current = { top, distance: 0, lastMovedAt: nativeEvent.timestamp }
      position.setValue(top)
      update({ ...active, visible: true, dragSource: 'sheet' })
    },
    onPanResponderMove: ({ nativeEvent }, { dy, numberActiveTouches }) => {
      const activeDrag = drag.current
      if (current.current.dragSource !== 'sheet' || !activeDrag || numberActiveTouches !== 1) return
      const delta = dy - activeDrag.distance
      activeDrag.distance = dy
      // Discard over-travel at either end so the panel moves on the first sample of a reversal.
      const top = limitDrag(current.current.stop, activeDrag.top + delta)
      if (top === activeDrag.top) return
      activeDrag.top = top
      if (Math.abs(delta) >= 0.5) activeDrag.lastMovedAt = nativeEvent.timestamp
      position.setValue(top)
    },
    onPanResponderRelease: ({ nativeEvent }, { vy }) => {
      const activeDrag = drag.current
      if (current.current.dragSource !== 'sheet' || !activeDrag) return
      const stop = current.current.stop
      const velocity = Number.isFinite(vy) && nativeEvent.timestamp - activeDrag.lastMovedAt <= 90
        ? Math.max(-2.5, Math.min(2.5, vy)) : 0
      const projected = activeDrag.top - stops[stop] + velocity * 70
      const above = stop === 'minimized' ? 'collapsed' : 'full'
      const below = stop === 'full' ? 'collapsed' : 'minimized'
      const upThreshold = Math.min(42, (stops[stop] - stops[above]) / 2)
      const downThreshold = Math.min(42, (stops[below] - stops[stop]) / 2)
      const target = projected < -upThreshold ? above : projected > downThreshold ? below : stop
      settle(target, velocity)
    },
    onPanResponderTerminate: () => {
      if (current.current.dragSource === 'sheet') settle(current.current.stop, 0)
    },
  }), [canDrag, headerBottom, limitDrag, position, safeTop, scrollOffset, settle, stops, update])

  const headerTranslation = useMemo(() => position.interpolate({
    inputRange: [0, Math.min(collapsedTop, 76)],
    outputRange: [0, -Math.max(0, safeTop + 5 - 26)],
    extrapolate: 'clamp',
  }), [collapsedTop, position, safeTop])
  const { authorStripOpacity, detailOpacity, cornerRadius } = useMemo(() => {
    const travel = minimizedTop - collapsedTop
    // Derive the layouts and the shape of the edge from the same position, including on reversal.
    return {
      authorStripOpacity: position.interpolate({
        inputRange: [collapsedTop + travel * 0.58, collapsedTop + travel * 0.89], outputRange: [0, 1], extrapolate: 'clamp',
      }),
      detailOpacity: position.interpolate({
        inputRange: [collapsedTop + travel * 0.34, collapsedTop + travel * 0.66], outputRange: [1, 0], extrapolate: 'clamp',
      }),
      cornerRadius: position.interpolate({
        inputRange: [0, Math.min(120, collapsedTop), collapsedTop + travel * 0.18, minimizedTop],
        outputRange: [0, 24, 24, 0], extrapolate: 'clamp',
      }),
    }
  }, [collapsedTop, minimizedTop, position])

  return { ...state, position, headerTranslation, authorStripOpacity, detailOpacity, cornerRadius, pan, open, close, pageDrag,
    dragging: state.dragSource !== null, pageDragging: state.dragSource === 'page',
    y: stops[state.stop], collapsedTop, minimizedTop, full: state.stop === 'full' && !state.visible,
    obscuredHeight: height - (state.settledStop === 'minimized' ? minimizedTop : collapsedTop),
    interactive: state.visible && state.stop !== 'full' && !state.animating && state.dragSource === null }
}
