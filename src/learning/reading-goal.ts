import { DomUtils, parseDocument } from 'htmlparser2'

export const dailyArticleGoal = 10
export const dailyWordGoal = 10_000

export type DailyReadingProgress = { articles: number; words: number; checkedIn: boolean }
export const emptyDailyReading: DailyReadingProgress = { articles: 0, words: 0, checkedIn: false }

export function hasMetDailyReadingGoal({ articles, words }: Pick<DailyReadingProgress, 'articles' | 'words'>) {
  return articles >= dailyArticleGoal || words >= dailyWordGoal
}

export function readingDay(timestamp = Date.now()) {
  const date = new Date(timestamp)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-')
}

export function readingWordCount(plain: string | undefined, html: string) {
  const separatedBlocks = /<\/(?:p|div|li|blockquote|h[1-6]|td|th|pre)\s*>|<br\b[^>]*>/gi
  const text = plain || (html ? DomUtils.textContent(parseDocument(html.replace(separatedBlocks, '$& '))) : '')
  if (!text) return 0
  const latinWords = text.match(/[\p{Script=Latin}\p{N}]+(?:['’‑-][\p{Script=Latin}\p{N}]+)*/gu)?.length ?? 0
  const nonLatin = text.replace(/[\p{Script=Latin}\p{N}]/gu, ' ')
  if (typeof Intl.Segmenter !== 'function' || !/\p{L}/u.test(nonLatin)) return latinWords
  let words = latinWords
  for (const part of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(nonLatin)) {
    if (part.isWordLike) words++
  }
  return words
}
