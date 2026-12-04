import { randomUUID } from 'expo-crypto'
import { router } from 'expo-router'
import { memo, useCallback, useEffect, useState } from 'react'
import { Alert, Pressable, StyleSheet, View } from 'react-native'
import { Button, Icon, Text } from '../components/ui'
import type { VocabularyWord } from '../learning/reading-types'
import { articleIdForReadingId } from '../learning/post-reading'
import { openReadingStore } from '../learning/store'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { AccountEmpty } from './AccountListStates'

type VocabularyState = { words: VocabularyWord[]; loading: boolean; error: boolean }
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
      if (listening) setState({ words: store.listWords(), loading: false, error: false })
    }).catch(() => {
      if (listening) setState((current) => ({ ...current, loading: false, error: true }))
    })
    return () => { listening = false }
  }, [active, revision])

  const remove = useCallback((word: string) => {
    void openReadingStore().then((store) => {
      store.deleteWord(randomUUID(), word)
      setState((current) => ({ ...current, words: current.words.filter((entry) => entry.word !== word) }))
    }).catch(() => Alert.alert(t('删除失败，请重试', 'Couldn’t delete the word. Try again.')))
  }, [t])

  return { ...state, retry, remove }
}

export const ProfileVocabularyRow = memo(function ProfileVocabularyRow({ entry, remove }: {
  entry: VocabularyWord
  remove: (word: string) => void
}) {
  const p = usePalette()
  const { t } = useI18n()
  const articleId = articleIdForReadingId(entry.articleId)

  return <View style={[styles.row, { borderColor: p.border }]}>
    <Pressable accessibilityRole="button" accessibilityHint={t('跳到原文中的这个词', 'Go to this word in the article')}
      testID={`vocabulary-source-${entry.word}`}
      disabled={articleId === undefined}
      onPress={() => {
        if (articleId === undefined) return
        router.push({ pathname: '/post/[id]', params: {
          id: String(articleId), paragraph: String(entry.paragraph), character: String(entry.character), word: entry.word,
          sourceOffsetY: entry.sourceOffsetY === undefined ? undefined : String(entry.sourceOffsetY), edition: entry.edition,
        } })
      }}
      style={({ pressed }) => [styles.source, pressed && styles.pressed]}>
      <Text accessibilityLanguage="en" dynamicTypeRamp="headline" style={styles.word}>{entry.word}</Text>
      {!!entry.meaning && <Text style={styles.meaning}>{entry.meaning}</Text>}
      <View style={styles.article}>
        <Icon name="arrow-forward-outline" size={15} color={p.green} />
        <Text accessibilityLanguage="en" style={[styles.articleTitle, { color: p.green }]}>{entry.articleTitle}</Text>
      </View>
    </Pressable>
    <Pressable testID={`vocabulary-delete-${entry.word}`} accessibilityRole="button"
      accessibilityLabel={t(`删除 ${entry.word}`, `Delete ${entry.word}`)} onPress={() => remove(entry.word)}
      style={({ pressed }) => [styles.delete, pressed && styles.pressed]}>
      <Icon name="trash-outline" size={20} color={p.danger} />
    </Pressable>
  </View>
})

export function ProfileVocabularyEmpty() {
  const { t } = useI18n()
  return <View style={styles.empty}>
    <AccountEmpty variant="plain" style={styles.emptyText}>
      {t('长按文章里的单词，就能收藏到生词本。', 'Press and hold a word while reading to save it here.')}
    </AccountEmpty>
    <Button secondary label={t('去阅读', 'Browse articles')}
      onPress={() => router.navigate({ pathname: '/', params: { homeTab: 'today' } })} />
  </View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, gap: 8 },
  source: { flex: 1, minWidth: 0, paddingVertical: 15, gap: 5 },
  word: { fontSize: 19, fontWeight: '600' },
  meaning: { fontSize: 15, lineHeight: 22 },
  article: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  articleTitle: { flexShrink: 1, fontSize: 13, lineHeight: 18 },
  delete: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center' },
  emptyText: { paddingBottom: 16 },
  pressed: { opacity: 0.65 },
})
