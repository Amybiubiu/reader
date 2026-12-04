import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Article, type FeedResponse } from './api'

export type FeedKind = 'today' | 'discover' | 'latest' | 'hot'
const size = 20
const initial = { items: [] as Article[], page: 0, more: true, hasNewContent: false, filteringPending: false,
  recommId: undefined as string | undefined, cursor: undefined as string | undefined }

export function useFeed(kind: FeedKind, accountId?: number) {
  const [data, setData] = useState(initial)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const current = useRef(initial)
  const nextRound = useRef<typeof initial | null>(null)
  const active = useRef<AbortController | null>(null)
  const changesDuringLoad = useRef<Map<number, Partial<Article>> | null>(null)
  const dismissed = useRef(new Set<number>())

  const load = useCallback(async (reset = false, refresh = false) => {
    if (!reset && (active.current || !current.current.more)) return
    active.current?.abort()
    if (reset) nextRound.current = null
    const controller = new AbortController()
    active.current = controller
    const localChanges = new Map<number, Partial<Article>>()
    changesDuringLoad.current = localChanges
    const previous = reset ? initial : current.current
    const pageNo = previous.page + 1
    setLoading(true)
    setError(null)
    try {
      const signal = controller.signal
      let result: Article[] | FeedResponse
      switch (kind) {
        case 'today':
          result = await api<Article[]>('/article/today', { params: { pageNo, pageSize: size }, signal })
          break
        case 'discover':
          result = await api<FeedResponse>('/rec/feed', { params: { count: size, recommId: previous.recommId, reset: refresh || undefined }, signal })
          break
        case 'latest':
          result = await api<FeedResponse>('/feeds/chronological', { params: { pageNo, pageSize: size, cursor: previous.cursor }, signal })
          break
        case 'hot':
          result = await api<FeedResponse>('/feeds/recommend', { params: { size, recommId: previous.recommId, refresh: pageNo === 1 || undefined }, signal })
          break
      }
      if (controller.signal.aborted) return
      const response: FeedResponse = Array.isArray(result) ? { items: result } : result
      const items = response?.items || []
      const sessionChanged = response?.sessionReset || (kind === 'discover' && previous.recommId && response?.recommId && response.recommId !== previous.recommId)
      const previousItems = sessionChanged ? [] : previous.items
      const previousIds = new Set(previousItems.map((item) => item.articleId))
      const merged = new Map(previousItems.filter((item) => !dismissed.current.has(item.articleId)).map((item) => [item.articleId, item]))
      for (const item of items) {
        if (!dismissed.current.has(item.articleId)) merged.set(item.articleId, item)
      }
      for (const [id, changes] of localChanges) {
        const item = merged.get(id)
        if (item) merged.set(id, { ...item, ...changes })
      }
      const next = {
        items: [...merged.values()],
        page: sessionChanged ? 1 : pageNo,
        more: response?.hasMore ?? (kind === 'hot' ? !!response?.recommId : items.some((item) => !previousIds.has(item.articleId))),
        hasNewContent: false,
        filteringPending: kind === 'latest' && response?.filteringPending === true,
        recommId: kind === 'hot' ? response?.recommId || undefined
          : response?.recommId ?? (sessionChanged ? undefined : previous.recommId),
        cursor: response?.nextCursor,
      }
      if (kind === 'discover' && !reset && previous.items.length && sessionChanged) {
        nextRound.current = next
        const waiting = { ...current.current, more: false, hasNewContent: true }
        current.current = waiting
        setData(waiting)
        return
      }
      current.current = next
      setData(next)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause)
    } finally {
      if (active.current === controller) {
        active.current = null
        changesDuringLoad.current = null
        setLoading(false)
      }
    }
  }, [kind])

  useEffect(() => {
    dismissed.current.clear()
    nextRound.current = null
    current.current = initial
    setData(initial)
    void load(true)
    return () => active.current?.abort()
  }, [load, accountId])

  const update = useCallback((articleId: number, changes: Partial<Article>) => {
    const pending = changesDuringLoad.current
    if (pending) pending.set(articleId, { ...pending.get(articleId), ...changes })
    const replace = (data: typeof initial) => ({
      ...data, items: data.items.map((item) => item.articleId === articleId ? { ...item, ...changes } : item),
    })
    if (nextRound.current) nextRound.current = replace(nextRound.current)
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
    current.current = next
    setData(next)
    return true
  }, [])

  return { ...data, loading, error, load, update, dismiss, showNewContent }
}
