import type { Article } from './api'

const previewLimit = 12
const previewLifetime = 60_000
type ArticlePreview = Pick<Article, 'title' | 'translatedTitleZh' | 'contentLang' | 'source' | 'url'
  | 'userId' | 'username' | 'userName' | 'userAvatar' | 'gmtCreate'>
const previews = new Map<string, { article: ArticlePreview; expiresAt: number }>()
const keyFor = (articleId: number, viewerId?: number | null) => `${viewerId ?? 'guest'}:${articleId}`

export function rememberArticlePreview(article: Article, viewerId?: number | null) {
  const key = keyFor(article.articleId, viewerId)
  previews.delete(key)
  if (article.mod === 'pending' || article.mod === 'rejected') return
  const { title, translatedTitleZh, contentLang, source, url, userId, username, userName, userAvatar, gmtCreate } = article
  previews.set(key, {
    article: { title, translatedTitleZh, contentLang, source, url, userId, username, userName, userAvatar, gmtCreate },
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
