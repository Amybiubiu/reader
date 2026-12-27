import { useSyncExternalStore } from 'react'
import { ApiError, api, type Article, type Detail } from '../lib/api'
import { recordReviewAction } from '../lib/store-review'
import { cardFromArticle, withReadingTimeout } from './offline-library'
import type { OfflineArticleAction, ReadingStore } from './reading-types'
import { isOfflineReadingSupported, openReadingStore } from './store'

type Intent = { kind: 'vote'; value: 'like' | 'none' | 'dislike' } | { kind: 'bookmark'; value: boolean }
type Actions = ReadonlyMap<string, OfflineArticleAction>
const empty: Actions = new Map()
const listeners = new Set<() => void>()
let actions = empty
let session: { viewer: number; controller: AbortController; store: Promise<ReadingStore>; loaded: Promise<void> } | undefined
let foreground = true
let retry: ReturnType<typeof setTimeout> | undefined
let syncing = false
let failures = 0

const key = (id: number, kind: Intent['kind']) => id + ':' + kind
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function announce(next: Actions) {
  actions = next
  listeners.forEach((listener) => listener())
}
function replace(action: OfflineArticleAction | undefined, id: string) {
  const next = new Map(actions)
  if (action) next.set(id, action)
  else next.delete(id)
  announce(next)
}

export function setArticleActionViewer(viewer?: number) {
  if (!isOfflineReadingSupported || session?.viewer === viewer) return
  session?.controller.abort()
  clearTimeout(retry)
  session = undefined
  announce(empty)
  failures = 0
  if (!viewer) return
  const controller = new AbortController()
  const store = openReadingStore()
  const loaded = store.then((db) => {
    if (controller.signal.aborted) return
    announce(new Map(db.getArticleActions(viewer).map((action) => [key(action.article.articleId, action.kind), action])))
  })
  session = { viewer, controller, store, loaded }
  void loaded.then(() => schedule()).catch(() => {})
}

export function setArticleActionForeground(active: boolean) {
  foreground = active
  if (active) {
    failures = 0
    schedule()
  } else clearTimeout(retry)
}

function schedule(delay = 0) {
  clearTimeout(retry)
  if (!foreground || !session || syncing || ![...actions.values()].some((entry) => entry.pending)) return
  retry = setTimeout(() => { void flush() }, delay)
}

export async function queueArticleAction(viewer: number, article: Article, intent: Intent, recommId?: string) {
  const current = session
  if (current?.viewer !== viewer) throw new Error('Reading session changed')
  const db = await current.store
  await current.loaded
  if (session !== current) throw new Error('Reading session changed')
  const action = { ...intent, recommId, pending: true, updatedAt: Date.now(), article: cardFromArticle(article) }
  db.saveArticleAction(viewer, action)
  replace(action, key(article.articleId, intent.kind))
  // Count the user's tap once, never background retries of the offline queue.
  if (intent.kind === 'vote' && intent.value === 'like') recordReviewAction('like', article.articleId)
  schedule()
}

export function useArticleActions(viewer?: number) {
  return useSyncExternalStore(subscribe, () => session?.viewer === viewer ? actions : empty, () => empty)
}

export function applyArticleActions(article: Article, values: Actions): Article {
  const vote = values.get(key(article.articleId, 'vote'))
  const bookmark = values.get(key(article.articleId, 'bookmark'))
  if (vote?.kind !== 'vote' && bookmark?.kind !== 'bookmark') return article
  const liked = vote?.kind === 'vote' ? vote.value === 'like' : article.liked
  return { ...article, liked, disliked: vote?.kind === 'vote' ? vote.value === 'dislike' : article.disliked,
    likeCnt: vote?.kind === 'vote' ? Math.max(0, (article.likeCnt ?? 0) + Number(!!liked) - Number(!!article.liked)) : article.likeCnt,
    bookmarked: bookmark?.kind === 'bookmark' ? bookmark.value : article.bookmarked }
}

export function hasPendingBookmark(articleId: number, values: Actions) {
  return values.get(key(articleId, 'bookmark'))?.pending === true
}

export async function updateConfirmedActions(viewer: number | undefined, article: Article, requestedAt: number) {
  const current = session
  if (viewer == null || current?.viewer !== viewer || !actions.size) return
  const db = await current.store
  await current.loaded
  if (session !== current) return
  for (const kind of ['vote', 'bookmark'] as const) {
    const id = key(article.articleId, kind)
    const saved = actions.get(id)
    const hasServerState = kind === 'vote' ? typeof article.liked === 'boolean' : typeof article.bookmarked === 'boolean'
    if (hasServerState && saved && !saved.pending && saved.updatedAt < requestedAt) {
      const next = kind === 'vote'
        ? { ...saved, kind, article: cardFromArticle(article), value: article.liked ? 'like' : article.disliked ? 'dislike' : 'none' } as const
        : { ...saved, kind, article: cardFromArticle(article), value: !!article.bookmarked } as const
      if (saved.value !== next.value) {
        db.saveArticleAction(viewer, next)
        replace(next, id)
      }
    }
  }
}

export async function reconcileArticleMembership(viewer: number | undefined, kind: Intent['kind'],
  ids: ReadonlySet<number>, complete: boolean, requestedAt: number) {
  const current = session
  if (viewer == null || current?.viewer !== viewer) return
  const db = await current.store
  await current.loaded
  if (session !== current) return
  let next: Map<string, OfflineArticleAction> | undefined
  for (const [id, action] of actions) {
    if (action.kind !== kind || action.pending || action.updatedAt >= requestedAt) continue
    const present = ids.has(action.article.articleId)
    if (!present && !complete) continue
    const local = action.value === true || action.value === 'like'
    if (local === present) continue
    db.removeArticleAction(viewer, action.article.articleId, kind)
    next ??= new Map(actions)
    next.delete(id)
  }
  if (next) announce(next)
}

function matches(article: Article, action: OfflineArticleAction) {
  if (action.kind === 'bookmark') return !!article.bookmarked === action.value
  return (article.liked ? 'like' : article.disliked ? 'dislike' : 'none') === action.value
}

async function send(action: OfflineArticleAction, outer: AbortSignal) {
  const articleId = action.article.articleId
  const read = async () => {
    const detail = await withReadingTimeout(outer, (signal) =>
      api<Detail | null>('/article/' + articleId, { params: { platform: 'ios' }, signal }))
    if (detail?.article?.articleId !== articleId) throw new ApiError(404, 'Article is unavailable')
    return detail.article
  }
  // An existing bookmark may have acquired a folder on another device.
  if (action.kind === 'bookmark' && action.value && matches(await read(), action)) return
  if (outer.aborted) return
  const body = { articleId, recommId: action.recommId }
  const result = await withReadingTimeout(outer, (signal) => action.kind === 'bookmark'
    ? api('/bookmarks/' + articleId, { method: action.value ? 'PUT' : 'DELETE', body: action.value ? { folderIds: [], ...body } : undefined, signal })
    : api(action.value === 'none' ? '/cancel' : '/' + action.value, { method: 'POST', body, signal }))
  // The existing endpoints can return false when a previous attempt already applied the intent.
  if (result !== true && !matches(await read(), action)) throw new Error('Article action was not confirmed')
}

async function flush() {
  const current = session
  if (!current || syncing || !foreground) return
  syncing = true
  let delay = 0
  try {
    const db = await current.store
    const pending = [...actions.entries()].filter(([, action]) => action.pending).sort(([, a], [, b]) => a.updatedAt - b.updatedAt)
    for (const [id, action] of pending.slice(0, 4)) {
      if (session !== current || !foreground) break
      if (actions.get(id) !== action) continue
      try {
        await send(action, current.controller.signal)
      } catch (error) {
        if (session !== current) break
        if (error instanceof ApiError && [403, 404, 410, 451].includes(error.status)) {
          if (actions.get(id) === action) {
            db.removeArticleAction(current.viewer, action.article.articleId, action.kind)
            replace(undefined, id)
          }
          continue
        }
        delay = Math.min(60_000, 2500 * 2 ** failures++)
        break
      }
      if (session !== current || actions.get(id) !== action) continue
      const confirmed = { ...action, pending: false, updatedAt: Date.now() }
      db.saveArticleAction(current.viewer, confirmed)
      replace(confirmed, id)
      failures = 0
    }
  } catch {
    delay = 30_000
  } finally {
    syncing = false
    schedule(delay || 400)
  }
}
