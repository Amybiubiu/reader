import { createContext, useCallback, useContext, useEffect, useRef, useState, type Dispatch, type PropsWithChildren, type SetStateAction } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { useNativeGlass } from '../lib/useNativeGlass'
import type { VocabularySentence, VocabularyTerm } from '../learning/reading-types'
import { NativeSentenceTranslation } from './NativeArticleText'
import { SystemGlassAction } from './NativeMenuButton'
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
  const p = usePalette()
  const glass = useNativeGlass()
  const loading = t('正在查询…', 'Looking up…')
  const closeLabel = t('关闭', 'Close')
  const collectionAction = collected ? t('从生词本移除', 'Remove from Vocabulary') : t('添加到生词本', 'Add to Vocabulary')
  const collectionTestID = collected ? 'offline-word-remove' : 'offline-word-add'
  const sectionTitle = [styles.contextTitle, { color: p.secondary }]

  return <SafeAreaView testID="offline-word-dialog" accessibilityViewIsModal edges={['bottom', 'left', 'right']}
    style={[styles.sheet, !glass && { backgroundColor: p.background }]}>
    <View style={[styles.toolbar, styles.gutter]}>
      <Text accessibilityRole="header" accessibilityLanguage={word && /^[a-z]/i.test(word) ? 'en' : undefined}
        dynamicTypeRamp={word ? 'title2' : 'title3'} style={word ? styles.word : styles.passageTitle}>
        {word || t('查询', 'Look Up')}
      </Text>
      {glass && SystemGlassAction
        ? <SystemGlassAction icon="close" dark={p.dark} ink={p.foreground} buttonLabel={closeLabel}
          buttonTestID="offline-word-close" onGlassPress={onClose} style={styles.close} />
        : <Pressable testID="offline-word-close" accessibilityRole="button" accessibilityLabel={closeLabel}
          onPress={onClose} style={({ pressed }) => [styles.close, { backgroundColor: p.raised }, pressed && styles.pressed]}>
          <ReedGlyph name="close" size={16} color={p.foreground} />
        </Pressable>}
    </View>
    <ScrollView style={styles.content} contentContainerStyle={[styles.details, styles.gutter]}
      contentInsetAdjustmentBehavior="never">
      {!!word && <Text testID="offline-word-definition"
        accessibilityLanguage={/\p{Script=Han}/u.test(meaning) ? 'zh-CN' : undefined}
        style={[styles.definition, { color: meaning ? p.foreground : p.secondary }]}>
        {meaning || t('暂无释义', 'No definition available')}
      </Text>}
      <View style={[styles.section, !!word && [styles.contextDivider, { borderColor: p.border }]]}>
        <Text accessibilityRole="header" style={sectionTitle}>{t('原文上下文', 'Original context')}</Text>
        <Text testID="offline-word-context" style={styles.context}>
          <VocabularySentenceText text={sentence.replace(/\u2028/g, ' ')} terms={terms} />
        </Text>
      </View>
      {(!!translation || (!word && lookupPending)) && <View style={styles.section}>
        <Text accessibilityRole="header" style={sectionTitle}>{t('整句翻译', 'Sentence translation')}</Text>
        <Text testID="offline-sentence-translation" style={[styles.context, !translation && { color: p.secondary }]}>
          {translation || loading}
        </Text>
      </View>}
      {!!savedContexts.length && <View style={styles.section}>
        <Text accessibilityRole="header" style={sectionTitle}>{t('已收藏的例句', 'Saved examples')}</Text>
        {savedContexts.map((entry) => <Text key={entry.id} style={[styles.context, { color: p.secondary }]}>
          <VocabularySentenceText text={entry.text.replace(/\u2028/g, ' ')} terms={entry.terms} />
        </Text>)}
      </View>}
    </ScrollView>
    <View style={[styles.footer, styles.gutter, { borderColor: p.border }]}>
      {failed && <Text accessibilityRole="alert" style={{ color: p.danger }}>
        {collected ? t('无法移除收藏，请重试', 'Couldn’t remove this entry. Try again.')
          : t('无法添加到生词本，请重试', 'Couldn’t add to Vocabulary. Try again.')}
      </Text>}
      {glass && SystemGlassAction
        ? <SystemGlassAction title={collectionAction} dark={p.dark} ink={p.foreground} buttonLabel={collectionAction} alignLeading
          buttonTestID={collectionTestID} onGlassPress={onToggleCollection} style={styles.nativeAction} />
        : <Pressable testID={collectionTestID} accessibilityRole="button" onPress={onToggleCollection}
          style={({ pressed }) => [styles.action, { backgroundColor: p.raised }, pressed && styles.pressed]}>
          <Text style={styles.actionLabel}>{collectionAction}</Text>
        </Pressable>}
    </View>
  </SafeAreaView>
}

const styles = StyleSheet.create({
  sheet: { flex: 1, width: '100%', maxWidth: 580, alignSelf: 'center' },
  gutter: { paddingHorizontal: 24 },
  toolbar: { flexDirection: 'row', alignItems: 'center', paddingTop: 13, paddingBottom: 3, gap: 10 },
  close: { width: 44, height: 44, borderRadius: 22, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  content: { flex: 1 },
  details: { gap: 12, paddingTop: 3, paddingBottom: 14 },
  section: { gap: 5 },
  word: { flex: 1, minWidth: 0, fontSize: 26, fontWeight: '700' },
  passageTitle: { flex: 1, minWidth: 0, fontSize: 21, fontWeight: '600' },
  definition: { fontSize: 15, lineHeight: 22 },
  contextDivider: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  contextTitle: { fontSize: 12, fontWeight: '600' },
  context: { fontSize: 15, lineHeight: 21 },
  translationTask: { position: 'absolute', width: 1, height: 1 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 7, gap: 8 },
  nativeAction: { height: 48 },
  action: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 9, justifyContent: 'center', borderRadius: 22 },
  actionLabel: { fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.66 },
})
