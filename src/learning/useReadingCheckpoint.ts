import { randomUUID } from 'expo-crypto'
import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import type { ReadingLocation, ReadingProgress, ReadingStore } from './reading-types'

type Position = { location: ReadingLocation; progress: number }

export function useReadingCheckpoint(articleId: string, store: ReadingStore | undefined, initialProgress: ReadingProgress | null, reading = true) {
  const session = useRef<string>(undefined)
  const [failed, setFailed] = useState(false)
  const position = useRef<Position>(undefined)
  const saved = useRef<{ position: Position; elapsedMs: number; updatedAt: number }>(undefined)
  const revision = useRef(0)
  const focused = useRef(false)
  const startedAt = useRef<number | null>(null)
  const elapsed = useRef(0)
  const readingNow = useRef(reading)
  readingNow.current = reading

  const flush = useCallback(() => {
    const current = position.current
    if (!store || !current) return
    const elapsedMs = Math.floor(elapsed.current + (startedAt.current === null ? 0 : performance.now() - startedAt.current))
    if (saved.current?.position === current && saved.current.elapsedMs === elapsedMs) return
    const updatedAt = Math.max(Date.now(), (saved.current?.updatedAt ?? initialProgress?.updatedAt ?? 0) + 1)
    try {
      store.saveCheckpoint({
        articleId, sessionId: session.current ??= randomUUID(), revision: ++revision.current, location: current.location, progress: current.progress,
        elapsedMs, finished: current.progress === 1, updatedAt,
      })
      saved.current = { position: current, elapsedMs, updatedAt }
      setFailed(false)
    } catch {
      // Keep the latest position and cumulative time for the next checkpoint.
      setFailed(true)
    }
  }, [articleId, initialProgress?.updatedAt, store])

  const start = useCallback(() => {
    if (readingNow.current && focused.current && AppState.currentState === 'active' && position.current && startedAt.current === null) {
      startedAt.current = performance.now()
    }
  }, [])

  const pause = useCallback(() => {
    if (startedAt.current !== null) {
      elapsed.current += performance.now() - startedAt.current
      startedAt.current = null
    }
    flush()
  }, [flush])

  useFocusEffect(useCallback(() => {
    if (!store) return
    focused.current = true
    start()
    flush()
    const interval = setInterval(() => {
      if (startedAt.current !== null) flush()
    }, 1000)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        start()
        flush()
      } else pause()
    })
    return () => {
      focused.current = false
      clearInterval(interval)
      subscription.remove()
      pause()
    }
  }, [flush, pause, start, store]))

  useEffect(() => {
    if (reading) start()
    else pause()
  }, [pause, reading, start])

  const record = useCallback((location: ReadingLocation, visibleProgress: number) => {
    const previous = position.current
    const progress = Math.max(previous?.progress ?? initialProgress?.maxProgress ?? 0, visibleProgress)
    if (!previous || previous.location.offsetY !== location.offsetY || previous.location.layoutKey !== location.layoutKey
      || previous.location.paragraph !== location.paragraph || previous.location.fraction !== location.fraction
      || previous.progress !== progress) {
      position.current = { location, progress }
      start()
      if (focused.current) flush()
    }
  }, [flush, initialProgress, start])

  const currentLocation = useCallback(() => position.current?.location ?? initialProgress?.location, [initialProgress])

  return { currentLocation, failed, flush, record }
}
