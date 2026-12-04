import type { Article } from '../lib/api'
import { articles } from './articles'

export type PostFeed = 'today' | 'discover' | 'latest' | 'hot'

export type FeedSnapshot = {
  items: Article[]
  filteringPending: boolean
}

export type PostWordHit = {
  word: string
  character: number
  offsetY: number
}

export function normalizeVocabularyWord(word: string) {
  return word.trim().normalize('NFC').toLowerCase().replace(/’/g, "'")
}

export function postReadingId(articleId: number) {
  return articles[-articleId - 1]?.id ?? `post:${articleId}`
}

export function articleIdForReadingId(readingId: string): number | undefined {
  if (readingId.startsWith('post:')) {
    const id = Number(readingId.slice(5))
    return Number.isSafeInteger(id) && id > 0 ? id : undefined
  }
  const legacy = articles.findIndex(({ id }) => id === readingId)
  return legacy < 0 ? undefined : -legacy - 1
}

const glossary = Object.assign(Object.create(null) as Record<string, string>,
  ...articles.map((article) => article.glossary))

export function getPostGlossary(articleId: number): Readonly<Record<string, string>> {
  return articles[-articleId - 1]?.glossary ?? glossary
}
