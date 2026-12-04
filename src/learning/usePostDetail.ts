import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { Platform } from 'react-native'
import { ApiError, api, type Article, type Detail } from '../lib/api'
import type { ReadingStore } from './reading-types'
import { isOfflineReadingSupported, openReadingStore } from './store'

type PostScope = { id: number; viewerId?: number; recommId?: string }
type DetailState = { scope: PostScope; value?: Detail; error: unknown; loading: boolean; fromCache: boolean }

const activeCacheWrites = new Map<string, symbol>()

const remoteArticleId = (id: number) => Number.isSafeInteger(id) && id > 0
const preventsOfflineReading = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404, 410, 451].includes(error.status)

function cachedStore() {
  return isOfflineReadingSupported ? openReadingStore().catch(() => undefined) : Promise.resolve(undefined)
}

async function requestPost(scope: PostScope, signal?: AbortSignal) {
  const result = await api<Detail>('/article/' + scope.id, {
    params: { platform: Platform.OS === 'ios' ? 'ios' : 'web', recommId: scope.recommId },
    signal,
  })
  if (Number(result?.article?.articleId) !== scope.id) throw new ApiError(502, 'Invalid article response')
  return result
}

function storePost(store: ReadingStore | undefined, detail: Detail, viewerId?: number) {
  try {
    if (detail.article.mod === 'pending' || detail.article.mod === 'rejected') {
      store?.removePost(detail.article.articleId, viewerId)
    } else {
      store?.savePost(detail, viewerId)
    }
  } catch {
    // A cache write failure should not discard a valid response.
  }
}

function forgetPost(store: ReadingStore | undefined, scope: PostScope) {
  try {
    store?.removePost(scope.id, scope.viewerId)
  } catch {
    // The current reader still fails closed on explicit server denials.
  }
}

async function requestAndCachePost(scope: PostScope, store: ReadingStore | undefined, signal?: AbortSignal) {
  if (!store) return requestPost(scope, signal)

  // An older feed prefetch can finish after the active reader revalidates the same post.
  const key = `${scope.viewerId ?? 'guest'}:${scope.id}`
  const write = Symbol()
  activeCacheWrites.set(key, write)
  const canWrite = () => !signal?.aborted && activeCacheWrites.get(key) === write
  try {
    const detail = await requestPost(scope, signal)
    if (canWrite()) storePost(store, detail, scope.viewerId)
    return detail
  } catch (error) {
    if (canWrite() && preventsOfflineReading(error)) forgetPost(store, scope)
    throw error
  } finally {
    if (activeCacheWrites.get(key) === write) activeCacheWrites.delete(key)
  }
}

export async function cacheFeedPosts(articles: Article[], viewerId?: number, recommId?: string, signal?: AbortSignal) {
  if (signal?.aborted) return
  const store = await cachedStore()
  if (!store || signal?.aborted) return

  const ids = [...new Set(articles.filter(({ articleId, mod }) =>
    remoteArticleId(articleId) && mod !== 'pending' && mod !== 'rejected').map(({ articleId }) => articleId))]
  const parallelRequests = 3
  let next = 0

  async function download() {
    while (next < ids.length && !signal?.aborted) {
      const scope = { id: ids[next++], viewerId, recommId }
      await requestAndCachePost(scope, store, signal).catch(() => {})
    }
  }

  await Promise.all(Array.from({ length: Math.min(parallelRequests, ids.length) }, download))
}

export function usePostDetail(id: number, viewerId: number | undefined, viewerReady: boolean, recommId?: string) {
  const scope = useMemo<PostScope>(() => ({ id, viewerId, recommId }), [id, viewerId, recommId])
  const [state, setState] = useState<DetailState>()
  const active = useRef<AbortController | null>(null)
  const localOnly = Number.isSafeInteger(id) && id < 0

  const read = useCallback(async (preferCache: boolean) => {
    if ((!localOnly && !remoteArticleId(scope.id)) || (!preferCache && !viewerReady)) return
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setState((previous) => ({
      scope, loading: true, error: null,
      value: previous?.scope === scope ? previous.value : undefined,
      fromCache: previous?.scope === scope && previous.fromCache,
    }))

    try {
      const store = await cachedStore()
      if (signal.aborted) return
      if (preferCache || localOnly) {
        let value: Detail | null | undefined
        try { value = store?.getPost(scope.id, scope.viewerId) } catch {}
        if (value || localOnly) {
          setState({ scope, value: value ?? undefined, loading: false, error: null, fromCache: !!value })
          return
        }
      }
      if (!viewerReady) return
      try {
        const value = await requestAndCachePost(scope, store, signal)
        if (signal.aborted) return
        setState({ scope, value, loading: false, error: null, fromCache: false })
      } catch (error) {
        if (signal.aborted) return
        const denied = preventsOfflineReading(error)
        setState((previous) => ({
          scope, loading: false, error,
          value: !denied && previous?.scope === scope ? previous.value : undefined,
          fromCache: !denied && previous?.scope === scope && previous.fromCache,
        }))
      }
    } finally {
      if (active.current === controller) active.current = null
    }
  }, [localOnly, scope, viewerReady])

  useEffect(() => {
    void read(true)
    return () => active.current?.abort()
  }, [read])

  const reload = useCallback(() => read(false), [read])
  const setValue = useCallback((next: SetStateAction<Detail | undefined>) => {
    setState((previous) => previous?.scope === scope ? {
      ...previous,
      value: typeof next === 'function' ? next(previous.value) : next,
    } : previous)
  }, [scope])

  const visible = state?.scope === scope ? state : undefined
  return {
    value: visible?.value, error: visible?.error ?? null, loading: visible?.loading ?? (remoteArticleId(id) || localOnly),
    fromCache: visible?.fromCache ?? false, localOnly, reload, setValue,
  }
}
