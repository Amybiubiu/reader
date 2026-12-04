import type { VocabularyTerm } from '../learning/reading-types'
import { Text } from './ui'

export function VocabularySentenceText({ text, terms }: { text: string; terms: readonly VocabularyTerm[] }) {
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
