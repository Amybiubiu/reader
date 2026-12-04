import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { updateConfirmedActions } from '../learning/article-actions'
import type { PostFeed } from '../learning/post-reading'
import { isOfflineReadingSupported, openReadingStore } from '../learning/store'
import { cardFromArticle, isReadingDenial, offlineFeed, warmForYou, warmToday, withReadingTimeout } from '../learning/offline-library'
import { api, type Article, type FeedResponse } from './api'

export type FeedKind = PostFeed
const size = 20
const initial = { offline: false, items: [] as Article[], page: 0, more: true, hasNewContent: false, filteringPending: false,
  recommId: undefined as string | undefined, cursor: undefined as string | undefined }

export function useFeed(kind: FeedKind, accountId?: number, sessionReady = true) {
  const cachedKind = isOfflineReadingSupported && (kind === 'today' || kind === 'discover') ? kind : null
  const retryOnlineAt = useRef(0)
  const [data, setData] = useState(initial)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const current = useRef(initial)
  const online = useRef(initial)
  const canRequest = useRef(sessionReady)
  canRequest.current = sessionReady
  const nextRound = useRef<typeof initial | null>(null)
  const active = useRef<AbortController | null>(null)
  const changesDuringLoad = useRef<Map<number, Partial<Article>> | null>(null)
  const dismissed = useRef(new Set<number>())

  const load = useCallback(async (reset = false, refresh = false, reconnect = false) => {
    if (!canRequest.current && !cachedKind) return
    if (!reset && (active.current || (!current.current.more && !reconnect))) return
    active.current?.abort()
    if (reset) nextRound.current = null
    const controller = new AbortController()
    active.current = controller
    const localChanges = new Map<number, Partial<Article>>()
    changesDuringLoad.current = localChanges
    const previous = reset ? initial : online.current
    const pageNo = previous.page + 1
    const requestedAt = Date.now()
    setLoading(true)
    setError(null)
    async function readOffline() {
      if (!cachedKind) return false
      const candidates = await offlineFeed(cachedKind, accountId)
      if (controller.signal.aborted) return true
      const readable = new Set(candidates.map(({ articleId }) => articleId))
      const kept = current.current.items.filter((item) => readable.has(item.articleId) && !dismissed.current.has(item.articleId))
      const seen = new Set(kept.map((item) => item.articleId))
      const remaining = candidates.filter((item) => !seen.has(item.articleId) && !dismissed.current.has(item.articleId))
      if (!kept.length && !remaining.length) return false
      const next = { ...initial, page: Math.max(1, current.current.page), offline: true,
        items: [...kept, ...remaining.slice(0, size)], more: remaining.length > size }
      current.current = next
      setData(next)
      return true
    }
    try {
      if (cachedKind && (!canRequest.current || (!reset && !reconnect && current.current.offline && Date.now() < retryOnlineAt.current))) {
        await readOffline()
        return
      }
      const request = <T,>(path: string, params: Parameters<typeof api<T>>[1]) => cachedKind
        ? withReadingTimeout(controller.signal, (signal) => api<T>(path, { ...params, signal }))
        : api<T>(path, { ...params, signal: controller.signal })

      let result: Article[] | FeedResponse
      switch (kind) {
        case 'today':
          result = await request<Article[]>('/article/today', { params: { pageNo, pageSize: size } })
          break
        case 'discover':
          result = await request<FeedResponse>('/rec/feed', { params: { count: size, recommId: previous.recommId, reset: refresh || undefined } })
          break
        case 'latest':
          result = await request<FeedResponse>('/feeds/chronological', { params: { pageNo, pageSize: size, cursor: previous.cursor } })
          break
        case 'hot':
          result = await request<FeedResponse>('/feeds/recommend', { params: { size, recommId: previous.recommId, refresh: pageNo === 1 || undefined } })
          break
      }
      if (controller.signal.aborted) return
      const response: FeedResponse = Array.isArray(result) ? { items: result } : result
      const items = response?.items || []
      const sessionChanged = response?.sessionReset || (kind === 'discover' && previous.recommId && response?.recommId && response.recommId !== previous.recommId)
      if (cachedKind) {
        retryOnlineAt.current = 0
        if (kind === 'today') void warmToday()
        if (kind === 'discover') warmForYou(items)
        if (!items.length && await readOffline()) return
      }
      const previousItems = sessionChanged ? [] : (!reset && current.current.offline ? current.current.items : previous.items)
      const previousIds = new Set(previousItems.map((item) => item.articleId))
      const merged = new Map(previousItems.filter((item) => !dismissed.current.has(item.articleId)).map((item) => [item.articleId, item]))
      for (const item of items) {
        if (!dismissed.current.has(item.articleId)) merged.set(item.articleId, item)
        if (isOfflineReadingSupported) void updateConfirmedActions(accountId, item, requestedAt).catch(() => {})
      }
      for (const [id, changes] of localChanges) {
        const item = merged.get(id)
        if (item) merged.set(id, { ...item, ...changes })
      }
      const next = {
        offline: false,
        items: [...merged.values()],
        page: sessionChanged ? 1 : pageNo,
        more: response?.hasMore ?? (kind === 'hot' ? !!response?.recommId : items.some((item) => !previousIds.has(item.articleId))),
        hasNewContent: false,
        filteringPending: kind === 'latest' && response?.filteringPending === true,
        recommId: kind === 'hot' ? response?.recommId || undefined
          : response?.recommId ?? (sessionChanged ? undefined : previous.recommId),
        cursor: response?.nextCursor,
      }
      if (isOfflineReadingSupported) {
        void openReadingStore().then((store) => {
          if (!controller.signal.aborted) store.saveFeed(kind, accountId, {
            items: next.items.slice(-100).map(cardFromArticle), filteringPending: next.filteringPending, capturedAt: requestedAt,
          })
        }).catch(() => {})
      }
      if (kind === 'discover' && !reset && previous.items.length && sessionChanged) {
        nextRound.current = next
        const waiting = { ...current.current, more: false, hasNewContent: true }
        current.current = waiting
        setData(waiting)
        return
      }
      online.current = next
      current.current = next
      setData(next)
    } catch (cause) {
      if (controller.signal.aborted) return
      if (cachedKind && !isReadingDenial(cause)) {
        retryOnlineAt.current = Date.now() + 30_000
        if (await readOffline().catch(() => false)) return
      }
      if (!controller.signal.aborted) setError(cause)
    } finally {
      if (active.current === controller) {
        active.current = null
        changesDuringLoad.current = null
        setLoading(false)
      }
    }
  }, [accountId, cachedKind, kind])

  useEffect(() => {
    const lifetime = new AbortController()
    dismissed.current.clear()
    nextRound.current = null
    current.current = initial
    online.current = initial
    setData(initial)
    setLoading(true)
    setError(null)
    retryOnlineAt.current = 0
    if (cachedKind) {
      void offlineFeed(cachedKind, accountId).then((items) => {
        if (lifetime.signal.aborted || current.current.page) return
        const next = { ...initial, offline: true, items: items.slice(0, size), page: 1, more: items.length > size }
        current.current = next
        setData(next)
      }).catch(() => {}).finally(() => {
        if (!lifetime.signal.aborted && !active.current) setLoading(false)
      })
    }
    return () => {
      lifetime.abort()
      active.current?.abort()
      active.current = null
    }
  }, [accountId, cachedKind, kind])
  useEffect(() => {
    if (sessionReady) void load(true)
  }, [load, sessionReady])

  useEffect(() => {
    if (!cachedKind || !sessionReady) return
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active' && current.current.offline && !current.current.hasNewContent) void load(false, false, true)
    })
    return () => foreground.remove()
  }, [cachedKind, load, sessionReady])

  const update = useCallback((articleId: number, changes: Partial<Article>) => {
    const pending = changesDuringLoad.current
    if (pending) pending.set(articleId, { ...pending.get(articleId), ...changes })
    const replace = (data: typeof initial) => ({
      ...data, items: data.items.map((item) => item.articleId === articleId ? { ...item, ...changes } : item),
    })
    if (nextRound.current) nextRound.current = replace(nextRound.current)
    online.current = replace(online.current)
    const next = replace(current.current)
    current.current = next
    setData(next)
  }, [])

  const dismiss = useCallback((articleId: number) => {
    dismissed.current.add(articleId)
    const next = { ...current.current, items: current.current.items.filter((item) => item.articleId !== articleId) }
    current.current = next
    setData(next)
    return next.items.length
  }, [])

  const showNewContent = useCallback(() => {
    if (!nextRound.current) return false
    const next = { ...nextRound.current, items: nextRound.current.items.filter((item) => !dismissed.current.has(item.articleId)) }
    nextRound.current = null
    online.current = next
    current.current = next
    setData(next)
    return true
  }, [])

  return { ...data, loading, error, load, update, dismiss, showNewContent }
}
