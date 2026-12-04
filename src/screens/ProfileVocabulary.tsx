import { randomUUID } from 'expo-crypto'
import { router, useFocusEffect } from 'expo-router'
import { memo, useCallback, useRef, useState } from 'react'
import { Alert, FlatList, Pressable, StyleSheet, View, type ListRenderItem } from 'react-native'
import { Button, Icon, Page, Text } from '../components/ui'
import type { VocabularySentence } from '../learning/reading-types'
import { vocabularySourcePrefix } from '../learning/vocabulary-context'
import { VocabularySentenceText } from '../components/VocabularySentenceText'
import { articleIdForReadingId } from '../learning/post-reading'
import { openReadingStore } from '../learning/store'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { AccountEmpty, AccountLoading, AccountRetry } from './AccountListStates'

type VocabularyState = { words: VocabularySentence[]; loading: boolean; error: boolean }
const initialState: VocabularyState = { words: [], loading: true, error: false }

function useProfileVocabulary() {
  const { t } = useI18n()
  const [state, setState] = useState(initialState)
  const request = useRef(0)
  const retry = useCallback(() => {
    const revision = ++request.current
    setState((current) => ({ ...current, loading: true, error: false }))
    void openReadingStore().then((store) => {
      if (request.current === revision) setState({ words: store.listVocabularySentences(), loading: false, error: false })
    }).catch(() => {
      if (request.current === revision) setState((current) => ({ ...current, loading: false, error: true }))
    })
  }, [])

  useFocusEffect(useCallback(() => {
    retry()
    return () => { request.current += 1 }
  }, [retry]))

  const remove = useCallback((id: string) => {
    void openReadingStore().then((store) => {
      store.deleteVocabularySentences(randomUUID(), [id])
      setState((current) => ({ ...current, words: current.words.filter((entry) => entry.id !== id) }))
    }).catch(() => Alert.alert(t('删除失败，请重试', 'Couldn’t remove the sentence. Try again.')))
  }, [t])

  return { ...state, retry, remove }
}

const ProfileVocabularyRow = memo(function ProfileVocabularyRow({ entry, remove }: {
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
        {definitions.length > 1 && <Text style={styles.term}>{term.text}{'  '}</Text>}{term.meaning}
      </Text>)}
    </Pressable>
    <Pressable testID={`vocabulary-delete-${entry.character}`} accessibilityRole="button"
      accessibilityLabel={t('移除这个句子', 'Remove this sentence')} onPress={() => remove(entry.id)}
      style={({ pressed }) => [styles.delete, pressed && styles.pressed]}>
      <Icon name="trash-outline" size={18} color={p.secondary} />
    </Pressable>
  </View>
})

function ProfileVocabularyEmpty() {
  const { t } = useI18n()
  return <View style={styles.empty}>
    <AccountEmpty variant="plain" style={styles.emptyText}>
      {t('在文章里选中单词或句子，点「查询」，再点「添加到生词本」。',
        'Select a word or sentence in an article, choose Look Up, then tap Add to Vocabulary.')}
    </AccountEmpty>
    <Button secondary label={t('去阅读', 'Browse articles')}
      onPress={() => router.navigate({ pathname: '/', params: { homeTab: 'today' } })} />
  </View>
}

export function ProfileVocabulary() {
  const { t } = useI18n()
  const { words, loading, error, retry, remove } = useProfileVocabulary()
  const renderRow = useCallback<ListRenderItem<VocabularySentence>>(({ item }) =>
    <ProfileVocabularyRow entry={item} remove={remove} />, [remove])

  return <Page footer>
    <FlatList testID="profile-vocabulary-list" data={words} keyExtractor={(entry) => entry.id} renderItem={renderRow}
      contentContainerStyle={styles.list}
      ListEmptyComponent={loading ? <AccountLoading />
        : error ? <AccountRetry compact title={t('生词本加载失败', 'Couldn’t load Vocabulary')} retry={retry} />
        : <ProfileVocabularyEmpty />} />
  </Page>
}

const styles = StyleSheet.create({
  list: { paddingTop: 8, paddingBottom: 20 },
  row: { flexDirection: 'row', alignItems: 'flex-start', borderBottomWidth: StyleSheet.hairlineWidth,
    marginHorizontal: 20, gap: 8 },
  source: { flex: 1, minWidth: 0, paddingVertical: 16, gap: 6 },
  word: { fontSize: 17, lineHeight: 26, fontWeight: '400' },
  meaning: { fontSize: 14, lineHeight: 21 },
  term: { fontWeight: '600' },
  delete: { width: 44, minHeight: 44, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center' },
  emptyText: { paddingBottom: 16 },
  pressed: { opacity: 0.65 },
})
