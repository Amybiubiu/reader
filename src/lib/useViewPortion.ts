import { randomUUID } from 'expo-crypto'
import { DomUtils, parseDocument } from 'htmlparser2'
import { useEffect, useMemo, type RefObject } from 'react'
import { AppState, Platform } from 'react-native'
import { api } from './api'
import { createViewPortionTracker } from './view-portion'

// The original iOS container generates one ID per app launch, shared across posts.
let sessionId: string | undefined

export function useViewPortion({ itemId, recommId, focused, section, viewport, offset, title, content, html }: {
  itemId?: number; recommId?: string; focused: boolean
  section?: { y: number; height: number }; viewport: number; offset: RefObject<number>
  title?: string; content?: string; html: string
}) {
  const tracker = useMemo(() => {
    if (!itemId || itemId <= 0) return
    return createViewPortionTracker((sample) => {
      sessionId ??= `home_${Math.floor(Date.now() / 1000)}_${randomUUID().slice(0, 4)}`
      const body = { sessionId, itemId, recommId: recommId || undefined, ...sample, platform: Platform.OS === 'ios' ? 'ios' : 'web' }
      void api('/rec/view-portion', { method: 'POST', body }).catch(() => {})
    })
  }, [itemId, recommId])

  useEffect(() => {
    if (!tracker) return
    if (!section || section.height <= 0 || viewport <= 0) {
      tracker.layout(undefined, offset.current)
      return
    }
    const characters = section.height > viewport ? 0 :
      ((title ?? '') + (content || (html && DomUtils.textContent(parseDocument(html))))).replace(/\s+/g, '').length
    tracker.layout({ top: section.y, height: section.height, viewport, characters }, offset.current)
  }, [tracker, section, viewport, offset, title, content, html])

  useEffect(() => {
    if (!tracker || !focused) return
    const sync = (state: string) => state === 'active' ? tracker.resume() : tracker.pause()
    const subscription = AppState.addEventListener('change', sync)
    sync(AppState.currentState)
    return () => {
      subscription.remove()
      tracker.pause()
    }
  }, [tracker, focused])
  return tracker
}
