import { useState } from 'react'
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { Button, Text } from './ui'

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
  const p = usePalette()
  const { top, bottom } = useSafeAreaInsets()
  const [definition, setDefinition] = useState(meaning)
  const inputLabel = t('释义', 'Definition')

  return <Modal animationType="fade" transparent onRequestClose={onClose}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalBackdrop}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[
        styles.modalContainer, { paddingTop: top + 20, paddingBottom: bottom + 20 },
      ]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View testID="offline-word-dialog" accessibilityViewIsModal style={[styles.dialog, { backgroundColor: p.background }]}>
          <Text accessibilityRole="header" accessibilityLanguage={/^[a-z]/i.test(word) ? 'en' : undefined} style={styles.word}>{word}</Text>
          {!!meaning && <Text testID="offline-word-definition" accessibilityLanguage="zh-CN" style={styles.definition}>{meaning}</Text>}
          {collected && !meaning && <Text style={{ color: p.secondary }}>{t('暂无中文释义', 'No Chinese definition available')}</Text>}
          {!collected && !meaning && <>
            <Text style={{ color: p.secondary }}>{t('本地词表暂未收录，可填写释义。', 'This word is missing from the offline dictionary. You can add a definition.')}</Text>
            <TextInput testID="offline-word-meaning" accessibilityLabel={inputLabel} placeholder={inputLabel}
              placeholderTextColor={p.secondary} value={definition} onChangeText={setDefinition}
              maxLength={400} multiline style={[styles.definitionInput, { borderColor: p.border, color: p.foreground }]} />
          </>}
          {failed && <Text accessibilityRole="alert" style={{ color: p.danger }}>
            {collected ? t('无法移除生词，请重试', 'Couldn’t remove this word. Try again.')
              : t('无法保存生词，请重试', 'Couldn’t save this word. Try again.')}
          </Text>}
          <View style={styles.dialogActions}>
            <Button label={t('关闭', 'Close')} secondary onPress={onClose} />
            <Pressable testID={collected ? 'offline-word-remove' : 'offline-word-save'} accessibilityRole="button"
              onPress={collected ? onRemove : () => onSave(definition.trim())}
              style={({ pressed }) => [styles.saveButton, { backgroundColor: collected ? p.raised : p.green }, pressed && styles.muted]}>
              <Text style={[styles.saveLabel, { color: collected ? p.danger : p.background }]}>
                {collected ? t('取消收藏', 'Remove from Vocabulary') : t('收藏', 'Save to Vocabulary')}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </Modal>
}

const styles = StyleSheet.create({
  modalBackdrop: { flex: 1, backgroundColor: '#0007' },
  modalContainer: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  dialog: { width: '100%', maxWidth: 420, padding: 22, borderRadius: 20, gap: 12 },
  word: { fontSize: 27, fontWeight: '700' },
  definition: { fontSize: 18, lineHeight: 26 },
  definitionInput: { minHeight: 64, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10,
    fontSize: 16, textAlignVertical: 'top' },
  dialogActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  saveButton: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 10,
    alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  saveLabel: { fontSize: 15, fontWeight: '600' },
  muted: { opacity: 0.55 },
})
