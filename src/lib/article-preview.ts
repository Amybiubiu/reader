import type { Article } from './api'

const previewLimit = 12
const previewLifetime = 60_000
const previewExcerptLimit = 360
type ArticlePreview = Pick<Article, 'source' | 'userId' | 'username' | 'userName' | 'userAvatar' | 'gmtCreate'> & {
  title?: string
  excerpt?: string
}
const previews = new Map<string, { article: ArticlePreview; expiresAt: number }>()
const keyFor = (articleId: number, viewerId?: number | null) => `${viewerId ?? 'guest'}:${articleId}`

export function forgetArticlePreview(articleId: number, viewerId?: number) {
  previews.delete(keyFor(articleId, viewerId))
}

export function rememberArticlePreview(article: Article, viewerId: number | null | undefined,
  { title, excerpt }: Pick<ArticlePreview, 'title' | 'excerpt'>) {
  const key = keyFor(article.articleId, viewerId)
  previews.delete(key)
  if (article.mod === 'pending' || article.mod === 'rejected') return
  const { source, userId, username, userName, userAvatar, avatar, gmtCreate } = article
  previews.set(key, {
    article: { title, excerpt: excerpt?.slice(0, previewExcerptLimit).trimEnd(),
      source, userId, username, userName, userAvatar: userAvatar || avatar, gmtCreate },
    expiresAt: Date.now() + previewLifetime,
  })
  if (previews.size > previewLimit) {
    const oldest = previews.keys().next().value
    if (oldest !== undefined) previews.delete(oldest)
  }
}

export function readArticlePreview(articleId: number, viewerId?: number | null) {
  const key = keyFor(articleId, viewerId)
  const entry = previews.get(key)
  if (entry && entry.expiresAt > Date.now()) return entry.article
  if (entry) previews.delete(key)
}
