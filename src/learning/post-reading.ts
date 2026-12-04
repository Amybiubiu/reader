import type { Article } from '../lib/api'
import { articles } from './articles'

export type PostFeed = 'today' | 'discover' | 'latest' | 'hot'

export type FeedSnapshot = {
  items: Article[]
  filteringPending: boolean
  capturedAt?: number
}

export const vocabularySelectionLimit = 8000

export type PostWordHit = {
  word: string
  character: number
  offsetY: number
  context?: { text: string; character: number }
}

export function isVocabularySelection(text: string) {
  return text.length <= vocabularySelectionLimit && /[\p{L}\p{N}]/u.test(text)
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

export function chineseDefinitionForWord(articleId: number, word: string): string | undefined {
  const articleGlossary = articles[-articleId - 1]?.glossary ?? glossary
  if (Object.hasOwn(articleGlossary, word)) return articleGlossary[word]
  const { entries } = require('../../assets/reed/vocabulary/english-chinese.json') as { entries: Record<string, string> }
  return Object.hasOwn(entries, word) ? entries[word] : undefined
}
