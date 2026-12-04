import type { Article } from '../lib/api'
import { articles } from './articles'

export type PostFeed = 'today' | 'discover' | 'latest' | 'hot'

export type FeedSnapshot = {
  items: Article[]
  filteringPending: boolean
  capturedAt?: number
}

export const vocabularySelectionLimit = 8000
export const vocabularyContextPadding = 28000
export const savedVocabularyHighlight = '#65d78d52'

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
const supplementaryGlossary: Record<string, string> = {
  meaningfully: 'adv. 有意义地；有实质性地',
  'high-energy': 'adj. 高能量的；精力旺盛的',
}

function englishWordBases(word: string): string[] {
  if (/^[a-z]+'s$/.test(word)) return [word.slice(0, -2)]
  if (!/^[a-z]{4,}$/.test(word)) return []
  if (/ie[sd]$/.test(word)) return [word.slice(0, -3) + 'y', word.slice(0, -1)]
  if (word.endsWith('ing') || word.endsWith('ed')) {
    const stem = word.slice(0, word.endsWith('ing') ? -3 : -2)
    const shortened = /([bdfgklmnprstz])\1$/.test(stem) ? [stem.slice(0, -1)] : []
    return [stem, ...shortened, stem + 'e']
  }
  if (/(?:[sxz]|ch|sh|o)es$/.test(word)) return [word.slice(0, -1), word.slice(0, -2)]
  if (word.endsWith('s') && !word.endsWith('ss')) return [word.slice(0, -1)]
  return []
}

export function chineseDefinitionForWord(articleId: number | undefined, word: string): string | undefined {
  const articleGlossary = articleId === undefined ? glossary : articles[-articleId - 1]?.glossary ?? glossary
  const { entries } = require('../../assets/reed/vocabulary/english-chinese.json') as { entries: Record<string, string> }
  const key = normalizeVocabularyWord(word)
  for (const candidate of [key, ...englishWordBases(key)]) {
    if (Object.hasOwn(articleGlossary, candidate)) return articleGlossary[candidate]
    if (Object.hasOwn(supplementaryGlossary, candidate)) return supplementaryGlossary[candidate]
    if (Object.hasOwn(entries, candidate)) return entries[candidate]
  }
}
