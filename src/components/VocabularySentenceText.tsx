import { Platform, Text as NativeText } from 'react-native'
import type { VocabularyTerm } from '../learning/reading-types'
import { Text } from './ui'

export function VocabularySentenceText({ text, terms, saved = false, underlineColor }: {
  text: string
  terms: readonly VocabularyTerm[]
  saved?: boolean
  underlineColor?: string
}) {
  if (underlineColor) {
    const ranges: { start: number; end: number }[] = []
    if (saved && !terms.length) ranges.push({ start: 0, end: text.length })
    for (const term of [...terms].sort((a, b) => a.start - b.start)) {
      const { start } = term
      const end = start + term.text.length
      if (start < 0 || start === end || text.slice(start, end) !== term.text) continue
      const previous = ranges[ranges.length - 1]
      if (previous && start <= previous.end) previous.end = Math.max(previous.end, end)
      else ranges.push({ start, end })
    }
    let cursor = 0
    const parts = ranges.flatMap(({ start, end }) => {
      const unmarked = text.slice(cursor, start)
      cursor = end
      return [unmarked, <NativeText key={start} style={{ textDecorationLine: 'underline', textDecorationColor: underlineColor,
        color: Platform.OS === 'android' ? underlineColor : undefined }}>
        {text.slice(start, end)}
      </NativeText>]
    })
    return <>{parts}{text.slice(cursor)}</>
  }
  let cursor = 0
  const parts = terms.filter((term) => term.kind !== 'passage').sort((a, b) => a.start - b.start).flatMap((term) => {
    const end = term.start + term.text.length
    if (term.start < cursor || text.slice(term.start, end) !== term.text) return []
    const leading = text.slice(cursor, term.start)
    cursor = end
    return [leading, <Text key={term.start} style={{ textDecorationLine: 'underline', fontWeight: '600' }}>{term.text}</Text>]
  })
  return <>{parts}{text.slice(cursor)}</>
}
