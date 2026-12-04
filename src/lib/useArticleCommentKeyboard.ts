import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Animated, Easing, Keyboard, Platform, type KeyboardEvent } from 'react-native'

const idle = { overlap: 0, positioned: false, dismissing: false }
const keyboardEasing = {
  keyboard: Easing.bezier(0.25, 0.1, 0.25, 1),
  easeInEaseOut: Easing.bezier(0.42, 0, 0.58, 1),
  easeIn: Easing.bezier(0.42, 0, 1, 1),
  easeOut: Easing.bezier(0, 0, 0.58, 1),
  linear: Easing.linear,
}

export function useArticleCommentKeyboard({ height, width, bottom, nativeDock, reduced, focusEditor, blurEditor, isEditorFocused, onClose }: {
  height: number
  width: number
  bottom: number
  nativeDock: boolean
  reduced: boolean
  focusEditor: () => void
  blurEditor: () => void
  isEditorFocused: () => boolean
  onClose: () => void
}) {
  const [translateY] = useState(() => new Animated.Value(0))
  const [visibility] = useState(() => new Animated.Value(0))
  const [placement, setPlacement] = useState(idle)
  const open = useRef(false)
  const tracking = useRef(false)
  const ending = useRef(false)
  const overlap = useRef(0)
  const focusFrame = useRef<number | undefined>(undefined)
  const requestedFocus = useRef(false)
  const revealed = useRef(false)
  const revealTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const settings = useRef({ height, width, bottom, nativeDock, reduced, focusEditor, blurEditor, isEditorFocused, onClose })
  settings.current = { height, width, bottom, nativeDock, reduced, focusEditor, blurEditor, isEditorFocused, onClose }

  const move = useCallback((value: Animated.Value, toValue: number, event?: KeyboardEvent, completion?: () => void) => {
    const duration = event?.duration ?? 160
    if (settings.current.reduced || !duration) {
      value.setValue(toValue)
      completion?.()
      return
    }
    Animated.timing(value, {
      toValue, duration, easing: event ? keyboardEasing[event.easing] : Easing.out(Easing.cubic),
      useNativeDriver: true, isInteraction: false,
    }).start(({ finished }) => { if (finished) completion?.() })
  }, [])

  const begin = useCallback(() => {
    if (open.current) return false
    open.current = true
    tracking.current = false
    ending.current = false
    requestedFocus.current = false
    revealed.current = false
    overlap.current = 0
    translateY.setValue(0)
    visibility.setValue(0)
    setPlacement(idle)
    return true
  }, [translateY, visibility])

  const onEditorLayout = useCallback(() => {
    if (!open.current || ending.current || requestedFocus.current) return
    requestedFocus.current = true
    // Mount the editor at its native dock before requesting its first-responder transition.
    focusFrame.current = requestAnimationFrame(() => {
      focusFrame.current = undefined
      if (open.current && !ending.current) settings.current.focusEditor()
    })
  }, [])

  const reveal = useCallback((event?: KeyboardEvent) => {
    clearTimeout(revealTimer.current)
    if (!open.current || ending.current || revealed.current) return
    revealed.current = true
    move(visibility, 1, event)
  }, [move, visibility])

  const onEditorFocus = useCallback(() => {
    if (!open.current || ending.current || revealed.current) return
    // A hardware keyboard or browser can focus the editor without a software-keyboard notification.
    const showWithoutKeyboard = () => {
      if (!open.current || ending.current || revealed.current) return
      reveal()
      setPlacement({ overlap: 0, positioned: true, dismissing: false })
    }
    if (Platform.OS === 'ios') revealTimer.current = setTimeout(showWithoutKeyboard, 90)
    else showWithoutKeyboard()
  }, [reveal])

  const stopPendingWork = useCallback(() => {
    if (focusFrame.current !== undefined) cancelAnimationFrame(focusFrame.current)
    focusFrame.current = undefined
    clearTimeout(revealTimer.current)
    clearTimeout(closeTimer.current)
  }, [])

  const finish = useCallback(() => {
    if (!open.current) return
    open.current = false
    stopPendingWork()
    setPlacement(idle)
    settings.current.onClose()
  }, [stopPendingWork])

  const close = useCallback(() => {
    if (!open.current || ending.current) return
    ending.current = true
    stopPendingWork()
    const keyboardIsVisible = tracking.current || (settings.current.isEditorFocused() && Keyboard.isVisible())
    if (keyboardIsVisible) closeTimer.current = setTimeout(finish, 600)
    settings.current.blurEditor()
    move(visibility, 0, undefined, keyboardIsVisible ? undefined : finish)
  }, [finish, move, stopPendingWork, visibility])

  const leave = useCallback(() => {
    if (!open.current) return
    ending.current = true
    settings.current.blurEditor()
    finish()
  }, [finish])

  const onEditorBlur = useCallback(() => {
    if (open.current && !ending.current) close()
  }, [close])

  useLayoutEffect(() => {
    const frameChanged = (event: KeyboardEvent) => {
      if (!open.current || ending.current || event.isEventFromThisApp === false) return
      const { screenY, height, width } = event.endCoordinates
      const window = settings.current
      const inset = width >= window.width * 0.75 && screenY + height >= window.height - 1
        ? Math.max(0, window.height - screenY) : 0
      if (!inset || (tracking.current && overlap.current === inset)) return
      tracking.current = true
      overlap.current = inset
      reveal(event)
      if (!window.nativeDock) move(translateY, -Math.max(0, inset - window.bottom), event)
      setPlacement({ overlap: inset, positioned: true, dismissing: false })
    }
    const didShow = (event: KeyboardEvent) => {
      if (!open.current || ending.current || event.isEventFromThisApp === false || tracking.current) return
      reveal(event)
      tracking.current = true
      setPlacement({ overlap: 0, positioned: true, dismissing: false })
    }
    const willHide = (event: KeyboardEvent) => {
      if (!open.current || event.isEventFromThisApp === false) return
      if (!ending.current && (!tracking.current || settings.current.isEditorFocused())) return
      ending.current = true
      move(visibility, 0, event)
      if (!settings.current.nativeDock) move(translateY, 0, event)
      setPlacement((value) => ({ ...value, dismissing: true }))
    }
    const didHide = (event: KeyboardEvent) => {
      if (!open.current || event.isEventFromThisApp === false) return
      if (Platform.OS !== 'ios' || ending.current || (tracking.current && !settings.current.isEditorFocused())) finish()
    }
    const shown = Keyboard.addListener('keyboardDidShow', didShow)
    const hidden = Keyboard.addListener('keyboardDidHide', didHide)
    const ios = Platform.OS === 'ios' ? [
      Keyboard.addListener('keyboardWillShow', frameChanged),
      Keyboard.addListener('keyboardWillChangeFrame', frameChanged),
      Keyboard.addListener('keyboardWillHide', willHide),
    ] : []
    return () => {
      stopPendingWork()
      if (open.current) settings.current.blurEditor()
      shown.remove()
      hidden.remove()
      ios.forEach((subscription) => subscription.remove())
    }
  }, [finish, move, reveal, stopPendingWork, translateY, visibility])

  return { begin, close, leave, onEditorBlur, onEditorFocus, onEditorLayout, placement, visibility, translateY }
}
