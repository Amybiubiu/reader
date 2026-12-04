import { Stack } from 'expo-router'
import { useState } from 'react'
import { Alert, FlatList, Pressable, Share, StyleSheet, TextInput, View } from 'react-native'
import { ArticleCard } from '../components/ArticleCard'
import { BackButton } from '../components/BackButton'
import { Button, Icon, Page, Text, back } from '../components/ui'
import { api, assertSuccess, message, origin } from '../lib/api'
import { useAllowTextScaling, usePalette, useSession } from '../lib/state'
import { AccountEmpty, AccountListFooter, AccountLoading, AccountRetry } from './AccountListStates'
import { profileItemKey, profileTabs, useProfileActivity } from './useProfileActivity'
import { useI18n } from '../lib/i18n'

export function ProfileBookmarkDetail({ userId, folderId, name: initialName, description: initialDescription }: {
  userId: number; folderId: number; name?: string; description?: string
}) {
  const { locale, t } = useI18n()
  const p = usePalette()
  const allowFontScaling = useAllowTextScaling()
  const { user, ready } = useSession()
  const own = user?.userId === userId
  const [name, setName] = useState(initialName || '')
  const [description, setDescription] = useState(initialDescription || '')
  const [edit, setEdit] = useState<{ name: string; description: string }>()
  const [busy, setBusy] = useState(false)
  const activity = useProfileActivity(ready ? userId : undefined, user?.userId, profileTabs[2], own, folderId)
  const rows = activity.rows ?? []
  const title = name || t('我的收藏', 'Saved articles')
  const heroBackground = p.dark ? '#294333' : '#38a667'
  const heroForeground = p.dark ? p.foreground : '#fff'

  function share() {
    const params = new URLSearchParams({ userId: String(userId), folderId: String(folderId), name, description })
    void Share.share({ message: title + '\n' + origin + '/reed/bookmark-folder?' + params.toString() }).catch((error) => Alert.alert(message(error, locale)))
  }

  async function save() {
    if (!edit || !edit.name.trim() || busy) return
    const next = { name: edit.name.trim(), description: edit.description.trim() }
    setBusy(true)
    try {
      assertSuccess(await api('/bookmarks/names/' + folderId, { method: 'PUT', body: next }))
      setName(next.name)
      setDescription(next.description)
      setEdit(undefined)
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }

  async function remove() {
    if (busy) return
    setBusy(true)
    try {
      assertSuccess(await api('/bookmarks/names/' + folderId, { method: 'DELETE' }))
      back()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }

  function manage() {
    if (busy) return
    Alert.alert(title, undefined, [
      { text: t('编辑收藏夹', 'Edit folder'), onPress: () => setEdit({ name, description }) },
      { text: t('删除收藏夹', 'Delete folder'), style: 'destructive', onPress: () => Alert.alert(t('删除收藏夹', 'Delete folder'), t('删除后，里面的文章会移动到我的收藏。', 'Articles in this folder will move to Saved articles.'), [
        { text: t('取消', 'Cancel'), style: 'cancel' }, { text: t('删除', 'Delete'), style: 'destructive', onPress: () => void remove() },
      ]) },
      { text: t('取消', 'Cancel'), style: 'cancel' },
    ])
  }

  return <Page footer>
    <Stack.Screen options={{ title: '', headerShadowVisible: false, headerStyle: { backgroundColor: heroBackground }, headerTintColor: heroForeground,
      headerLeft: ({ canGoBack }) => canGoBack ? <BackButton overPhoto /> : null,
      headerRight: () => <Pressable style={({ pressed }) => [styles.share, pressed && styles.pressed]}
        accessibilityRole="button" accessibilityLabel={t('分享', 'Share')} onPress={share}>
        <Icon name="share-outline" size={23} color={heroForeground} />
      </Pressable> }} />
    <FlatList data={rows} keyExtractor={profileItemKey} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
      ListHeaderComponent={<View>
        <View style={[styles.hero, { backgroundColor: heroBackground }]}>
          <View style={styles.heroRow}>
            <Text accessibilityRole="header" style={[styles.title, { color: heroForeground }]}>{title}</Text>
            {own && !!name && <Pressable accessibilityRole="button" accessibilityLabel={t('编辑收藏夹', 'Edit folder')} hitSlop={8} onPress={manage}
              style={({ pressed }) => [styles.manage, pressed && styles.pressed]}>
              <Text style={[styles.manageText, { color: heroForeground }]}>{t('编辑', 'Edit')}</Text>
            </Pressable>}
          </View>
          <Text style={[styles.description, { color: p.dark ? '#d1e0ce' : '#ffffffb3' }]}>{description || t('暂无简介', 'No description yet')}</Text>
        </View>
        {edit && <View style={styles.edit}>
          <TextInput autoFocus value={edit.name} accessibilityLabel={t('收藏夹名称', 'Folder name')} placeholder={t('收藏夹名称', 'Folder name')} allowFontScaling={allowFontScaling}
            maxLength={12} onChangeText={(value) => setEdit({ ...edit, name: value })} placeholderTextColor={p.tertiary}
            style={[styles.input, { color: p.foreground, backgroundColor: p.raised }]} />
          <TextInput value={edit.description} accessibilityLabel={t('收藏夹描述', 'Folder description')} placeholder={t('添加收藏夹描述（可选）', 'Add a folder description (optional)')} allowFontScaling={allowFontScaling}
            multiline onChangeText={(value) => setEdit({ ...edit, description: value })} placeholderTextColor={p.tertiary}
            style={[styles.input, { color: p.foreground, backgroundColor: p.raised }]} />
          <View style={styles.editActions}>
            <Button secondary label={t('取消', 'Cancel')} disabled={busy} onPress={() => setEdit(undefined)} />
            <Button label={t('保存', 'Save')} disabled={busy || !edit.name.trim()} onPress={() => void save()} />
          </View>
        </View>}
      </View>}
      ListEmptyComponent={!ready || activity.loading ? <AccountLoading />
        : activity.error ? <AccountRetry compact title={t('加载失败', 'Couldn’t load content')} retry={activity.retry} /> : <AccountEmpty />}
      ListFooterComponent={rows.length > 0 ? <AccountListFooter loading={activity.loading && !activity.refreshing}
        hasMore={activity.hasMore} onRetry={activity.error ? activity.retry : undefined} /> : undefined}
      renderItem={({ item }) => 'comment' in item ? null : <ArticleCard article={'article' in item ? item.article : item} profile />}
      refreshing={activity.refreshing} onRefresh={activity.reload} onEndReachedThreshold={0.4}
      onEndReached={() => { if (rows.length && activity.hasMore && !activity.loading && !activity.error) void activity.load() }} />
  </Page>
}

const styles = StyleSheet.create({
  hero: { paddingHorizontal: 15, paddingTop: 14, paddingBottom: 20, marginBottom: 12 },
  heroRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 },
  title: { flex: 1, fontSize: 26, fontWeight: '600', lineHeight: 34 },
  description: { marginTop: 8, fontSize: 14, lineHeight: 20 },
  share: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  manage: { minWidth: 50, borderWidth: 1, borderColor: '#fff9', borderRadius: 14, paddingVertical: 3, paddingHorizontal: 10, alignItems: 'center' },
  manageText: { fontSize: 14, lineHeight: 20 },
  edit: { gap: 8, paddingHorizontal: 15, paddingBottom: 15 },
  input: { borderRadius: 8, padding: 12, fontSize: 16 },
  editActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  pressed: { opacity: 0.7 },
})
