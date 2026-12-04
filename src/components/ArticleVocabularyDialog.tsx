import { requireOptionalNativeModule } from 'expo-modules-core'
import { useState } from 'react'
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { useReduceMotion } from './AnchoredMenu'
import { ReedGlyph } from './ReedGlyph'
import { Text } from './ui'

const reader = Platform.OS === 'ios'
  ? requireOptionalNativeModule<{ configureVocabularySheet?: (dark: boolean) => Promise<void> }>('ReedReaderText')
  : null

export function ArticleVocabularyDialog({ word, meaning, collected, failed, onClose, onSave, onRemove }: {
  word: string
  meaning: string
  collected: boolean
  failed: boolean
  onClose: () => void
  onSave: (meaning: string) => void
  onRemove: () => void
}) {
  const { t } = useI18n()
  const { dark } = usePalette()
  const reduceMotion = useReduceMotion()
  const [definition, setDefinition] = useState(meaning)
  const nativeSheet = Platform.OS === 'ios'
  const background = dark ? '#161616' : '#fff'
  const ink = dark ? '#fff' : '#111'
  const secondary = dark ? '#b8b8b8' : '#595959'
  const separator = dark ? '#434343' : '#d9d9d9'
  const raised = dark ? '#303030' : '#f2f2f2'
  const inputLabel = t('释义', 'Definition')
  const action = collected ? t('移除收藏', 'Remove from Vocabulary') : t('收藏', 'Save to Vocabulary')

  return <Modal animationType={reduceMotion ? 'none' : 'slide'} transparent={!nativeSheet}
    presentationStyle={nativeSheet ? 'formSheet' : 'overFullScreen'} allowSwipeDismissal={nativeSheet}
    onShow={() => { void reader?.configureVocabularySheet?.(dark)?.catch(() => {}) }} onRequestClose={onClose}>
    <KeyboardAvoidingView behavior={nativeSheet ? 'padding' : undefined}
      style={[styles.container, !nativeSheet && styles.backdrop]}>
      {!nativeSheet && <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />}
      <SafeAreaView testID="offline-word-dialog" accessibilityViewIsModal edges={['bottom', 'left', 'right']}
        style={[styles.sheet, !nativeSheet && styles.bottomSheet, { backgroundColor: background }]}>
        <View style={styles.toolbar}>
          <Text style={[styles.toolbarTitle, { color: secondary }]}>{t('查词', 'Word Lookup')}</Text>
          <Pressable testID="offline-word-close" accessibilityRole="button" accessibilityLabel={t('关闭', 'Close')}
            onPress={onClose} style={({ pressed }) => [styles.close, { backgroundColor: raised }, pressed && styles.pressed]}>
            <ReedGlyph name="close" size={18} color={ink} />
          </Pressable>
        </View>
        <ScrollView style={nativeSheet ? styles.nativeContent : styles.content} contentContainerStyle={styles.details} keyboardShouldPersistTaps="handled" bounces={false}>
          <Text accessibilityRole="header" accessibilityLanguage={/^[a-z]/i.test(word) ? 'en' : undefined}
            style={[styles.word, { color: ink }]}>{word}</Text>
          {!!meaning && <Text testID="offline-word-definition" accessibilityLanguage="zh-CN"
            style={[styles.definition, { color: ink }]}>{meaning}</Text>}
          {collected && !meaning && <Text style={{ color: secondary }}>{t('暂无中文释义', 'No Chinese definition available')}</Text>}
          {!collected && !meaning && <>
            <Text style={{ color: secondary }}>{t('本地词表暂未收录，可填写释义。', 'This word is missing from the offline dictionary. You can add a definition.')}</Text>
            <TextInput testID="offline-word-meaning" accessibilityLabel={inputLabel} placeholder={inputLabel}
              placeholderTextColor={secondary} value={definition} onChangeText={setDefinition}
              maxLength={400} multiline style={[styles.definitionInput, { borderColor: separator, color: ink }]} />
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
  </Modal>
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  backdrop: { justifyContent: 'flex-end', backgroundColor: '#0006' },
  sheet: { flex: 1, width: '100%', maxWidth: 580, alignSelf: 'center' },
  bottomSheet: { flex: 0, maxHeight: '85%', borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
  toolbarTitle: { fontSize: 15, fontWeight: '600' },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  content: { flexGrow: 0, flexShrink: 1 },
  nativeContent: { flex: 1 },
  details: { gap: 12, paddingHorizontal: 24, paddingTop: 7, paddingBottom: 24 },
  word: { fontSize: 34, fontWeight: '700' },
  definition: { fontSize: 18, lineHeight: 28 },
  definitionInput: { minHeight: 64, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 10,
    fontSize: 16, textAlignVertical: 'top' },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 24, paddingVertical: 14 },
  action: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 12,
    alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  actionLabel: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.66 },
})
