import { usePreventRemove } from '@react-navigation/native'
import { Stack, useNavigation } from 'expo-router'
import { useRef, useState } from 'react'
import { ActivityIndicator, Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Avatar, Icon, Page, Text, back } from '../components/ui'
import { ApiError, api, assertSuccess, webUrl } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { appendPhoto, pickPhoto, type PickedPhoto } from '../lib/photos'
import { applySavedProfile, useProfileResource, type ProfileDetails } from '../lib/profile-resource'
import { useAllowTextScaling, usePalette, useSession } from '../lib/state'
import { AccountRetry } from '../screens/AccountListStates'
import { ProfileCover } from '../screens/ProfileCover'

type Draft = { userId?: number; name?: string; description?: string; avatar?: PickedPhoto; cover?: PickedPhoto }
type PhotoField = 'avatar' | 'cover'
type EditorFailure = { action: PhotoField | 'save'; invalidBio?: boolean }

export default function EditProfile() {
  const { user, ready, refresh, requireUser } = useSession()
  const p = usePalette()
  const { t, formatNumber } = useI18n()
  const navigation = useNavigation()
  const { width } = useWindowDimensions()
  const { top } = useSafeAreaInsets()
  const coverHeight = 100 + top
  const allowFontScaling = useAllowTextScaling()
  const userId = user?.userId
  const profile = useProfileResource<ProfileDetails>(userId, true)
  const current = profile.value?.userId === userId ? profile.value : undefined
  const base = current ?? user
  const [edits, setEdits] = useState<Draft>({})
  const draft = edits.userId === userId ? edits : {}
  const [descriptionHeight, setDescriptionHeight] = useState(22)
  const [busy, setBusy] = useState(false)
  const [choosingPhoto, setChoosingPhoto] = useState<PhotoField>()
  const [failure, setFailure] = useState<EditorFailure>()
  const [coverAttempt, setCoverAttempt] = useState(0)
  const [coverStatus, setCoverStatus] = useState<{ uri: string; status: 'ready' | 'failed' }>()
  const picking = useRef(false)
  const saving = useRef(false)
  const saved = useRef(false)
  const { avatar, cover } = draft
  const name = draft.name ?? base?.username ?? ''
  const description = draft.description ?? base?.description ?? ''
  const changed = !!avatar || !!cover || (draft.name != null && name.trim() !== (base?.username || '').trim()) ||
    (draft.description != null && description.trim() !== (base?.description || '').trim())
  const coverSource = cover?.uri ?? current?.bgImage
  const localCover = !!cover || profile.localCover
  const coverUri = localCover ? coverSource ?? null : webUrl(typeof coverSource === 'string' ? coverSource.trim() : undefined)
  const imageState = coverStatus?.uri === coverUri ? coverStatus?.status : undefined
  const coverRatio = cover?.width && cover.height ? cover.height / cover.width : undefined
  const waitingForProfile = !current && (!ready || profile.loading)
  const coverLabel = coverUri || !current ? t('更换背景图', 'Change Cover') : t('添加背景图', 'Add Cover')
  const enabled = !!current && changed && !!name.trim() && !busy && !choosingPhoto && !(cover && imageState === 'failed')

  usePreventRemove(changed || busy, ({ data }) => {
    if (saved.current) {
      navigation.dispatch(data.action)
    } else if (!saving.current) {
      Alert.alert(t('放弃修改？', 'Discard changes?'), t('尚未保存的修改将丢失。', 'You’ll lose any unsaved changes.'), [
        { text: t('继续编辑', 'Keep Editing'), style: 'cancel' },
        { text: t('放弃', 'Discard'), style: 'destructive', onPress: () => navigation.dispatch(data.action) },
      ])
    }
  })

  function edit(values: Partial<Omit<Draft, 'userId'>>) {
    if (!userId) return
    setFailure(undefined)
    setEdits((previous) => ({ ...(previous.userId === userId ? previous : {}), ...values, userId }))
  }

  async function choosePhoto(field: PhotoField) {
    if (!userId || picking.current || saving.current) return
    picking.current = true
    setChoosingPhoto(field)
    setFailure(undefined)
    Keyboard.dismiss()
    try {
      // iOS only offers a square crop. The cover preview uses the same frame as the public profile.
      const aspect: [number, number] | undefined = field === 'avatar' ? [1, 1]
        : Platform.OS === 'android' ? [Math.round(width), Math.round(coverHeight)] : undefined
      const photo = await pickPhoto(aspect)
      if (photo) {
        if (field === 'cover' && (photo.uri !== coverUri || imageState === 'failed')) {
          setCoverStatus(undefined)
          if (photo.uri === coverUri && imageState === 'failed') setCoverAttempt((attempt) => attempt + 1)
        }
        edit({ [field]: photo })
      }
    } catch {
      setFailure({ action: field })
    }
    finally { picking.current = false; setChoosingPhoto(undefined) }
  }

  async function save() {
    if (!userId || !current || !enabled || saving.current || picking.current) return
    saving.current = true
    setBusy(true)
    setFailure(undefined)
    Keyboard.dismiss()
    try {
      const body = new FormData()
      body.append('userId', String(userId))
      body.append('username', draft.name == null ? current.username ?? '' : name.trim())
      body.append('description', draft.description == null ? current.description ?? '' : description.trim())
      if (avatar) appendPhoto(body, 'avatar', avatar)
      if (cover) appendPhoto(body, 'bgImage', cover)
      const result = await api<boolean | { code?: number }>('/updateProfile', { method: 'POST', body })
      assertSuccess(result)
      if (result !== true && (!result || ![200, 0].includes(result.code ?? -1))) throw new Error(t('保存失败，请重试', 'Could not save changes. Try again.'))
      saved.current = true
      const fields = {
        ...(draft.name != null && name.trim() !== current.username?.trim() ? { username: name.trim() } : {}),
        ...(draft.description != null && description.trim() !== (current.description || '').trim() ? { description: description.trim() } : {}),
        ...(avatar ? { avatar: avatar.uri } : {}),
        ...(cover ? { bgImage: cover.uri } : {}),
      }
      applySavedProfile(userId, fields)
      back()
      if (fields.username != null || fields.description != null || avatar) void refresh().catch(() => {})
    } catch (error) {
      setFailure({ action: 'save', invalidBio: error instanceof ApiError && error.status === 422 })
    }
    finally { saving.current = false; setBusy(false) }
  }

  const coverWorking = choosingPhoto === 'cover' || (busy && !!cover)
  const coverState = coverUri ? imageState === 'ready' ? 'preview' : imageState ?? 'loading'
    : waitingForProfile ? 'loading' : current ? 'empty' : 'profile-error'
  const coverMessage = {
    failed: t('背景图加载失败', 'Could not load the cover photo'),
    loading: !coverUri ? t('正在读取背景图…', 'Finding the cover photo…')
      : localCover ? t('正在生成预览…', 'Preparing preview…') : t('正在加载背景图…', 'Loading cover photo…'),
    preview: cover ? t('新背景图预览', 'New cover photo preview') : undefined,
    empty: t('尚未设置背景图', 'No cover photo yet'),
    'profile-error': t('暂未读取到背景图', 'Cover photo unavailable'),
  }[coverState]
  const failureText = !failure ? undefined : failure.action === 'save'
    ? failure.invalidBio ? t('请修改个人简介后重试。', 'Edit your bio and try again.')
      : t('修改还在，可以再试一次。', 'Your edits are still here. You can try again.')
    : failure.action === 'cover' ? t('未能读取背景照片，请再选一次。', 'Could not read the cover photo. Choose it again.')
      : t('未能读取头像照片，请再选一次。', 'Could not read the profile photo. Choose it again.')
  return <Page footer>
    <Stack.Screen options={{ title: t('编辑个人资料', 'Edit Profile'), headerRight: () => <Pressable accessibilityRole="button" testID="edit-profile-save"
      accessibilityLabel={busy ? t('正在保存个人资料', 'Saving Profile') : t('保存', 'Save')}
      accessibilityState={{ disabled: !enabled, busy }} disabled={!enabled} onPress={() => void save()} style={styles.headerAction}>
      {busy ? <ActivityIndicator accessible={false} size="small" color={p.green} />
        : <Text style={[styles.save, { color: enabled ? p.green : p.tertiary }]}>{t('保存', 'Save')}</Text>}
    </Pressable> }} />
    {ready && !userId ? <AccountRetry title={t('请先登录', 'Sign in to edit your profile')}
      label={t('登录', 'Sign In')} retry={() => { requireUser() }} style={styles.full} />
      : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View>
          {userId ? <ProfileCover key={coverAttempt} height={coverHeight} userId={userId} name={name}
            avatar={avatar?.uri ?? base?.avatar} cover={coverSource} localAvatar={!!avatar || profile.localAvatar}
            localCover={localCover} coverRatio={coverRatio} showInitial={false}
            onCoverStatus={(uri, status) => setCoverStatus((previous) => previous?.uri === uri && previous.status === status
              ? previous : { uri, status })} />
            : <View style={{ height: coverHeight, backgroundColor: p.raised }} />}
          {!!coverMessage && <View style={[styles.coverStatus, !!userId && styles.artworkStatus]} testID={'edit-profile-cover-' + coverState}>
            {coverState === 'loading' && <ActivityIndicator accessible={false} size="small" color={userId ? '#fff' : p.secondary} />}
            <Text accessibilityLiveRegion="polite" style={[styles.coverStatusText, { color: userId ? '#fff' : p.secondary }]}>{coverMessage}</Text>
            {imageState === 'failed' && !cover && <Pressable accessibilityRole="button" accessibilityLabel={t('重试加载背景图', 'Retry Loading Cover Photo')}
              disabled={busy || !!choosingPhoto} hitSlop={8} style={styles.coverRetry}
              onPress={() => { setCoverStatus(undefined); setCoverAttempt((attempt) => attempt + 1) }}>
              <Icon name="refresh-outline" size={17} color="#fff" />
            </Pressable>}
          </View>}
          <Pressable accessibilityRole="button" accessibilityLabel={coverWorking ? undefined : coverLabel}
            accessibilityState={{ busy: coverWorking, disabled: !userId || busy || !!choosingPhoto }}
            disabled={!userId || busy || !!choosingPhoto} onPress={() => void choosePhoto('cover')}
            style={({ pressed }) => [styles.coverTarget, pressed && styles.pressed]}>
            <View style={styles.coverButton}>
              {coverWorking ? <ActivityIndicator accessible={false} color="#fff" size="small" /> : <Icon name="image-outline" size={16} color="#fff" />}
              <Text style={styles.coverButtonText}>{choosingPhoto === 'cover' ? t('正在准备图片…', 'Preparing photo…')
                : coverWorking ? t('正在保存背景图…', 'Saving cover…') : coverLabel}</Text>
            </View>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('更换头像', 'Change Profile Photo')} accessibilityState={{ busy: choosingPhoto === 'avatar' }}
          disabled={!userId || busy || !!choosingPhoto}
          style={({ pressed }) => [styles.avatarButton, { borderColor: p.background, backgroundColor: p.raised }, pressed && styles.pressed]}
          onPress={() => void choosePhoto('avatar')}>
          {!!userId && <Avatar uri={avatar?.uri ?? base?.avatar} name={name} userId={userId} size={76} local={!!avatar || profile.localAvatar} />}
          <View style={[styles.avatarAction, { backgroundColor: p.green, borderColor: p.background }]}>
            {choosingPhoto === 'avatar' || (busy && avatar) ? <ActivityIndicator accessible={false} size="small" color="#fff" />
              : <Icon name="person-outline" size={13} color="#fff" />}
          </View>
        </Pressable>
        {busy && !cover && <View style={styles.notice} testID="edit-profile-saving">
          <Text accessibilityLiveRegion="polite" style={[styles.noticeText, { color: p.secondary }]}>{t('正在保存修改…', 'Saving changes…')}</Text>
        </View>}
        {!current && (!waitingForProfile || changed) && <View style={styles.notice} accessibilityState={{ busy: waitingForProfile }}>
          <Text accessibilityLiveRegion="polite" style={[styles.noticeText, { color: p.secondary }]}>
            {waitingForProfile ? t('正在读取资料…', 'Loading profile…')
              : t('资料加载失败，重试后即可保存修改。', 'Could not load your profile. Try again before saving.')}
          </Text>
          {!waitingForProfile && <Pressable accessibilityRole="button" onPress={() => void profile.reload()} style={styles.noticeAction}>
            <Text style={[styles.noticeActionText, { color: p.green }]}>{t('重试加载', 'Retry')}</Text>
          </Pressable>}
        </View>}
        {!!failure && <View testID={failure.action === 'save' ? 'edit-profile-save-error' : 'edit-profile-pick-error'} style={styles.notice}>
          <View style={styles.failureCopy}>
            <Text accessibilityLiveRegion="polite" style={[styles.noticeActionText, { color: p.danger }]}>
              {failure.action === 'save' ? t('保存失败', 'Could Not Save') : t('未能选取图片', 'Could Not Select Photo')}
            </Text>
            <Text style={[styles.noticeText, { color: p.secondary }]}>{failureText}</Text>
          </View>
          <Pressable accessibilityRole="button" style={styles.noticeAction}
            onPress={() => { if (failure.action === 'save') void save(); else void choosePhoto(failure.action) }}>
            <Text style={[styles.noticeActionText, { color: p.green }]}>{failure.action === 'save'
              ? t('重试保存', 'Retry Save') : t('重新选图', 'Choose Again')}</Text>
          </Pressable>
        </View>}
        <View style={[styles.row, { borderBottomColor: p.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
          <Text style={[styles.label, { color: p.tertiary }]}>{t('昵称', 'Name')}</Text>
          <TextInput value={name} onChangeText={(value) => edit({ name: value })} editable={!!userId && !busy}
            accessibilityLabel={t('昵称', 'Display Name')} maxLength={10} allowFontScaling={allowFontScaling}
            placeholder={t('取个昵称吧', 'Choose a display name')} placeholderTextColor={p.tertiary} style={[styles.field, { color: p.foreground }]} />
          <Text style={[styles.count, { color: p.tertiary }]}>{formatNumber(name.length)}/{formatNumber(10)}</Text>
        </View>
        <View style={[styles.row, styles.multilineRow]}>
          <Text style={[styles.label, { color: p.tertiary }]}>{t('简介', 'Bio')}</Text>
          <TextInput value={description} onChangeText={(value) => edit({ description: value })} editable={!!userId && !busy}
            multiline maxLength={30} allowFontScaling={allowFontScaling}
            onContentSizeChange={({ nativeEvent }) => setDescriptionHeight(Math.max(22, Math.min(66, Math.ceil(nativeEvent.contentSize.height))))}
            placeholder={t('一句话描述自己', 'Tell us about yourself')} placeholderTextColor={p.tertiary} accessibilityLabel={t('简介', 'Bio')}
            style={[styles.field, { minHeight: descriptionHeight, color: p.foreground, textAlignVertical: 'top' }]} />
          {!!description.length && <Text style={[styles.count, { color: p.tertiary }]}>{formatNumber(description.length)}/{formatNumber(30)}</Text>}
        </View>
      </ScrollView>}
  </Page>
}

const styles = StyleSheet.create({
  full: { flex: 1 },
  content: { paddingBottom: 16 },
  headerAction: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  save: { fontSize: 16, fontWeight: '600' },
  coverStatus: { position: 'absolute', top: 16, left: 16, maxWidth: '85%', borderRadius: 16,
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10 },
  artworkStatus: { backgroundColor: '#0009' },
  coverStatusText: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: '500' },
  coverRetry: { minWidth: 24, minHeight: 24, alignItems: 'center', justifyContent: 'center' },
  coverTarget: { position: 'absolute', bottom: 8, right: 12, minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  coverButton: { borderRadius: 20, minHeight: 32, paddingHorizontal: 12, paddingVertical: 6, gap: 5,
    alignItems: 'center', flexDirection: 'row', backgroundColor: '#0009' },
  coverButtonText: { color: '#fff', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  avatarButton: { width: 80, height: 80, borderWidth: 2, borderRadius: 40, alignSelf: 'flex-start',
    marginTop: -38, marginLeft: 16, marginBottom: 8 },
  avatarAction: { position: 'absolute', bottom: -1, right: -1, width: 26, height: 26, borderRadius: 13,
    borderWidth: 2, justifyContent: 'center', alignItems: 'center' },
  notice: { marginHorizontal: 16, minHeight: 44, gap: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  failureCopy: { flexShrink: 1, paddingVertical: 6 },
  noticeText: { fontSize: 13, lineHeight: 19, flexShrink: 1 },
  noticeAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  noticeActionText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, marginHorizontal: 16 },
  multilineRow: { alignItems: 'flex-start' },
  label: { width: 60, fontSize: 16, lineHeight: 22, fontWeight: '500' },
  field: { flex: 1, minWidth: 0, minHeight: 22, padding: 0, fontSize: 15, lineHeight: 22 },
  count: { marginLeft: 8, fontSize: 12, lineHeight: 22 },
  pressed: { opacity: 0.65 },
})
