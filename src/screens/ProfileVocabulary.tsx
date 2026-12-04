import { randomUUID } from 'expo-crypto'
import { router } from 'expo-router'
import { memo, useCallback, useEffect, useState } from 'react'
import { Alert, Pressable, StyleSheet, View } from 'react-native'
import { Button, Icon, Text } from '../components/ui'
import type { VocabularySentence } from '../learning/reading-types'
import { vocabularySourcePrefix } from '../learning/vocabulary-context'
import { VocabularySentenceText } from '../components/VocabularySentenceText'
import { articleIdForReadingId } from '../learning/post-reading'
import { openReadingStore } from '../learning/store'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { AccountEmpty } from './AccountListStates'

type VocabularyState = { words: VocabularySentence[]; loading: boolean; error: boolean }
const initialState: VocabularyState = { words: [], loading: true, error: false }

export function useProfileVocabulary(active: boolean) {
  const { t } = useI18n()
  const [state, setState] = useState(initialState)
  const [revision, setRevision] = useState(0)
  const retry = useCallback(() => setRevision((value) => value + 1), [])

  useEffect(() => {
    if (!active) return
    let listening = true
    setState((current) => ({ ...current, loading: true, error: false }))
    void openReadingStore().then((store) => {
      if (listening) setState({ words: store.listVocabularySentences(), loading: false, error: false })
    }).catch(() => {
      if (listening) setState((current) => ({ ...current, loading: false, error: true }))
    })
    return () => { listening = false }
  }, [active, revision])

  const remove = useCallback((id: string) => {
    void openReadingStore().then((store) => {
      store.deleteVocabularySentences(randomUUID(), [id])
      setState((current) => ({ ...current, words: current.words.filter((entry) => entry.id !== id) }))
    }).catch(() => Alert.alert(t('删除失败，请重试', 'Couldn’t delete the word. Try again.')))
  }, [t])

  return { ...state, retry, remove }
}

export const ProfileVocabularyRow = memo(function ProfileVocabularyRow({ entry, remove }: {
  entry: VocabularySentence
  remove: (id: string) => void
}) {
  const p = usePalette()
  const { t } = useI18n()
  const articleId = articleIdForReadingId(entry.articleId)
  const anchor = vocabularySourcePrefix(entry.text)
  const definitions = entry.terms.filter(({ meaning }) => !!meaning)

  return <View style={[styles.row, { borderColor: p.border }]}>
    <Pressable accessibilityRole="button" accessibilityHint={t('跳到所选文字的原文出处', 'Go to the selected text in the article')}
      testID={`vocabulary-source-${entry.character}`}
      disabled={articleId === undefined}
      onPress={() => {
        if (articleId === undefined) return
        router.push({ pathname: '/post/[id]', params: {
          id: String(articleId), character: String(entry.character), word: anchor,
          sourceOffsetY: entry.offsetY === undefined ? undefined : String(entry.offsetY), edition: entry.edition,
        } })
      }}
      style={({ pressed }) => [styles.source, pressed && styles.pressed]}>
      <Text dynamicTypeRamp="headline" style={styles.word}><VocabularySentenceText text={entry.text} terms={entry.terms} /></Text>
      {definitions.map((term) => <Text key={term.start} style={[styles.meaning, { color: p.secondary }]}>
        <Text style={{ fontWeight: '600' }}>{term.text}</Text>{'  '}{term.meaning}
      </Text>)}
      <View style={styles.article}>
        <Icon name="arrow-forward-outline" size={15} color={p.green} />
        <Text accessibilityLanguage="en" style={[styles.articleTitle, { color: p.green }]}>{entry.articleTitle}</Text>
      </View>
    </Pressable>
    <Pressable testID={`vocabulary-delete-${entry.character}`} accessibilityRole="button"
      accessibilityLabel={t('移除这个句子', 'Remove this sentence')} onPress={() => remove(entry.id)}
      style={({ pressed }) => [styles.delete, pressed && styles.pressed]}>
      <Icon name="trash-outline" size={20} color={p.danger} />
    </Pressable>
  </View>
})

export function ProfileVocabularyEmpty() {
  const { t } = useI18n()
  return <View style={styles.empty}>
    <AccountEmpty variant="plain" style={styles.emptyText}>
      {t('在文章里选中单词或句子，再通过「查询与收藏」保存。', 'Select a word or a sentence, then choose Look Up & Save.')}
    </AccountEmpty>
    <Button secondary label={t('去阅读', 'Browse articles')}
      onPress={() => router.navigate({ pathname: '/', params: { homeTab: 'today' } })} />
  </View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, gap: 8 },
  source: { flex: 1, minWidth: 0, paddingVertical: 15, gap: 5 },
  word: { fontSize: 17, lineHeight: 25, fontWeight: '400' },
  meaning: { fontSize: 15, lineHeight: 22 },
  article: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  articleTitle: { flexShrink: 1, fontSize: 13, lineHeight: 18 },
  delete: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center' },
  emptyText: { paddingBottom: 16 },
  pressed: { opacity: 0.65 },
})
