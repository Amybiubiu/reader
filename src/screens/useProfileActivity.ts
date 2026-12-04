import { reconcileArticleMembership } from '../learning/article-actions'
import { isOfflineReadingSupported, openReadingStore } from '../learning/store'
import { isReadingDenial, withReadingTimeout } from '../learning/offline-library'
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { api, type Article, type Comment } from '../lib/api'

export type ProfileComment = { comment: Comment; replyToArticle?: Article; replyToComment?: Comment }
export type ProfileItem = Article | { article: Article } | ProfileComment

export const profileTabs = [
  { id: 'liked', query: 'agree', zh: '喜欢', en: 'Likes', endpoint: '/myLike' },
  { id: 'posts', query: 'post', zh: '动态', en: 'Activity', endpoint: '/mySubmit' },
  { id: 'saved', query: 'bookmark', zh: '收藏', en: 'Saved', endpoint: '/bookmarks' },
  { id: 'comments', query: 'comment', zh: '评论', en: 'Comments', endpoint: '/myComment' },
] as const
export type ProfileTab = typeof profileTabs[number]

type ActivityPage = {
  rows?: ProfileItem[]
  page: number
  hasMore: boolean
  loading: boolean
  refreshing: boolean
  error?: unknown
  failedReset?: boolean
}
const pageSize = 20
const emptyPage: ActivityPage = { page: 0, hasMore: true, loading: false, refreshing: false }
const pendingPage: ActivityPage = { ...emptyPage, loading: true }
type TabId = ProfileTab['id']
type ActivityScope = { userId?: number; viewerId?: number; own: boolean; folderId?: number }

export function profileItemKey(item: ProfileItem) {
  if ('comment' in item) return 'comment-' + item.comment.commentId
  return 'article-' + ('article' in item ? item.article.articleId : item.articleId)
}

function createActivityStore({ userId, viewerId, own, folderId }: ActivityScope) {
  const pages = new Map<TabId, ActivityPage>()
  const requests = new Map<TabId, { controller: AbortController; previous?: ActivityPage }>()
  const subscribers = new Map<TabId, Set<() => void>>()

  function read(id: TabId) {
    return pages.get(id) ?? (userId ? pendingPage : emptyPage)
  }

  function subscribe(id: TabId, listener: () => void) {
    const listeners = subscribers.get(id) ?? new Set()
    listeners.add(listener)
    subscribers.set(id, listeners)
    return () => {
      listeners.delete(listener)
      if (!listeners.size) subscribers.delete(id)
    }
  }

  function update(id: TabId, value: ActivityPage) {
    pages.set(id, value)
    subscribers.get(id)?.forEach((listener) => listener())
  }

  async function load(target: ProfileTab, reset = false) {
    const { id } = target
    if (!userId || (!reset && requests.has(id))) return
    const running = requests.get(id)
    const previous = running ? running.previous : pages.get(id)
    let current = previous ?? emptyPage
    if (!reset && !current.hasMore) return
    running?.controller.abort()
    const controller = new AbortController()
    requests.set(id, { controller, previous })
    const page = reset ? 1 : current.page + 1
    update(id, { ...current, loading: true, refreshing: reset && !!current.rows?.length, error: undefined, failedReset: undefined })
    const persist = own && viewerId != null && !folderId && (id === 'saved' || id === 'liked') && isOfflineReadingSupported
    const store = persist ? await openReadingStore().catch(() => undefined) : undefined
    const storageKey = 'activity:' + id
    if (controller.signal.aborted) return
    if (store && page === 1 && !current.rows) {
      const rows = store.readOfflineResource<ProfileItem[]>(storageKey, viewerId)
      if (rows?.length) {
        current = { ...current, rows }
        update(id, { ...current, loading: true })
      }
    }
    try {
      const endpoint = id === 'saved' && !own ? '/users/' + userId + '/bookmarks' : target.endpoint
      const requestedAt = Date.now()
      const result = await withReadingTimeout(controller.signal, (signal) => api<ProfileItem[]>(endpoint, {
        params: { pageNo: page, pageSize, folderId, userId: id === 'saved' ? undefined : userId },
        signal,
      }))
      if (controller.signal.aborted) return
      const incoming = Array.isArray(result) ? result : []
      const existing = reset ? [] : current.rows ?? []
      const merged = new Map<string, ProfileItem>()
      for (const item of existing) merged.set(profileItemKey(item), item)
      for (const item of incoming) merged.set(profileItemKey(item), item)
      if (store) {
        store.saveOfflineResource(storageKey, [...merged.values()].slice(0, 100), viewerId)
        const ids = new Set(incoming.flatMap((item) => 'comment' in item ? []
          : [('article' in item ? item.article : item).articleId]))
        void reconcileArticleMembership(viewerId, id === 'liked' ? 'vote' : 'bookmark', ids,
          page === 1 && incoming.length < pageSize, requestedAt).catch(() => {})
      }
      update(id, { rows: [...merged.values()], page, hasMore: incoming.length >= pageSize && merged.size > existing.length,
        loading: false, refreshing: false })
    } catch (error) {
      if (!controller.signal.aborted) {
        if (store && isReadingDenial(error)) {
          store.saveOfflineResource(storageKey, null, viewerId)
          current = emptyPage
        }
        update(id, { ...current, loading: false, refreshing: false, error, failedReset: reset })
      }
    } finally {
      if (requests.get(id)?.controller === controller) requests.delete(id)
    }
  }

  function prepare(target: ProfileTab) {
    if ('endpoint' in target && !pages.has(target.id)) void load(target)
  }

  function cancel() {
    for (const [id, { controller, previous }] of requests) {
      controller.abort()
      if (previous) pages.set(id, previous)
      else pages.delete(id)
    }
    requests.clear()
  }

  return { read, subscribe, load, prepare, cancel }
}

export type ProfileActivityStore = ReturnType<typeof createActivityStore>

export function useProfileActivityStore(userId: number | undefined, viewerId: number | undefined, own: boolean, folderId?: number) {
  // Switching viewers discards the previous viewer's rows and aborts their outstanding requests.
  const store = useMemo(() => createActivityStore({ userId, viewerId, own, folderId }), [folderId, own, userId, viewerId])
  useEffect(() => store.cancel, [store])
  return store
}

export function useProfileActivityPage(store: ProfileActivityStore, tab: ProfileTab, prepare = true) {
  const subscribe = useCallback((listener: () => void) => store.subscribe(tab.id, listener), [store, tab.id])
  const read = useCallback(() => store.read(tab.id), [store, tab.id])
  const page = useSyncExternalStore(subscribe, read, read)
  useEffect(() => {
    if (prepare) store.prepare(tab)
  }, [prepare, store, tab])
  const load = useCallback((reset = false) => store.load(tab, reset), [store, tab])
  const reload = useCallback(() => load(true), [load])
  const resetOnRetry = page.failedReset ?? page.page === 0
  const retry = useCallback(() => load(resetOnRetry), [load, resetOnRetry])
  return { ...page, load, reload, retry, prepare: store.prepare }
}

export function useProfileActivity(userId: number | undefined, viewerId: number | undefined, tab: ProfileTab, own: boolean, folderId?: number) {
  return useProfileActivityPage(useProfileActivityStore(userId, viewerId, own, folderId), tab)
}
