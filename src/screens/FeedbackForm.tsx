import { Stack } from 'expo-router'
import { useState } from 'react'
import { Image } from 'expo-image'
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Icon, Page, Text, back } from '../components/ui'
import { api, assertSuccess, message } from '../lib/api'
import { hideComment } from '../lib/hidden-comments'
import { useI18n } from '../lib/i18n'
import { pickPhoto, uploadPhoto } from '../lib/photos'
import { usePalette, useSession } from '../lib/state'

const reasons = [
  ['侵权', 'Copyright infringement'],
  ['色情低俗', 'Sexual or vulgar content'],
  ['不实信息', 'False information'],
  ['违法违规', 'Illegal or prohibited content'],
  ['广告', 'Spam or advertising'],
  ['人身攻击', 'Harassment'],
  ['其他', 'Other'],
] as const

export function FeedbackForm({ articleId, commentId, userId }: { articleId?: string; commentId?: string; userId?: string }) {
  const p = usePalette()
  const { t, locale, formatNumber } = useI18n()
  const { bottom } = useSafeAreaInsets()
  const { user, requireUser } = useSession()
  const [category, setCategory] = useState<typeof reasons[number][0]>()
  const [content, setContent] = useState('')
  const [contact, setContact] = useState('')
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [images, setImages] = useState<string[]>([])
  const maxContentLength = 300
  const maxImages = 9
  const report = commentId ? { path: '/report/comment', target: { commentId: Number(commentId) }, title: t('举报评论', 'Report Comment') }
    : userId ? { path: '/report/user', target: { userId: Number(userId) }, title: t('举报用户', 'Report User') }
    : articleId ? { path: '/report/article', target: { articleId: Number(articleId) }, title: t('举报文章', 'Report Article') }
    : undefined
  const customReason = category === '其他'
  const reason = customReason ? content.trim() : category
  const canSubmit = report ? !!reason : !!content.trim() && images.length > 0
  async function submit() {
    if (!canSubmit || busy || uploading || !requireUser()) return
    setBusy(true)
    try {
      const path = report?.path || '/report/feedback'
      const body = report ? { ...report.target, reason }
        : { content: content.trim(), images, contact: contact.trim() || undefined }
      const result = await api<{ status?: string; success?: boolean; message?: string }>(path, { method: 'POST', body })
      assertSuccess(result)
      if (result?.status === 'failed' || result?.success === false) throw new Error(result.message || t('提交失败', 'Submission failed'))
      if (commentId && user) await hideComment(user.userId, Number(commentId))
      Alert.alert(t('已提交', 'Submitted'))
      back()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }
  async function addImage() {
    if (uploading || busy || images.length >= maxImages || !requireUser()) return
    setUploading(true)
    try {
      const photo = await pickPhoto()
      if (!photo) return
      const url = await uploadPhoto(photo)
      setImages((previous) => [...previous, url])
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setUploading(false) }
  }
  return <Page>
    <Stack.Screen options={{ title: report?.title || t('意见反馈', 'Feedback') }} />
    <View style={styles.container}>
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: bottom + 100 }]}>
        <View style={styles.section}>
          <View style={styles.labelRow}>
            <Text style={styles.label}>{report ? t('举报原因', 'Reason for Reporting') : t('问题和意见', 'Issue or suggestion')}</Text>
            {!report && <Text style={styles.required}>*</Text>}
            {!report && <Text style={[styles.count, { color: p.tertiary }]}>{formatNumber(content.length)}/{maxContentLength}</Text>}
          </View>
          {report && reasons.map(([name, english]) => <Pressable key={name} accessibilityRole="radio" accessibilityLabel={t(name, english)}
            accessibilityState={{ checked: category === name }} disabled={busy} onPress={() => setCategory(name)}
            style={[styles.reason, { borderColor: p.border }]}>
            <Text style={styles.reasonLabel}>{t(name, english)}</Text>
            <Icon name={category === name ? 'checkmark-circle' : 'ellipse-outline'} color={category === name ? p.green : p.tertiary} size={21} />
          </Pressable>)}
          {(!report || customReason) && <TextInput autoFocus={!!report} accessibilityLabel={t('内容', 'Details')} value={content} onChangeText={setContent} multiline maxLength={report ? undefined : maxContentLength}
            placeholder={report ? t('请输入内容', 'Enter details') : t('请填写你的功能建议，感谢你的支持~（必填）', 'Share your suggestion or issue (required)')}
            placeholderTextColor={p.tertiary} style={[styles.textarea, { color: p.foreground, backgroundColor: p.raised }]} />}
        </View>
        {!report && <View style={styles.section}>
          <View style={styles.labelRow}><Text style={styles.label}>{t('图片', 'Images')}</Text><Text style={styles.required}>*</Text></View>
          <View style={styles.imageList}>
            {images.map((image, index) => <View key={image + index} style={styles.imageItem}>
              <Image source={image} style={StyleSheet.absoluteFill} contentFit="cover" />
              <Pressable accessibilityRole="button" accessibilityLabel={t(`移除图片 ${formatNumber(index + 1)}`, `Remove Photo ${formatNumber(index + 1)}`)}
                onPress={() => setImages((previous) => previous.filter((_, i) => i !== index))} style={styles.removeImage}>
                <Icon name="close-circle" size={18} color="#fff" />
              </Pressable>
            </View>)}
            {images.length < maxImages && <Pressable accessibilityRole="button" accessibilityLabel={t('添加图片', 'Add Photo')} disabled={uploading || busy}
              onPress={() => void addImage()} style={[styles.uploadButton, { borderColor: p.border, backgroundColor: p.raised }, (uploading || busy) && styles.disabled]}>
              <Icon name="add" size={27} color={p.tertiary} />
            </Pressable>}
          </View>
          {uploading && <Text style={[styles.uploading, { color: p.secondary }]}>{t('上传中…', 'Uploading…')}</Text>}
        </View>}
        {!report && <View style={styles.section}>
          <Text style={styles.label}>{t('联系方式', 'Contact')}</Text>
          <TextInput accessibilityLabel={t('联系方式', 'Contact Information')} value={contact} onChangeText={setContact}
            placeholder={t('留下联系方式，更可能解决问题~', 'Leave contact information so we can follow up')} placeholderTextColor={p.tertiary}
            style={[styles.input, { color: p.foreground, backgroundColor: p.raised }]} />
        </View>}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: bottom + 16, backgroundColor: p.background }]}>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || uploading || !canSubmit, busy }} disabled={busy || uploading || !canSubmit}
          onPress={() => void submit()} style={[styles.submit, { backgroundColor: canSubmit ? '#333' : '#e0e0e0' }]}>
          <Text style={[styles.submitText, { color: canSubmit ? '#fff' : '#999' }]}>{busy ? t('提交中…', 'Submitting…') : t('提交', 'Submit')}</Text>
        </Pressable>
      </View>
    </View>
  </Page>
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16 },
  section: { marginBottom: 24 },
  labelRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  reason: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  reasonLabel: { flex: 1, fontSize: 16, paddingVertical: 12 },
  required: { color: '#ff4d4f', marginLeft: 4, fontSize: 14 },
  count: { marginLeft: 'auto', fontSize: 13, lineHeight: 18 },
  textarea: { minHeight: 120, borderRadius: 8, padding: 12, fontSize: 14, lineHeight: 22, textAlignVertical: 'top' },
  input: { minHeight: 46, borderRadius: 8, paddingHorizontal: 12, fontSize: 14 },
  imageList: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  imageItem: { width: 80, height: 80, borderRadius: 8, overflow: 'hidden' },
  removeImage: { position: 'absolute', top: 4, right: 4, width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  uploadButton: { width: 80, height: 80, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderStyle: 'dashed' },
  uploading: { marginTop: 8, fontSize: 13 },
  disabled: { opacity: 0.5 },
  footer: { paddingHorizontal: 32 },
  submit: { minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  submitText: { fontSize: 16, fontWeight: '500' },
})
