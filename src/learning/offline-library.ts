import { DomUtils, parseDocument } from 'htmlparser2'
import { ApiError, origin, publicApi, type Article, type Detail } from '../lib/api'
import { prepareArticleBody } from '../lib/article-body'
import { cacheOfflineImages } from './offline-media'
import { getOfflineDetail, hasOfflineDetail, offlineFeeds, offlineProfiles, type OfflineProfile } from './offline-seed'
import type { ReadingStore } from './reading-types'
import { isOfflineReadingSupported, openReadingStore } from './store'

export function isReadingDenial(error: unknown) {
  return error instanceof ApiError && [401, 403, 404, 410, 451].includes(error.status)
}

export async function withReadingTimeout<T>(signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>, ms = 5000) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal?.aborted) abort()
  else signal?.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, ms)
  try {
    return await work(controller.signal)
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
  }
}

function knownArticleState(store: ReadingStore, viewerId?: number) {
  const state = new Map<number, Article>()
  if (viewerId == null) return state
  const feeds = [store.getFeed('today', viewerId), store.getFeed('discover', viewerId)]
    .sort((a, b) => (a?.capturedAt ?? 0) - (b?.capturedAt ?? 0))
  for (const feed of feeds) for (const article of feed?.items ?? []) state.set(article.articleId, article)
  return state
}

function articleWithViewerState(article: Article, recent?: Article) {
  if (!recent) return article
  return { ...article, liked: article.liked ?? recent.liked, disliked: article.disliked ?? recent.disliked,
    bookmarked: article.bookmarked ?? recent.bookmarked, likeCnt: article.liked != null ? article.likeCnt : recent.likeCnt ?? article.likeCnt }
}

export function offlineArticle(store: ReadingStore, detail: Detail, viewerId?: number) {
  if (viewerId == null || detail.article.liked != null && detail.article.bookmarked != null) return detail
  const article = articleWithViewerState(detail.article, knownArticleState(store, viewerId).get(detail.article.articleId))
  return article === detail.article ? detail : { ...detail, article }
}

function offlineCard(store: ReadingStore, card: Article, known: Map<number, Article>, viewerId?: number) {
  const detail = store.getPost(card.articleId, viewerId)?.article
  if (!detail || !isEnglish(detail) || !(detail.content?.trim() || detail.htmlContent?.trim())) return []
  const state = articleWithViewerState(detail, known.get(card.articleId))
  return [{ ...card, liked: state.liked, disliked: state.disliked, bookmarked: state.bookmarked, likeCnt: state.likeCnt ?? card.likeCnt }]
}

export async function offlineFeed(kind: 'today' | 'discover', viewerId?: number) {
  const store = await openReadingStore()
  const today = store.readOfflineResource<Article[]>('today') ?? []
  const recent = store.readOfflineResource<Article[]>('discover') ?? []
  const candidates = kind === 'today' ? [...today, ...offlineFeeds.today, ...offlineFeeds.discover]
    : [...recent, ...offlineFeeds.discover, ...today]
  const ids = new Set<number>()
  const dismissed = kind === 'discover' && viewerId != null
    ? new Set(store.getArticleActions(viewerId).filter((action) => action.kind === 'vote' && action.value === 'dislike')
      .map((action) => action.article.articleId))
    : undefined
  const unavailableSources = store.getUnavailableOfflineSources(viewerId)
  const states = store.getOfflinePostStates(candidates.map(({ articleId }) => articleId), viewerId)
  const known = knownArticleState(store, viewerId)
  return candidates.flatMap((article) => {
    if (ids.has(article.articleId) || dismissed?.has(article.articleId)) return []
    ids.add(article.articleId)
    if (article.userId && unavailableSources.has(article.userId)) return []
    const state = states.get(article.articleId)
    if (state && !state.readable) return []
    const recent = known.get(article.articleId)
    if (!state && !recent) return [article]
    return [{ ...article, liked: state?.liked ?? recent?.liked, disliked: state?.disliked ?? recent?.disliked,
      bookmarked: state?.bookmarked ?? recent?.bookmarked,
      likeCnt: state?.liked != null ? state.likeCnt ?? article.likeCnt : recent?.likeCnt ?? article.likeCnt }]
  })
}

export async function offlineProfile(id: number, viewerId?: number) {
  if (!isOfflineReadingSupported) return undefined
  const store = await openReadingStore()
  if (store.readOfflineResource<boolean>('blocked:' + id, viewerId)) return undefined
  const profile = store.readOfflineResource<OfflineProfile>('profile:' + id, viewerId)
  if (profile === null) return undefined
  const result = profile ?? store.readOfflineResource<OfflineProfile>('public-profile:' + id) ?? offlineProfiles.get(id)
  const known = knownArticleState(store, viewerId)
  return result && { ...result, submitList: result.submitList?.flatMap((post) => offlineCard(store, post, known, viewerId)) }
}

export function detailImages({ article, user, siteUser }: Detail) {
  const inline = article.contentImageMode === 'inline_article' ? [article.htmlContent, article.translatedContentZh]
    .flatMap((html) => html ? prepareArticleBody(html, article.url || origin, true).images : []) : []
  return [article.mainPicUrl, article.userAvatar, article.avatar, user?.avatar, siteUser?.avatar,
    ...article.imageUrls ?? [], article.firstContentImage?.url, ...inline]
}

function isEnglish(article: Article) {
  return /^en(?:$|[-_])/i.test(article.contentLang ?? '') && !!article.title?.trim()
    && !['pending', 'rejected', 'degraded'].includes(article.mod ?? '')
}

function qualified(article: Article) {
  const body = article.content || (article.htmlContent ? DomUtils.textContent(parseDocument(article.htmlContent)) : '')
  return isEnglish(article) && (body.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g)?.length ?? 0) >= 900
}

const day = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })
let nextPrefetch = 0
let warming: Promise<void> | undefined
let nextDiscoverPrefetch = 0

export function warmForYou(articles: Article[]) {
  if (!isOfflineReadingSupported || Date.now() < nextDiscoverPrefetch) return
  const candidates = articles.filter((article) => isEnglish(article) && !hasOfflineDetail(article.articleId))
  if (!candidates.length) return
  nextDiscoverPrefetch = Date.now() + 60_000
  void warmArticles('discover', candidates.slice(0, 12)).catch(() => {})
}

export function warmToday() {
  if (!isOfflineReadingSupported || Date.now() < nextPrefetch) return Promise.resolve()
  warming ??= warm().then(() => {
    nextPrefetch = Date.now() + 15 * 60_000
  }, () => {
    nextPrefetch = Date.now() + 60_000
  }).finally(() => { warming = undefined })
  return warming
}

async function warm() {
  const store = await openReadingStore()
  const today = day()
  if (store.readOfflineResource<string>('today-day') === today) return
  const read = <T,>(path: string) => withReadingTimeout(undefined, (signal) => publicApi<T>(path, { signal }), 8000)
  const feed = await read<Article[]>('/article/today?pageNo=1&pageSize=40')
  if (!Array.isArray(feed) || !feed.length) return
  const count = await warmArticles('today', feed)
  if (count >= 3) store.saveOfflineResource('today-day', today)
}

async function warmArticles(feed: 'today' | 'discover', rows: Article[]) {
  const store = await openReadingStore()
  const read = <T,>(path: string) => withReadingTimeout(undefined, (signal) => publicApi<T>(path, { signal }), 8000)
  const seen = new Set<number>()
  const completed = new Set<number>()
  const maxNew = feed === 'today' ? 12 : 4
  const limit = feed === 'today' ? 24 : 36

  async function preparePost(card: Article) {
    if (!isEnglish(card)) return undefined
    const bundled = getOfflineDetail(card.articleId)
    if (bundled) return bundled
    const detail = await read<Detail>('/seo/public/posts/' + card.articleId)
    if (detail.article?.articleId !== card.articleId || !qualified(detail.article)
      || !await cacheOfflineImages(detailImages(detail))) return undefined
    const { liked, disliked, bookmarked, ...article } = detail.article
    return { ...detail, article }
  }

  for (const card of rows) {
    if (completed.size >= maxNew) break
    const id = card.userId
    if (!id || seen.has(id) || !isEnglish(card)) continue
    try {
      const snapshot = store.readOfflineResource<OfflineProfile>('public-profile:' + id) ?? offlineProfiles.get(id)
      const profile = snapshot ?? await read<OfflineProfile>('/profile?userId=' + id)
      if (profile.userId !== id || !profile.rss?.length || !(Number(profile.rating ?? profile.initialRating) >= 4)) continue
      const detail = await preparePost(card)
      if (!detail) continue
      if (!snapshot || (snapshot.submitList?.length ?? 0) < 3) {
        const rows = await read<Article[]>('/mySubmit?userId=' + id + '&pageNo=1&pageSize=20')
        const posts: Detail[] = []
        for (const row of rows.filter(isEnglish)) {
          const post = row.articleId === card.articleId ? detail : await preparePost(row).catch(() => undefined)
          if (post) posts.push(post)
          if (posts.length === 3) break
        }
        if (posts.length < 3 || !await cacheOfflineImages([profile.avatar, profile.bgImage])) continue
        for (const post of posts) store.savePublicPost(post)
        store.saveOfflineResource('public-profile:' + id, { ...profile, submitList: posts.map(({ article }) => cardFromArticle(article)) })
      }
      store.savePublicPost(detail)
      seen.add(id)
      completed.add(card.articleId)
      const old = store.readOfflineResource<Article[]>(feed) ?? []
      store.saveOfflineResource(feed, [cardFromArticle(detail.article), ...old.filter((row) => row.articleId !== card.articleId)].slice(0, limit))
    } catch (error) {
      if (!(error instanceof ApiError)) break
    }
  }
  return completed.size
}

export function cardFromArticle(article: Article): Article {
  const { htmlContent, translatedContentZh, ...card } = article
  return { ...card, content: card.content?.slice(0, 420) }
}

