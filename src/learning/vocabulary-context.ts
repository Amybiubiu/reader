import { normalizeVocabularyWord, type PostWordHit } from './post-reading'
import type { VocabularyTerm } from './reading-types'

export type VocabularyContext = { text: string; character: number }

const singleTerm = /^[\p{L}\p{M}\p{N}]+(?:['’‑-][\p{L}\p{M}\p{N}]+)*$/u

export function vocabularyContexts(hit: PostWordHit): VocabularyContext[] {
  const source = hit.context?.text || hit.word
  const origin = hit.context?.character ?? hit.character
  const start = Math.max(0, hit.character - origin)
  const end = start + hit.word.length
  if (start >= source.length || end > source.length) return [{ text: hit.word, character: hit.character }]
  const segments = typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(source), ({ index, segment }) => ({ index, text: segment }))
    : Array.from(source.matchAll(/[^.!?。！？\n]+(?:[.!?。！？]+[”’"']*)?/gu), (match) => ({ index: match.index, text: match[0] }))
  const covered = segments.filter(({ index, text }) => index < end && index + text.length > start)
  return covered.length ? covered.map(({ index, text }) => ({
    text: text.trim(), character: origin + index + text.length - text.trimStart().length,
  })).filter(({ text }) => text.length > 0) : [{ text: hit.word, character: hit.character }]
}

export function vocabularyTerm(hit: PostWordHit, sentence: VocabularyContext): Omit<VocabularyTerm, 'meaning'> | undefined {
  const text = hit.word.trim()
  const start = hit.character - sentence.character
  if (text.length > 80 || !singleTerm.test(text) || start < 0 || sentence.text.slice(start, start + text.length) !== text) return undefined
  return { text, start }
}

export function vocabularyPassage(hit: PostWordHit, sentence: VocabularyContext): VocabularyTerm | undefined {
  const start = Math.max(0, hit.character - sentence.character)
  const end = hit.character - sentence.character + hit.word.length
  const text = sentence.text.slice(start, end)
  return text.trim() ? { text, start, kind: 'passage', meaning: '' } : undefined
}

export function vocabularySentenceId(articleId: string, edition: string, sentence: VocabularyContext) {
  return JSON.stringify([articleId, edition, sentence.character, normalizeVocabularyWord(sentence.text)])
}

export function vocabularySourcePrefix(text: string) {
  return Array.from(text.split(/[\r\n\u2028]/u, 1)[0]).slice(0, 60).join('').trimEnd()
}
