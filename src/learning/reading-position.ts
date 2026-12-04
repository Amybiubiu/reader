import type { ReadingLocation } from './reading-types'

export type ParagraphLayout = { y: number; height: number }
type TextLine = { y: number; text: string }

export type SourceWord = { word: string; paragraph: number; character: number }

export function normalizedWord(word: string) {
  return word.normalize('NFC').toLowerCase().replaceAll('’', "'")
}

const wordPattern = /\p{L}[\p{L}\p{M}]*(?:[’'-]\p{L}[\p{L}\p{M}]*)*/gu

export function textParts(text: string) {
  const parts: { text: string; character: number; word?: string }[] = []
  let previous = 0
  for (const { 0: word, index } of text.matchAll(wordPattern)) {
    if (index > previous) parts.push({ text: text.slice(previous, index), character: previous })
    parts.push({ text: word, character: index, word: normalizedWord(word) })
    previous = index + word.length
  }
  if (previous < text.length) parts.push({ text: text.slice(previous), character: previous })
  return parts
}

export function sourceWordFromParams(paragraphs: string[], paragraph?: string, character?: string, word?: string) {
  if (!paragraph || !character || !word || !/^\d+$/.test(paragraph) || !/^\d+$/.test(character)) return undefined
  const paragraphIndex = Number(paragraph)
  const characterIndex = Number(character)
  const text = paragraphs[paragraphIndex]
  if (text == null) return undefined
  const normalized = normalizedWord(word)
  if (!textParts(text).some((part) => part.character === characterIndex && part.word === normalized)) return undefined
  return { word: normalized, paragraph: paragraphIndex, character: characterIndex }
}

export function findSourceLine(text: string, character: number, lines: TextLine[]) {
  let cursor = 0
  let y = 0
  for (const line of lines) {
    const lineText = line.text.trim()
    if (!lineText) continue
    const start = text.indexOf(lineText, cursor)
    if (start < 0) continue
    if (start > character) break
    y = line.y
    cursor = start + lineText.length
    if (character < cursor) break
  }
  return y
}

const unit = (value: number) => Math.max(0, Math.min(1, value))

export function locateReadingPosition(offsetY: number, layoutKey: string, paragraphs: ParagraphLayout[]): ReadingLocation {
  let paragraph = 0
  for (let index = 1; index < paragraphs.length && paragraphs[index].y <= offsetY; index++) paragraph = index
  const start = paragraphs[paragraph].y
  const end = paragraphs[paragraph + 1]?.y ?? start + paragraphs[paragraph].height
  return { offsetY, layoutKey, paragraph, fraction: unit((offsetY - start) / Math.max(1, end - start)) }
}

export function restoreReadingPosition(location: ReadingLocation | undefined, layoutKey: string, paragraphs: ParagraphLayout[]) {
  if (!location || !location.offsetY) return 0
  if (location.layoutKey === layoutKey) return location.offsetY
  const start = paragraphs[location.paragraph]
  if (!start) return 0
  const end = paragraphs[location.paragraph + 1]?.y ?? start.y + start.height
  return start.y + (end - start.y) * location.fraction
}

export function readProgress(offsetY: number, viewportHeight: number, paragraphs: ParagraphLayout[]) {
  const start = paragraphs[0].y
  const last = paragraphs[paragraphs.length - 1]
  return unit((offsetY + viewportHeight - start) / Math.max(1, last.y + last.height - start))
}
