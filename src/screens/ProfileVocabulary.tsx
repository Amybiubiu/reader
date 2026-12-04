import { randomUUID } from 'expo-crypto'
import { router, useFocusEffect } from 'expo-router'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Animated, Easing, FlatList, PanResponder, Platform, Pressable, StyleSheet, View, type ListRenderItem } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReduceMotion } from '../components/AnchoredMenu'
import { Button, Text } from '../components/ui'
import type { VocabularySentence } from '../learning/reading-types'
import { completeSavedWord, vocabularySourcePrefix } from '../learning/vocabulary-context'
import { VocabularySentenceText } from '../components/VocabularySentenceText'
import { articleIdForReadingId, chineseDefinitionForWord } from '../learning/post-reading'
import { openReadingStore } from '../learning/store'
import { useI18n } from '../lib/i18n'
import { readingTextStyle, useReadingSerifFonts, type ReadingSerifFonts } from '../lib/reading-preferences'
import { usePalette } from '../lib/state'
import { AccountEmpty, AccountLoading, AccountRetry } from './AccountListStates'

type VocabularyState = { words: VocabularySentence[]; loading: boolean; error: boolean }
const initialState: VocabularyState = { words: [], loading: true, error: false }
const deleteWidth = 88
const han = /\p{Script=Han}/u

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

const ProfileVocabularyRow = memo(function ProfileVocabularyRow({ entry, remove, revealed, setRevealed, reduceMotion, latin, chinese }: {
  entry: VocabularySentence
  remove: (id: string) => void
  revealed: boolean
  setRevealed: (id?: string) => void
  reduceMotion: boolean
} & ReadingSerifFonts) {
  const p = usePalette()
  const { t } = useI18n()
  const articleId = articleIdForReadingId(entry.articleId)
  const anchor = vocabularySourcePrefix(entry.text)
  const terms = entry.terms.map((term) => completeSavedWord(entry.text, term))
  const headwords = [...new Set(terms.filter(({ kind }) => kind !== 'passage').map(({ text }) => text))]
  const definitions = terms.flatMap((term, index) => {
    const savedMeaning = term.meaning.trim()
    if (term.kind === 'passage' && !savedMeaning) return []
    const meaning = term.text === entry.terms[index].text && savedMeaning
      ? savedMeaning : chineseDefinitionForWord(articleId, term.text) || savedMeaning
    return [{ ...term, meaning: meaning || t('暂无释义', 'No definition available') }]
  })
  const example = headwords.length ? entry.text.replace(/[\r\n\u2028]/g, ' ') : entry.text
  const sentenceFont = readingTextStyle('serif', han.test(entry.text) ? 'zh-CN' : 'en', { latin, chinese })
  const underlineColor = Platform.select({ android: p.foreground, default: p.dark ? '#ff6b62' : '#df302b' })
  const [offset] = useState(() => new Animated.Value(revealed ? -deleteWidth : 0))
  const removeLabel = t('删除这个句子', 'Delete this sentence')

  const settle = useCallback((open: boolean) => {
    const target = open ? -deleteWidth : 0
    if (reduceMotion) offset.setValue(target)
    else Animated.timing(offset, { toValue: target, duration: 160, easing: Easing.out(Easing.quad),
      useNativeDriver: true, isInteraction: false }).start()
  }, [offset, reduceMotion])

  useEffect(() => {
    settle(revealed)
    return () => offset.stopAnimation()
  }, [offset, revealed, settle])

  const deleteRow = useCallback(() => {
    if (revealed) setRevealed(undefined)
    else settle(false)
    remove(entry.id)
  }, [entry.id, remove, revealed, setRevealed, settle])

  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
      (dx < -12 || (revealed && dx > 12)) && Math.abs(dx) > Math.abs(dy) * 1.45,
    onPanResponderGrant: () => offset.stopAnimation(),
    onPanResponderMove: (_, { dx }) => {
      const distance = (revealed ? deleteWidth : 0) - dx
      offset.setValue(-Math.max(0, Math.min(deleteWidth, distance)))
    },
    onPanResponderRelease: (_, { dx, vx }) => {
      const distance = (revealed ? deleteWidth : 0) - dx
      const open = distance >= deleteWidth / 2 || (!revealed && distance >= 26 && vx < -0.55)
      if (open === revealed) settle(open)
      else setRevealed(open ? entry.id : undefined)
    },
    onPanResponderTerminate: () => settle(revealed),
  }), [entry.id, offset, revealed, setRevealed, settle])

  return <View style={[styles.row, { backgroundColor: p.raised, borderBottomColor: p.tertiary + '50' }]}>
    <Pressable testID={`vocabulary-delete-${entry.character}`} accessibilityRole="button" accessibilityLabel={removeLabel}
      accessibilityElementsHidden={!revealed} importantForAccessibility={revealed ? 'auto' : 'no-hide-descendants'}
      pointerEvents={revealed ? 'auto' : 'none'} onPress={deleteRow}
      style={({ pressed }) => [styles.delete, pressed && styles.pressed]}>
      <Text style={[styles.deleteLabel, { color: p.foreground }]}>{t('删除', 'Delete')}</Text>
    </Pressable>
    <Animated.View {...swipe.panHandlers} style={{ transform: [{ translateX: offset }], backgroundColor: p.background }}>
      <Pressable accessible accessibilityRole={articleId === undefined ? undefined : 'button'}
        accessibilityHint={articleId === undefined ? undefined : t('跳到所选文字的原文出处', 'Go to the selected text in the article')}
        accessibilityActions={[{ name: 'delete', label: removeLabel }]}
        onAccessibilityAction={({ nativeEvent }) => { if (nativeEvent.actionName === 'delete') deleteRow() }}
        testID={`vocabulary-source-${entry.character}`}
        onPress={articleId === undefined && !revealed ? undefined : () => {
          if (revealed) { setRevealed(undefined); return }
          if (articleId === undefined) return
          router.push({ pathname: '/post/[id]', params: {
            id: String(articleId), character: String(entry.character), word: anchor,
            sourceOffsetY: entry.offsetY === undefined ? undefined : String(entry.offsetY), edition: entry.edition,
          } })
        }} style={({ pressed }) => [styles.source, pressed && styles.pressed]}>
        {!!headwords.length && <Text dynamicTypeRamp="headline" style={styles.headword}>{headwords.join(' · ')}</Text>}
        {!!definitions.length && <View style={styles.definitions}>
          {definitions.map((term) => <Text key={`${term.kind ?? 'word'}:${term.start}`} style={[styles.meaning, { color: p.secondary }]}>
            {headwords.length > 1 && term.kind !== 'passage' && <Text style={styles.term}>{term.text}{'  '}</Text>}{term.meaning}
          </Text>)}
        </View>}
        <Text style={[styles.example, sentenceFont]}>
          <VocabularySentenceText text={example} terms={terms} saved underlineColor={underlineColor} />
        </Text>
      </Pressable>
    </Animated.View>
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
  const p = usePalette()
  const { t } = useI18n()
  const { bottom } = useSafeAreaInsets()
  const { words, loading, error, retry, remove } = useProfileVocabulary()
  const [revealed, setRevealed] = useState<string>()
  const reduceMotion = useReduceMotion()
  const hasHan = useMemo(() => words.some(({ text }) => han.test(text)), [words])
  const { latin, chinese } = useReadingSerifFonts(words.length > 0, hasHan)
  const renderRow = useCallback<ListRenderItem<VocabularySentence>>(({ item }) =>
    <ProfileVocabularyRow entry={item} remove={remove} revealed={revealed === item.id} setRevealed={setRevealed}
      reduceMotion={reduceMotion} latin={latin} chinese={chinese} />, [chinese, latin, reduceMotion, remove, revealed])

  return <View style={[styles.page, { backgroundColor: p.background, paddingBottom: bottom }]}>
    <FlatList testID="profile-vocabulary-list" data={words} keyExtractor={(entry) => entry.id} renderItem={renderRow}
      directionalLockEnabled onScrollBeginDrag={() => setRevealed(undefined)}
      contentContainerStyle={[styles.list, !words.length && styles.emptyList]}
      ListEmptyComponent={loading ? <AccountLoading />
        : error ? <AccountRetry compact title={t('生词本加载失败', 'Couldn’t load Vocabulary')} retry={retry} />
        : <ProfileVocabularyEmpty />} />
  </View>
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  list: { alignSelf: 'center', width: '100%', maxWidth: 680, paddingHorizontal: 16, paddingBottom: 24 },
  row: { overflow: 'hidden', borderBottomWidth: 1 },
  source: { minWidth: 0, paddingVertical: 14, gap: 4 },
  headword: { fontSize: 20, lineHeight: 25, fontWeight: '600' },
  definitions: { gap: 3 },
  meaning: { fontSize: 15, lineHeight: 21 },
  example: { fontSize: 16, lineHeight: 22 },
  term: { fontWeight: '600' },
  delete: { position: 'absolute', right: 0, top: 0, bottom: 0, width: deleteWidth, paddingHorizontal: 8,
    alignItems: 'center', justifyContent: 'center' },
  deleteLabel: { textAlign: 'center', fontSize: 14, fontWeight: '600' },
  emptyList: { flexGrow: 1, justifyContent: 'center' },
  empty: { alignItems: 'center', paddingBottom: 36 },
  emptyText: { paddingTop: 12, paddingBottom: 16 },
  pressed: { opacity: 0.65 },
})
