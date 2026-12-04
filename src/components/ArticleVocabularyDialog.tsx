import { createContext, useContext, useState, type Dispatch, type PropsWithChildren, type SetStateAction } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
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
  translationSource?: string
  terms: VocabularyTerm[]
  savedContexts: VocabularySentence[]
  meaning: string
  collected: boolean
  onSave: (meaning: string) => void
  onRemove: () => void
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

function SentenceTranslation({ source, ink, secondary, raised }: { source: string; ink: string; secondary: string; raised: string }) {
  const { t } = useI18n()
  const [translation, setTranslation] = useState<string | null>()
  const [attempt, setAttempt] = useState(0)

  return <>
    <Text style={[styles.contextTitle, { color: secondary }]}>{t('整句翻译', 'Sentence translation')}</Text>
    {NativeSentenceTranslation && translation === undefined && <NativeSentenceTranslation key={attempt}
      request={{ text: source }} style={styles.translationTask}
      onTranslationResult={({ nativeEvent }) => setTranslation(nativeEvent.translation || null)} />}
    <Text testID="offline-sentence-translation" accessibilityLiveRegion="polite"
      style={[styles.context, { color: translation ? ink : secondary, backgroundColor: raised }]}>
      {!NativeSentenceTranslation ? t('当前设备不支持在生词本中翻译。', 'Translation in Vocabulary is unavailable on this device.')
        : translation === undefined ? t('正在翻译…', 'Translating…')
        : translation ?? t('暂时无法翻译。请检查系统翻译语言包后重试。', 'Translation unavailable. Check your system language downloads and try again.')}
    </Text>
    {NativeSentenceTranslation && translation === null && <Pressable accessibilityRole="button"
      onPress={() => { setTranslation(undefined); setAttempt((value) => value + 1) }} style={styles.translationRetry}>
      <Text style={[styles.contextTitle, { color: ink }]}>{t('重试翻译', 'Retry translation')}</Text>
    </Pressable>}
  </>
}

export function ArticleVocabularyDialog({ word, sentence, translationSource, terms, savedContexts, meaning, collected, failed, onClose, onSave, onRemove }: ArticleVocabularyRequest & {
  failed: boolean
  onClose: () => void
}) {
  const { t } = useI18n()
  const { dark } = usePalette()
  const [definition, setDefinition] = useState(meaning)
  const background = dark ? '#161616' : '#fff'
  const ink = dark ? '#fff' : '#111'
  const secondary = dark ? '#b8b8b8' : '#595959'
  const separator = dark ? '#434343' : '#d9d9d9'
  const raised = dark ? '#303030' : '#f2f2f2'
  const inputLabel = t('释义', 'Definition')
  const action = collected ? t('移除收藏', 'Remove from Vocabulary') : t('收藏到生词本', 'Save to Vocabulary')

  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.container}>
    <SafeAreaView testID="offline-word-dialog" accessibilityViewIsModal edges={['bottom', 'left', 'right']}
      style={[styles.sheet, { backgroundColor: background }]}>
      <View style={styles.toolbar}>
        <Text style={[styles.toolbarTitle, { color: secondary }]}>{t('查询与收藏', 'Look Up & Save')}</Text>
        <Pressable testID="offline-word-close" accessibilityRole="button" accessibilityLabel={t('关闭', 'Close')}
          onPress={onClose} style={({ pressed }) => [styles.close, { backgroundColor: raised }, pressed && styles.pressed]}>
          <ReedGlyph name="close" size={18} color={ink} />
        </Pressable>
      </View>
      <ScrollView style={styles.content} contentContainerStyle={styles.details} keyboardShouldPersistTaps="handled" bounces={false}>
        {!!word && <Text accessibilityRole="header" accessibilityLanguage={/^[a-z]/i.test(word) ? 'en' : undefined}
          style={[styles.word, { color: ink }]}>{word}</Text>}
        {!!meaning && <Text testID="offline-word-definition" accessibilityLanguage="zh-CN"
          style={[styles.definition, { color: ink }]}>{meaning}</Text>}
        <Text style={[styles.contextTitle, { color: secondary }]}>{t('原文上下文', 'Original context')}</Text>
        <Text testID="offline-word-context" style={[styles.context, { color: ink, backgroundColor: raised }]}>
          <VocabularySentenceText text={sentence} terms={terms} />
        </Text>
        {!!translationSource && <SentenceTranslation key={translationSource} source={translationSource}
          ink={ink} secondary={secondary} raised={raised} />}
        {!!word && !collected && !meaning && <TextInput testID="offline-word-meaning" accessibilityLabel={inputLabel}
          placeholder={t('添加释义（选填）', 'Add a definition (optional)')} placeholderTextColor={secondary}
          value={definition} onChangeText={setDefinition} maxLength={400} multiline
          style={[styles.definitionInput, { borderColor: separator, color: ink }]} />}
        {!!savedContexts.length && <>
          <Text style={[styles.contextTitle, { color: secondary }]}>{t('已收藏的例句', 'Saved examples')}</Text>
          {savedContexts.map((entry) => <Text key={entry.id} style={[styles.context, { color: ink, backgroundColor: raised }]}>
            <VocabularySentenceText text={entry.text} terms={entry.terms} />
          </Text>)}
        </>}
        {failed && <Text accessibilityRole="alert" style={{ color: ink }}>
          {collected ? t('无法移除生词，请重试', 'Couldn’t remove this word. Try again.')
            : t('无法保存生词，请重试', 'Couldn’t save this word. Try again.')}
        </Text>}
      </ScrollView>
      <View style={[styles.footer, { borderColor: separator }]}>
        <Pressable testID={collected ? 'offline-word-remove' : 'offline-word-save'} accessibilityRole="button"
          onPress={collected ? onRemove : () => onSave(definition.trim())}
          style={({ pressed }) => [styles.action, { backgroundColor: collected ? raised : ink }, pressed && styles.pressed]}>
          <Text style={[styles.actionLabel, { color: collected ? ink : background }]}>{action}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  </KeyboardAvoidingView>
}

const styles = StyleSheet.create({
  container: { flex: 1 },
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
  translationRetry: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 12 },
  definitionInput: { minHeight: 64, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 10,
    fontSize: 16, textAlignVertical: 'top' },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 24, paddingVertical: 14 },
  action: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 12,
    alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  actionLabel: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.66 },
})
