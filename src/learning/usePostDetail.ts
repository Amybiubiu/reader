import { updateConfirmedActions } from './article-actions'
import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { Platform } from 'react-native'
import { ApiError, api, type Detail } from '../lib/api'
import { forgetArticlePreview } from '../lib/article-preview'
import { cacheOfflineImages } from './offline-media'
import { detailImages, isReadingDenial, offlineArticle, withReadingTimeout } from './offline-library'
import type { ReadingStore } from './reading-types'
import { isOfflineReadingSupported, openReadingStore } from './store'

type PostScope = { id: number; viewerId?: number; recommId?: string }
type DetailState = { scope: PostScope; value?: Detail; error: unknown; loading: boolean; fromCache: boolean }

const activeCacheWrites = new Map<string, symbol>()
const cacheKey = (scope: PostScope) => `${scope.viewerId ?? 'guest'}:${scope.id}`

const remoteArticleId = (id: number) => Number.isSafeInteger(id) && id > 0
function cachedStore() {
  return isOfflineReadingSupported ? openReadingStore().catch(() => undefined) : Promise.resolve(undefined)
}

async function requestPost(scope: PostScope, signal?: AbortSignal) {
  const result = await withReadingTimeout(signal, (signal) => api<Detail | null>('/article/' + scope.id, {
    params: { platform: Platform.OS === 'ios' ? 'ios' : 'web', recommId: scope.recommId },
    signal,
  }))
  // This endpoint also returns HTTP 200 with an empty body for a deleted post.
  // Only an explicit absence should suppress a previously cached copy.
  if (result == null || result.article === null) throw new ApiError(404, 'Article not found')
  if (Number(result.article?.articleId) !== scope.id) throw new ApiError(502, 'Invalid article response')
  return result
}

function storePost(store: ReadingStore | undefined, detail: Detail, viewerId?: number) {
  try {
    if (detail.article.mod === 'pending' || detail.article.mod === 'rejected') {
      forgetArticlePreview(detail.article.articleId, viewerId)
      store?.removePost(detail.article.articleId, viewerId)
    } else {
      store?.savePost(detail, viewerId)
      if (store) void cacheOfflineImages(detailImages(detail)).catch(() => {})
    }
  } catch {
    // A cache write failure should not discard a valid response.
  }
}

function forgetPost(store: ReadingStore | undefined, scope: PostScope) {
  forgetArticlePreview(scope.id, scope.viewerId)
  try {
    store?.removePost(scope.id, scope.viewerId)
  } catch {
    // The current reader still fails closed on explicit server denials.
  }
}

async function requestAndCachePost(scope: PostScope, store: ReadingStore | undefined, signal?: AbortSignal) {
  // An older feed prefetch can finish after the active reader revalidates the same post.
  const key = cacheKey(scope)
  const write = Symbol()
  activeCacheWrites.set(key, write)
  const canWrite = () => !signal?.aborted && activeCacheWrites.get(key) === write
  try {
    const requestedAt = Date.now()
    const detail = await requestPost(scope, signal)
    if (canWrite()) {
      storePost(store, detail, scope.viewerId)
      if (store) void updateConfirmedActions(scope.viewerId, detail.article, requestedAt).catch(() => {})
    }
    return detail
  } catch (error) {
    if (canWrite() && isReadingDenial(error)) forgetPost(store, scope)
    throw error
  } finally {
    if (activeCacheWrites.get(key) === write) activeCacheWrites.delete(key)
  }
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
        try {
          const cached = store?.getPost(scope.id, scope.viewerId)
          if (store && cached) value = offlineArticle(store, cached, scope.viewerId)
        } catch {}
        if (value || localOnly) {
          setState({ scope, value: value ?? undefined, loading: false, error: null, fromCache: !!value })
          if (localOnly) return
        }
      }
      if (!viewerReady) {
        setState((previous) => previous?.scope === scope ? { ...previous, loading: false } : previous)
        return
      }
      try {
        const value = await requestAndCachePost(scope, store, signal)
        if (signal.aborted) return
        setState({ scope, value, loading: false, error: null, fromCache: false })
      } catch (error) {
        if (signal.aborted) return
        const denied = isReadingDenial(error)
        setState((previous) => ({
          scope, loading: false, error: !denied && previous?.scope === scope && previous.value ? null : error,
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
  const invalidate = useCallback(async () => {
    active.current?.abort()
    activeCacheWrites.delete(cacheKey(scope))
    forgetPost(await cachedStore(), scope)
    setState({ scope, loading: false, fromCache: false, error: new ApiError(404, 'Article not found') })
  }, [scope])
  const setValue = useCallback((next: SetStateAction<Detail | undefined>) => {
    setState((previous) => previous?.scope === scope ? {
      ...previous,
      value: typeof next === 'function' ? next(previous.value) : next,
    } : previous)
  }, [scope])

  const visible = state?.scope === scope ? state : undefined
  return {
    value: visible?.value, error: visible?.error ?? null, loading: visible?.loading ?? (remoteArticleId(id) || localOnly),
    fromCache: visible?.fromCache ?? false, localOnly, reload, invalidate, setValue,
  }
}
