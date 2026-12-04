import type { Article } from './api'

export function isArticleSocialSource(article: Pick<Article, 'url' | 'source' | 'userUrlKey'>) {
  return [article.url, article.source, article.userUrlKey].some((url) => {
    if (!url) return false
    const source = url.trim()
    return /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:x\.com|twitter\.com|fxtwitter\.com|xcancel\.com)(?:[/?#]|$)/i.test(source)
      || /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/(?:s\/)?[a-z][a-z0-9_]{4,31}(?:\/\d+)?(?:[?#]|$)/i.test(source)
  })
}
