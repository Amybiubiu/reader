import { createContext, useCallback, useContext, useEffect, useRef, useState, type Dispatch, type PropsWithChildren, type SetStateAction } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import type { VocabularySentence, VocabularyTerm } from '../learning/reading-types'
import { NativeSentenceTranslation } from './NativeArticleText'
import { VocabularySentenceText } from './VocabularySentenceText'
import { ReedGlyph } from './ReedGlyph'
import { Text } from './ui'

export type ArticleVocabularyRequest = {
  word?: string
  sentence: string
  translation?: string
  translationText?: string
  terms: VocabularyTerm[]
  savedContexts: VocabularySentence[]
  meaning: string
  collected: boolean
  onSetCollected: (collected: boolean, meaning: string) => void
}

type VocabularySheetState = [ArticleVocabularyRequest | undefined, Dispatch<SetStateAction<ArticleVocabularyRequest | undefined>>]
const VocabularySheet = createContext<VocabularySheetState>([undefined, () => {}])

export function VocabularySheetProvider({ children }: PropsWithChildren) {
  const value = useState<ArticleVocabularyRequest>()
  return <VocabularySheet.Provider value={value}>{children}</VocabularySheet.Provider>
}

export function useVocabularySheet() {
  return useContext(VocabularySheet)
}

export function VocabularyTranslationAttempt({ text, onFinished }: { text: string; onFinished: (translation?: string) => void }) {
  const callback = useRef(onFinished)
  callback.current = onFinished
  const finished = useRef(false)
  const finish = useCallback((translation?: string) => {
    if (finished.current) return
    finished.current = true
    callback.current(translation?.trim() || undefined)
  }, [])

  useEffect(() => {
    const timeout = setTimeout(finish, 2000)
    return () => clearTimeout(timeout)
  }, [finish])

  return NativeSentenceTranslation && <NativeSentenceTranslation request={{ text }} style={styles.translationTask}
    onTranslationResult={({ nativeEvent }) => finish(nativeEvent.translation)} />
}

export function ArticleVocabularyDialog({ word, sentence, translation, terms, savedContexts, meaning, collected,
  lookupPending, failed, onClose, onToggleCollection }: Omit<ArticleVocabularyRequest, 'onSetCollected' | 'translationText'> & {
  lookupPending: boolean
  failed: boolean
  onClose: () => void
  onToggleCollection: () => void
}) {
  const { t } = useI18n()
  const { dark } = usePalette()
  const background = dark ? '#161616' : '#fff'
  const ink = dark ? '#fff' : '#111'
  const secondary = dark ? '#b8b8b8' : '#595959'
  const separator = dark ? '#434343' : '#d9d9d9'
  const raised = dark ? '#303030' : '#f2f2f2'
  const loading = t('正在查询…', 'Looking up…')
  const collectionAction = collected ? t('从生词本移除', 'Remove from Vocabulary') : t('添加到生词本', 'Add to Vocabulary')

  return <SafeAreaView testID="offline-word-dialog" accessibilityViewIsModal edges={['bottom', 'left', 'right']}
    style={[styles.sheet, { backgroundColor: background }]}>
    <View style={styles.toolbar}>
      <Text style={[styles.toolbarTitle, { color: secondary }]}>{t('查询', 'Look Up')}</Text>
      <Pressable testID="offline-word-close" accessibilityRole="button" accessibilityLabel={t('关闭', 'Close')}
        onPress={onClose} style={({ pressed }) => [styles.close, { backgroundColor: raised }, pressed && styles.pressed]}>
        <ReedGlyph name="close" size={18} color={ink} />
      </Pressable>
    </View>
    <ScrollView style={styles.content} contentContainerStyle={styles.details} bounces={false}>
      {!!word && <Text accessibilityRole="header" accessibilityLanguage={/^[a-z]/i.test(word) ? 'en' : undefined}
        style={[styles.word, { color: ink }]}>{word}</Text>}
      {!!word && <Text testID="offline-word-definition"
        accessibilityLanguage={/\p{Script=Han}/u.test(meaning) ? 'zh-CN' : undefined}
        style={[styles.definition, { color: meaning ? ink : secondary }]}>
        {meaning || (lookupPending ? loading : t('暂无释义', 'No definition available'))}
      </Text>}
      <Text style={[styles.contextTitle, { color: secondary }]}>{t('原文上下文', 'Original context')}</Text>
      <Text testID="offline-word-context" style={[styles.context, { color: ink, backgroundColor: raised }]}>
        <VocabularySentenceText text={sentence} terms={terms} />
      </Text>
      {(!!translation || (!word && lookupPending)) && <>
        <Text style={[styles.contextTitle, { color: secondary }]}>{t('整句翻译', 'Sentence translation')}</Text>
        <Text testID="offline-sentence-translation" style={[styles.context, { color: translation ? ink : secondary, backgroundColor: raised }]}>
          {translation || loading}
        </Text>
      </>}
      {!!savedContexts.length && <>
        <Text style={[styles.contextTitle, { color: secondary }]}>{t('已收藏的例句', 'Saved examples')}</Text>
        {savedContexts.map((entry) => <Text key={entry.id} style={[styles.context, { color: ink, backgroundColor: raised }]}>
          <VocabularySentenceText text={entry.text} terms={entry.terms} />
        </Text>)}
      </>}
    </ScrollView>
    <View style={[styles.footer, { borderColor: separator }]}>
      {failed && <Text accessibilityRole="alert" style={{ color: ink }}>
        {collected ? t('无法移除收藏，请重试', 'Couldn’t remove this entry. Try again.')
          : t('无法添加到生词本，请重试', 'Couldn’t add to Vocabulary. Try again.')}
      </Text>}
      <Pressable testID={collected ? 'offline-word-remove' : 'offline-word-add'} accessibilityRole="button" onPress={onToggleCollection}
        style={({ pressed }) => [styles.action, { backgroundColor: raised }, pressed && styles.pressed]}>
        <Text style={[styles.actionLabel, { color: ink }]}>{collectionAction}</Text>
      </Pressable>
    </View>
  </SafeAreaView>
}

const styles = StyleSheet.create({
  sheet: { flex: 1, width: '100%', maxWidth: 580, alignSelf: 'center' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
  toolbarTitle: { fontSize: 15, fontWeight: '600' },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  content: { flex: 1 },
  details: { gap: 12, paddingHorizontal: 24, paddingTop: 7, paddingBottom: 24 },
  word: { fontSize: 34, fontWeight: '700' },
  definition: { fontSize: 18, lineHeight: 28 },
  contextTitle: { fontSize: 13, fontWeight: '600' },
  context: { fontSize: 16, lineHeight: 25, padding: 12, borderRadius: 12 },
  translationTask: { position: 'absolute', width: 1, height: 1 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 24, paddingVertical: 14, gap: 8 },
  action: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 12,
    alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  actionLabel: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.66 },
})
