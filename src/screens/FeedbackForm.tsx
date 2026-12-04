import { Stack } from 'expo-router'
import { useState } from 'react'
import { Alert, ScrollView, TextInput, View } from 'react-native'
import { Button, Page, Text, back } from '../components/ui'
import { api, assertSuccess, message } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { pickPhoto, uploadPhoto } from '../lib/photos'
import { usePalette, useSession } from '../lib/state'

export function FeedbackForm({ articleId, commentId, userId }: { articleId?: string; commentId?: string; userId?: string }) {
  const p = usePalette()
  const { t, locale, formatNumber } = useI18n()
  const { requireUser } = useSession()
  const [content, setContent] = useState('')
  const [contact, setContact] = useState('')
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [images, setImages] = useState<string[]>([])
  const report = commentId ? { path: '/report/comment', target: { commentId: Number(commentId) }, title: t('举报评论', 'Report Comment') }
    : userId ? { path: '/report/user', target: { userId: Number(userId) }, title: t('举报用户', 'Report User') }
    : articleId ? { path: '/report/article', target: { articleId: Number(articleId) }, title: t('举报文章', 'Report Article') }
    : undefined
  async function submit() {
    if (!content.trim() || busy || uploading || !requireUser()) return
    setBusy(true)
    try {
      const path = report?.path || '/report/feedback'
      const body = report ? { ...report.target, reason: content.trim() }
        : { content: content.trim(), images, contact: contact.trim() || undefined }
      const result = await api<{ status?: string; message?: string }>(path, { method: 'POST', body })
      assertSuccess(result)
      if (result?.status === 'failed') throw new Error(result.message || t('提交失败', 'Submission failed'))
      Alert.alert(t('已提交', 'Submitted'))
      back()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }
  return <Page footer>
    <Stack.Screen options={{ title: report?.title || t('意见反馈', 'Feedback') }} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Text>{report ? t('举报原因', 'Reason for Reporting') : t('问题描述', 'Describe the Issue')}</Text>
      <TextInput accessibilityLabel={t('内容', 'Details')} value={content} onChangeText={setContent} multiline
        placeholder={t('请输入内容', 'Enter details')} placeholderTextColor={p.tertiary}
        style={{ minHeight: 120, fontSize: 16, borderRadius: 9, padding: 12, color: p.foreground, backgroundColor: p.raised, textAlignVertical: 'top' }} />
      {!report && <TextInput accessibilityLabel={t('联系方式', 'Contact Information')} value={contact} onChangeText={setContact}
        placeholder={t('联系方式（选填）', 'Contact information (optional)')} placeholderTextColor={p.tertiary}
        style={{ fontSize: 16, borderRadius: 9, padding: 12, color: p.foreground, backgroundColor: p.raised }} />}
      {!report && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
        <Button secondary label={uploading ? t('上传中…', 'Uploading…') : t('添加图片', 'Add Photo')} disabled={uploading || busy} onPress={async () => {
          if (!requireUser()) return
          setUploading(true)
          try {
            const photo = await pickPhoto()
            if (!photo) return
            const url = await uploadPhoto(photo)
            setImages((previous) => [...previous, url])
          } catch (error) { Alert.alert(message(error, locale)) }
          finally { setUploading(false) }
        }} />
        {images.map((image, index) => <Button secondary key={image + index} label={t(`移除图片 ${formatNumber(index + 1)}`, `Remove Photo ${formatNumber(index + 1)}`)}
          onPress={() => setImages((previous) => previous.filter((_, i) => i !== index))} />)}
      </View>}
      <Button label={t('提交', 'Submit')} disabled={busy || uploading || !content.trim()} onPress={() => void submit()} />
    </ScrollView>
  </Page>
}
