import { GlassControlSurface, GlassPressable } from '../components/GlassControl'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Image } from 'expo-image'
import * as ImagePicker from 'expo-image-picker'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator, Alert, Keyboard, KeyboardAvoidingView, LayoutAnimation, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReduceMotion } from '../components/AnchoredMenu'
import { ArticlePhotoViewer, type ArticlePhotoSelection } from '../components/ArticlePhotoViewer'
import { ReedGlyph } from '../components/ReedGlyph'
import { Icon, Page, Status, Text, back } from '../components/ui'
import { api, assertSuccess, message, webUrl, type Article, type Detail } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { uploadPhoto } from '../lib/photos'
import { useResource } from '../lib/resource'
import { useAllowTextScaling, usePalette, useSession } from '../lib/state'
import { useNativeGlass } from '../lib/useNativeGlass'

const key = 'reed.recordDraft'
const maxPhotos = 9
const usesNativeLineMetrics = Platform.OS === 'ios'
type DraftPhoto = { id: string; uri: string; name: string; type: string; ratio: number; url?: string }
type Draft = { title: string; url: string; linkVisible: boolean; content: string; labels: string[]; photos: DraftPhoto[] }
type SavedDraft = Omit<Partial<Draft>, 'labels'> & { labels?: string | string[] }
const blank: Draft = { title: '', url: '', linkVisible: false, content: '', labels: [], photos: [] }

function normalizeLink(input: string) {
  const value = input.trim()
  if (!value) return ''
  if (/\s/.test(value)) return null
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : 'https://' + value)
    const host = url.hostname
    const validHost = host === 'localhost' || host.includes('.') || host.startsWith('[')
    if (/^https?:$/.test(url.protocol) && validHost && !url.username && !url.password) return url.href
  } catch { /* invalid link */ }
  return null
}

export default function RecordPage() {
  const { quoteUrl, editId } = useLocalSearchParams<{ quoteUrl?: string; editId?: string }>()
  const { user } = useSession()
  const articleId = Number(editId)
  if (Number.isSafeInteger(articleId) && articleId > 0) {
    return <EditPost key={articleId + ':' + (user?.userId ?? 'guest')} articleId={articleId} />
  }
  const source = webUrl(quoteUrl) || ''
  const draftKey = source ? key + '.quote.' + encodeURIComponent(source) : key
  return <Composer key={draftKey} source={source} draftKey={draftKey} />
}

function EditPost({ articleId }: { articleId: number }) {
  const { t } = useI18n()
  const { user, ready, requireUser } = useSession()
  const detail = useResource<Detail>(user ? '/article/' + articleId : null)
  const article = detail.value?.article
  const authorId = detail.value?.siteUser?.userId || detail.value?.user?.userId || article?.userId
  if (user && article?.articleId === articleId && (user.isAdmin || user.userId === authorId)) {
    return <Composer source={article.url || ''} article={article} draftKey={key + '.edit.' + user.userId + '.' + articleId} />
  }

  const loading = !ready || detail.loading
  return <Page>
    <ComposerHeader editing onClose={back} />
    <Status loading={loading} label={!user ? t('登录后可编辑文章', 'Sign in to edit this article')
      : detail.error ? t('文章加载失败', 'Could not load the article') : t('无法编辑这篇文章', 'This article can’t be edited')}
      actionLabel={!user ? t('登录', 'Sign In') : t('重试', 'Retry')} action={loading ? undefined
        : !user ? () => { requireUser() } : detail.error ? () => { void detail.reload() } : undefined} />
  </Page>
}

function Composer({ source, draftKey, article }: { source: string; draftKey: string; article?: Article }) {
  const p = usePalette()
  const { t, locale, formatNumber } = useI18n()
  const allowFontScaling = useAllowTextScaling()
  const { bottom } = useSafeAreaInsets()
  const reduceMotion = useReduceMotion()
  const { user, requireUser } = useSession()
  const [initialDraft] = useState<Draft>(() => ({
    ...blank,
    title: article?.title || '',
    content: article?.content || '',
    url: source,
    linkVisible: !!source,
    labels: article?.labels ?? [],
    photos: [...new Set(article?.imageUrls || [])].flatMap((url, index) => {
      const uri = webUrl(url)
      return uri ? [{ id: 'article-photo-' + index, uri, url, name: '', type: 'image/jpeg', ratio: 1 }] : []
    }),
  }))
  const [draft, setDraft] = useState(initialDraft)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible())
  const [tagInput, setTagInput] = useState('')
  const [addingTag, setAddingTag] = useState(false)
  const [linkInvalid, setLinkInvalid] = useState(false)
  const [uploads, setUploads] = useState<Record<string, 'uploading' | 'failed'>>({})
  const [photoIndex, setPhotoIndex] = useState(0)
  const [viewer, setViewer] = useState<ArticlePhotoSelection | null>(null)
  const { width } = useWindowDimensions()
  const titleEditor = useRef<TextInput>(null)
  const bodyEditor = useRef<TextInput>(null)
  const linkEditor = useRef<TextInput>(null)
  const tagEditor = useRef<TextInput>(null)
  const photoPages = useRef<ScrollView>(null)
  const uploadRequests = useRef(new Map<string, AbortController>())
  const webFiles = useRef(new Map<string, File>())
  const active = useRef(true)
  const picking = useRef(false)
  const posting = useRef(false)
  const storageWrite = useRef(Promise.resolve())
  const requestedPhoto = useRef<number | null>(null)
  const hasContent = !!(draft.title || draft.url || draft.content || draft.labels.length || draft.photos.length)
  const hasUploads = Object.values(uploads).includes('uploading')
  const incompletePhotos = draft.photos.some((photo) => !photo.url)
  const readyToSubmit = loaded && !saving && !hasUploads && !!(draft.title.trim() || draft.content.trim())
  const currentPhoto = draft.photos[photoIndex]
  useEffect(() => {
    active.current = true
    const requests = uploadRequests.current
    const files = webFiles.current
    void AsyncStorage.getItem(draftKey).then((value) => {
      if (!active.current) return
      const saved = value ? JSON.parse(value) as SavedDraft | null : null
      const photos = Array.isArray(saved?.photos)
        ? saved.photos.filter((photo) => photo?.id && (photo.url || photo.uri)) : initialDraft.photos
      const labels = typeof saved?.labels === 'string'
        ? saved.labels.split(/[,，]/).map((label) => label.trim()).filter(Boolean)
        : saved?.labels ?? initialDraft.labels
      setDraft({ ...initialDraft, ...saved, labels, photos, linkVisible: saved?.linkVisible ?? !!(saved?.url ?? source) })
    }).catch(() => { if (active.current) setDraft(initialDraft) })
      .finally(() => { if (active.current) setLoaded(true) })
    return () => {
      active.current = false
      for (const request of requests.values()) request.abort()
      requests.clear()
      files.clear()
    }
  }, [draftKey, initialDraft, source])

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardVisible(true))
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardVisible(false))
    return () => { show.remove(); hide.remove() }
  }, [])

  useEffect(() => {
    if (!loaded || article || Platform.OS === 'web') return
    const timer = setTimeout(() => {
      if (!titleEditor.current?.isFocused() && !linkEditor.current?.isFocused() && !tagEditor.current?.isFocused()) bodyEditor.current?.focus()
    }, 180)
    return () => clearTimeout(timer)
  }, [article, loaded])

  useEffect(() => {
    if (!loaded || saving) return
    const changed = JSON.stringify(draft) !== JSON.stringify(initialDraft)
    storageWrite.current = storageWrite.current.then(() => changed
      ? AsyncStorage.setItem(draftKey, JSON.stringify(draft)) : AsyncStorage.removeItem(draftKey)).catch(() => {})
  }, [draft, draftKey, initialDraft, loaded, saving])

  useEffect(() => {
    if (requestedPhoto.current === null) return
    const index = requestedPhoto.current
    const frame = requestAnimationFrame(() => {
      if (requestedPhoto.current !== index) return
      requestedPhoto.current = null
      photoPages.current?.scrollTo({ x: index * width, animated: false })
    })
    return () => cancelAnimationFrame(frame)
  }, [draft.photos.length, width])

  function change(field: 'title' | 'url' | 'content', value: string) {
    setDraft((previous) => ({ ...previous, [field]: value }))
  }

  function toggleLink() {
    if (!loaded || saving) return
    if (!reduceMotion && Platform.OS === 'ios') LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)
    setDraft((previous) => ({ ...previous, linkVisible: !previous.linkVisible }))
    setLinkInvalid(false)
    if (draft.linkVisible) linkEditor.current?.blur()
    else requestAnimationFrame(() => linkEditor.current?.focus())
  }

  function commitTag() {
    const tag = tagInput.trim()
    if (tag) setDraft((previous) => previous.labels.includes(tag) ? previous : { ...previous, labels: [...previous.labels, tag] })
    setTagInput('')
    setAddingTag(false)
    return tag && !draft.labels.includes(tag) ? [...draft.labels, tag] : draft.labels
  }

  function clearDraft() {
    Alert.alert(t('清空草稿', 'Clear draft?'), t('是否清空标题、正文、标签、链接和图片？',
      'This will clear the title, text, tags, link, and photos.'), [
      { text: t('取消', 'Cancel'), style: 'cancel' },
      { text: t('清空', 'Clear'), style: 'destructive', onPress: () => {
        for (const request of uploadRequests.current.values()) request.abort()
        uploadRequests.current.clear()
        webFiles.current.clear()
        setDraft(blank)
        setUploads({})
        setAddingTag(false)
        setTagInput('')
        setLinkInvalid(false)
        setPhotoIndex(0)
      } },
    ])
  }

  async function sendPhoto(photo: DraftPhoto) {
    if (!active.current || photo.url || uploadRequests.current.has(photo.id)) return
    const request = new AbortController()
    uploadRequests.current.set(photo.id, request)
    setUploads((previous) => ({ ...previous, [photo.id]: 'uploading' }))
    try {
      const file = webFiles.current.get(photo.id)
      if (Platform.OS === 'web' && !file) throw new Error(t('请重新选择图片', 'Choose the photo again.'))
      const url = await uploadPhoto({ uri: photo.uri, name: photo.name, type: photo.type, file }, request.signal)
      if (request.signal.aborted) return
      webFiles.current.delete(photo.id)
      setDraft((previous) => ({ ...previous, photos: previous.photos.map((item) => item.id === photo.id ? { ...item, url } : item) }))
      setUploads(({ [photo.id]: _removed, ...remaining }) => remaining)
    } catch {
      if (!request.signal.aborted) setUploads((previous) => ({ ...previous, [photo.id]: 'failed' }))
    } finally {
      if (uploadRequests.current.get(photo.id) === request) uploadRequests.current.delete(photo.id)
    }
  }

  async function insertPhotos() {
    const remaining = maxPhotos - draft.photos.length
    if (!loaded || remaining <= 0 || posting.current || picking.current || !requireUser()) return
    picking.current = true
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsMultipleSelection: true, orderedSelection: true,
        selectionLimit: remaining, quality: 0.9, shouldDownloadFromNetwork: true,
      })
      if (result.canceled || !result.assets.length || !active.current) return
      const batch = String(Date.now())
      const photos = result.assets.slice(0, remaining).map((asset, index) => {
        const id = `${batch}-${index}`
        if (asset.file) webFiles.current.set(id, asset.file)
        return { id, uri: asset.uri, name: asset.fileName || 'image.jpg', type: asset.mimeType || 'image/jpeg',
          ratio: asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 1 }
      })
      const nextIndex = draft.photos.length + photos.length - 1
      requestedPhoto.current = nextIndex
      setPhotoIndex(nextIndex)
      setDraft((previous) => ({ ...previous, photos: previous.photos.concat(photos) }))
      for (const photo of photos) void sendPhoto(photo)
    } catch (error) {
      if (active.current) Alert.alert(message(error, locale))
    } finally { picking.current = false }
  }

  function removePhoto(photo: DraftPhoto) {
    uploadRequests.current.get(photo.id)?.abort()
    uploadRequests.current.delete(photo.id)
    webFiles.current.delete(photo.id)
    setUploads(({ [photo.id]: _removed, ...remaining }) => remaining)
    const nextIndex = Math.max(0, Math.min(photoIndex, draft.photos.length - 2))
    requestedPhoto.current = nextIndex
    setPhotoIndex(nextIndex)
    setDraft((previous) => ({ ...previous, photos: previous.photos.filter((item) => item.id !== photo.id) }))
  }

  async function submit() {
    if (!readyToSubmit || posting.current || picking.current || uploadRequests.current.size || !requireUser()) return
    if (incompletePhotos) { Alert.alert(t('请重试上传失败的图片，或将它移除', 'Retry the failed photo upload or remove the photo.')); return }
    const url = draft.linkVisible ? normalizeLink(draft.url) : ''
    if (url === null) {
      setLinkInvalid(true)
      linkEditor.current?.focus()
      return
    }
    const labels = commitTag()
    Keyboard.dismiss()
    posting.current = true
    setSaving(true)
    try {
      const result = await api<number | string | boolean>(article ? '/article/update' : '/article/submit', { method: 'POST', body: {
        ...(article && { articleId: article.articleId, userId: user?.userId }),
        title: draft.title.trim(), content: draft.content.trim(), url, labels,
        imageUrls: draft.photos.flatMap((photo) => photo.url ? [photo.url] : []),
      } })
      assertSuccess(result)
      if (article ? result !== true && result !== 'true' && Number(result) !== 1 : !(Number(result) > 0)) {
        throw new Error(article ? t('文章保存失败，请重试', 'Could not save the article. Try again.')
          : t('服务器未返回已发布的文章', 'The server did not return the published article'))
      }
      await storageWrite.current
      if (!active.current) return
      await AsyncStorage.removeItem(draftKey).catch(() => {})
      if (!active.current) return
      if (article && router.canGoBack()) router.back()
      else router.replace({ pathname: '/post/[id]', params: { id: String(article?.articleId ?? result) } })
    } catch (error) {
      posting.current = false
      setSaving(false)
      if (active.current) Alert.alert(message(error, locale))
    }
  }

  const tagTone = { backgroundColor: p.dark ? p.raised : '#fffefb', borderColor: p.dark ? p.border : '#e6e1d8' }
  const tagColor = p.dark ? p.secondary : '#544b41'
  const tagIconColor = p.dark ? p.secondary : '#8a8176'
  const placeholderColor = usesNativeLineMetrics ? undefined : p.tertiary
  const editingTint = Platform.OS === 'android'
    ? { cursorColor: p.green, selectionHandleColor: p.green }
    : { selectionColor: p.green }
  return <Page>
    <ComposerHeader editing={!!article} saving={saving} disabled={!readyToSubmit}
      onClose={() => { if (!posting.current) { Keyboard.dismiss(); back() } }}
      onClear={loaded && hasContent ? clearDraft : undefined} onSubmit={() => void submit()} />
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        keyboardDismissMode="none" contentInsetAdjustmentBehavior="never" contentContainerStyle={styles.fields}>
        <TextInput ref={titleEditor} {...editingTint} allowFontScaling={allowFontScaling} editable={loaded && !saving}
          value={draft.title} onChangeText={(value) => change('title', value.replace(/[\r\n]+/g, ' '))}
          accessibilityLabel={t('标题', 'Title')} placeholder={t('添加标题', 'Add a title')} placeholderTextColor={placeholderColor}
          multiline scrollEnabled={false} submitBehavior="submit" returnKeyType="next" onSubmitEditing={() => bodyEditor.current?.focus()}
          style={[styles.titleInput, { color: p.dark ? p.foreground : '#313131' }]} />
        <View style={styles.tags}>
          {draft.labels.map((label) => <View key={label} style={[styles.tag, tagTone]}>
            <Text numberOfLines={1} style={[styles.tagText, { color: tagColor }]}>{label}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t(`移除标签 ${label}`, `Remove tag ${label}`)} disabled={saving}
              hitSlop={8} onPress={() => setDraft((previous) => ({ ...previous, labels: previous.labels.filter((item) => item !== label) }))}>
              <Icon name="close" size={12} color={tagIconColor} />
            </Pressable>
          </View>)}
          {addingTag ? <TextInput ref={tagEditor} {...editingTint} autoFocus allowFontScaling={allowFontScaling}
            accessibilityLabel={t('新标签', 'New Tag')} autoCapitalize="none" autoCorrect={false} returnKeyType="done"
            value={tagInput} onChangeText={setTagInput} onSubmitEditing={commitTag} onBlur={commitTag}
            style={[styles.tag, styles.tagInput, tagTone, { color: tagColor }]} />
            : <Pressable accessibilityRole="button" accessibilityLabel={t('添加标签', 'Add Tag')} disabled={!loaded || saving}
              onPress={() => setAddingTag(true)} style={({ pressed }) => [styles.tag, tagTone, pressed && styles.pressed]}>
              <Icon name="add" size={12} color={tagIconColor} />
              <Text style={[styles.tagText, { color: tagColor }]}>{t('标签', 'Tag')}</Text>
            </Pressable>}
        </View>
        {draft.linkVisible && <View style={styles.linkSection}>
          <View style={styles.linkRow}>
            <TextInput ref={linkEditor} {...editingTint} allowFontScaling={allowFontScaling} editable={loaded && !saving}
              value={draft.url} onChangeText={(value) => { change('url', value); if (linkInvalid) setLinkInvalid(false) }}
              onBlur={() => setLinkInvalid(normalizeLink(draft.url) === null)}
              accessibilityLabel={t('链接', 'Link')} placeholder={t('链接', 'Link')} inputMode="url" autoCapitalize="none" autoCorrect={false}
              returnKeyType="next" onSubmitEditing={() => bodyEditor.current?.focus()}
              placeholderTextColor={placeholderColor} style={[styles.linkInput, { color: p.dark ? p.link : '#2e5cb8' }]} />
            <Pressable accessibilityRole="button" accessibilityLabel={t('收起链接', 'Hide Link')} onPress={toggleLink} hitSlop={8}
              style={({ pressed }) => pressed && styles.pressed}>
              <Icon name="close-circle" size={16} color={p.tertiary} />
            </Pressable>
          </View>
          {linkInvalid && <Text accessibilityRole="alert" style={[styles.linkWarning, { color: p.secondary, backgroundColor: p.dark ? p.raised : '#f9f8f6' }]}>
            {t('糟糕，此链接无效。请仔细检查，然后重试。', 'This link is invalid. Check the address and try again.')}
          </Text>}
        </View>}
        {!!currentPhoto && <View style={[styles.photos, { height: Math.min(width * 4 / 3, width / (currentPhoto.ratio || 1)) }]}>
          <ScrollView ref={photoPages} horizontal pagingEnabled directionalLockEnabled showsHorizontalScrollIndicator={false}
            style={styles.photoPages}
            onMomentumScrollEnd={({ nativeEvent }) => setPhotoIndex(Math.max(0, Math.min(draft.photos.length - 1,
              Math.round(nativeEvent.contentOffset.x / width))))}>
            {draft.photos.map((photo, index) => <Pressable key={photo.id} accessibilityRole="button"
              accessibilityLabel={t(`查看第 ${formatNumber(index + 1)} 张图片`, `View Photo ${formatNumber(index + 1)}`)}
              accessibilityElementsHidden={photoIndex !== index} importantForAccessibility={photoIndex === index ? 'auto' : 'no-hide-descendants'}
              onPress={() => {
                const urls = [...new Set(draft.photos.map((item) => webUrl(item.url) || item.uri))]
                setViewer({ images: urls, index: urls.indexOf(webUrl(photo.url) || photo.uri) })
              }} style={{ width, height: '100%', backgroundColor: p.raised }}>
              <Image accessible={false} source={webUrl(photo.url) || photo.uri} contentFit="contain" style={StyleSheet.absoluteFillObject} />
            </Pressable>)}
          </ScrollView>
          <Pressable accessibilityRole="button" accessibilityLabel={t('移除当前图片', 'Remove Current Photo')} onPress={() => removePhoto(currentPhoto)}
            disabled={saving} hitSlop={10} style={styles.removePhoto}>
            <Icon name="close" color="#fff" size={15} />
          </Pressable>
          {!!hasUploads && uploads[currentPhoto.id] === 'uploading' && <View style={styles.photoStatus} pointerEvents="none">
            <ActivityIndicator color="#fff" size="small" />
          </View>}
          {!currentPhoto.url && uploads[currentPhoto.id] !== 'uploading' && <Pressable accessibilityRole="button"
            onPress={() => void sendPhoto(currentPhoto)} style={styles.photoStatus}>
            <Text style={styles.photoText}>{Platform.OS === 'web' && !webFiles.current.has(currentPhoto.id)
              ? t('图片已失效，请移除后重选', 'Remove this photo and select it again') : t('上传失败，点击重试', 'Upload failed. Tap to retry.')}</Text>
          </Pressable>}
          {draft.photos.length > 1 && <View pointerEvents="none" style={styles.photoIndex}>
            {draft.photos.map((photo, index) => <View key={photo.id} style={[styles.dot, index === photoIndex && styles.currentDot]} />)}
          </View>}
          {draft.photos.length < maxPhotos && <Pressable accessibilityRole="button" accessibilityLabel={t('添加更多图片', 'Add More Photos')}
            onPress={() => void insertPhotos()} hitSlop={8} style={styles.addPhoto}>
            <Icon name="images-outline" size={16} color="#fff" /><Text style={styles.photoText}>{t('添加', 'Add')}</Text>
          </Pressable>}
        </View>}
        <TextInput ref={bodyEditor} {...editingTint} allowFontScaling={allowFontScaling} editable={loaded && !saving}
          value={draft.content} onChangeText={(value) => change('content', value)}
          accessibilityLabel={t('正文', 'Post Text')} placeholder={t('写文字', 'Write something')} placeholderTextColor={placeholderColor} multiline scrollEnabled={false}
          style={[styles.bodyInput, { color: p.dark ? p.foreground : '#222' }]} />
      </ScrollView>
      <View style={[styles.toolbar, { borderColor: p.border, paddingBottom: keyboardVisible ? 0 : bottom }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('添加图片', 'Add Photo')} disabled={!loaded || saving || draft.photos.length >= maxPhotos}
          onPress={() => void insertPhotos()} style={styles.target}>
          {({ pressed }) => <>
            <GlassControlSurface radius={17} style={styles.toolSurface} />
            <View style={pressed && styles.pressed}>
              <ReedGlyph name="photo" size={21} color={p.foreground} />
            </View>
          </>}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={draft.linkVisible ? t('收起链接栏', 'Hide Link Field') : t('添加链接', 'Add Link')}
          accessibilityState={{ expanded: draft.linkVisible }} disabled={!loaded || saving}
          onPress={toggleLink} style={styles.target}>
          {({ pressed }) => <>
            <GlassControlSurface radius={17} style={styles.toolSurface} />
            <View style={pressed && styles.pressed}>
              <ReedGlyph name="link" size={21} color={p.foreground} />
            </View>
          </>}
        </Pressable>
        <View style={styles.grow} />
        {keyboardVisible && <Pressable accessibilityRole="button" accessibilityLabel={t('收起键盘', 'Dismiss Keyboard')} onPress={Keyboard.dismiss}
          style={styles.dismissKeyboard}>
          {({ pressed }) => <>
            <GlassControlSurface radius={17} style={styles.toolSurface} />
            <Text style={[styles.dismissText, pressed && styles.pressed]}>{t('收起', 'Done')}</Text>
          </>}
        </Pressable>}
      </View>
    </KeyboardAvoidingView>
    {viewer && <ArticlePhotoViewer selection={viewer} onClose={() => setViewer(null)} />}
  </Page>
}

function ComposerHeader({ editing, saving = false, disabled = false, onClose, onClear, onSubmit }: {
  editing: boolean; saving?: boolean; disabled?: boolean; onClose: () => void; onClear?: () => void; onSubmit?: () => void
}) {
  const p = usePalette()
  const glass = useNativeGlass()
  const { t } = useI18n()
  const { top } = useSafeAreaInsets()
  const label = editing ? t('更新', 'Update') : t('发帖', 'Post')
  const submitColor = glass ? p.foreground : p.background
  return <View style={[styles.header, { paddingTop: top + 12 }]}>
    <GlassPressable accessibilityRole="button" accessibilityLabel={editing ? t('关闭编辑', 'Close Editor') : t('关闭发布', 'Close Composer')} onPress={onClose}
      disabled={saving} hitSlop={9} glassRadius={16} style={styles.close}>
      {({ pressed }) => <View style={pressed && styles.pressed}>
        <ReedGlyph name="close" size={21} color={p.foreground} />
      </View>}
    </GlassPressable>
    <View style={styles.grow} />
    {onClear && <GlassPressable accessibilityRole="button" disabled={saving} onPress={onClear}
      glassRadius={16} style={[styles.headerAction, !glass && { backgroundColor: p.raised }]}>
      {({ pressed }) => <Text style={[styles.clearText, pressed && styles.pressed]}>{t('清空', 'Clear')}</Text>}
    </GlassPressable>}
    {onSubmit && <GlassPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy: saving, disabled }}
      disabled={disabled} onPress={onSubmit} glassRadius={16} glassTint={disabled && !saving ? undefined : p.green + '28'}
      style={[styles.headerAction, !glass && { backgroundColor: disabled && !saving ? p.raised : p.green }]}>
      {({ pressed }) => saving ? <ActivityIndicator color={submitColor} size="small" />
        : <Text style={[styles.publishText, { color: disabled ? p.secondary : submitColor }, pressed && styles.pressed]}>{label}</Text>}
    </GlassPressable>}
  </View>
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingBottom: 8 },
  grow: { flex: 1 },
  close: { width: 32, height: 32, justifyContent: 'center', alignItems: 'center' },
  headerAction: { minWidth: 56, minHeight: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 9 },
  clearText: { fontSize: 14, fontWeight: '500' },
  publishText: { fontSize: 15, fontWeight: '600' },
  scroll: { flex: 1 },
  fields: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 16, gap: 20 },
  // On iOS the paragraph's fixed line height also changes the system caret and placeholder baseline.
  titleInput: { padding: 0, minHeight: 28, maxHeight: 224, fontSize: 20, fontWeight: '500',
    lineHeight: usesNativeLineMetrics ? undefined : 28, textAlignVertical: 'top' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, rowGap: 12 },
  tag: { flexDirection: 'row', minHeight: 32, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth,
    gap: 6, alignItems: 'center', paddingHorizontal: 12, maxWidth: '100%' },
  tagText: { fontSize: 13, fontWeight: '500', flexShrink: 1 },
  tagInput: { minWidth: 98, maxWidth: '100%', fontSize: 13, paddingVertical: 0 },
  linkSection: { paddingLeft: 2, gap: 8 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  linkInput: { flex: 1, minHeight: 26, fontSize: 16, lineHeight: usesNativeLineMetrics ? undefined : 24, padding: 0 },
  linkWarning: { fontSize: 11, paddingVertical: 6, borderRadius: 8, overflow: 'hidden' },
  bodyInput: { minHeight: 120, fontSize: 16, padding: 0, textAlignVertical: 'top',
    ...(usesNativeLineMetrics ? { paddingTop: 2, paddingHorizontal: 3 } : { lineHeight: 26 }) },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, borderTopWidth: StyleSheet.hairlineWidth },
  target: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  toolSurface: { top: 5, right: 5, bottom: 5, left: 5 },
  dismissKeyboard: { minWidth: 60, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dismissText: { fontSize: 15, fontWeight: '500' },
  pressed: { opacity: 0.65 },
  photos: { overflow: 'hidden', marginHorizontal: -16, alignItems: 'center' },
  photoPages: { width: '100%' },
  removePhoto: { position: 'absolute', top: 10, right: 10, width: 24, height: 24, borderRadius: 12,
    backgroundColor: '#0009', alignItems: 'center', justifyContent: 'center' },
  photoStatus: { position: 'absolute', top: '42%', borderRadius: 20, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: '#000a' },
  photoIndex: { position: 'absolute', bottom: 8, height: 18, borderRadius: 9, paddingHorizontal: 10,
    flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#000a' },
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: '#fff8' },
  currentDot: { backgroundColor: '#fff' },
  addPhoto: { position: 'absolute', right: 8, bottom: 8, height: 28, borderRadius: 14, paddingHorizontal: 8,
    flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#0009' },
  photoText: { color: '#fff', fontSize: 12 },
})
