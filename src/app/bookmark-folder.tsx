import { BackButton, stackBackButton } from '../components/BackButton'
import { Stack, router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Alert, FlatList, Pressable, TextInput, View } from 'react-native'
import { ArticleCard } from '../components/ArticleCard'
import { Button, Icon, IconButton, MenuRow, Page, Text, back } from '../components/ui'
import { api, assertSuccess, message, type Article } from '../lib/api'
import { useResource } from '../lib/resource'
import { useI18n } from '../lib/i18n'
import { useAllowTextScaling, usePalette } from '../lib/state'
import { AccountEmpty, AccountListFooter, AccountLoading, AccountRetry } from '../screens/AccountListStates'
import { ProfileBookmarkDetail } from '../screens/ProfileBookmarkDetail'

type Folder = { id: number; name: string; articleCount: number; description?: string }
type Bookmark = { article: Article; entries?: { folderId: number }[] }

export default function BookmarkFolderRoute() {
  const { userId, folderId, name, description } = useLocalSearchParams<{ userId?: string; folderId?: string; name?: string; description?: string }>()
  const owner = Number(userId)
  const folder = Number(folderId)
  if (Number.isSafeInteger(owner) && owner > 0 && Number.isSafeInteger(folder) && folder >= 0) {
    return <ProfileBookmarkDetail key={`${owner}:${folder}`} userId={owner} folderId={folder} name={name} description={description} />
  }
  return <BookmarkFolders />
}

function BookmarkFolders() {
  const { articleId, recommId } = useLocalSearchParams<{ articleId?: string; recommId?: string }>()
  const p = usePalette()
  const { t, locale, formatNumber } = useI18n()
  const allowFontScaling = useAllowTextScaling()
  const [folder, setFolder] = useState<Folder>()
  const [selected, setSelected] = useState<number[]>([])
  const [editing, setEditing] = useState<Folder | 'new'>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [pageSize, setPageSize] = useState(30)
  const folders = useResource<Folder[]>('/bookmarks/names')
  const items = useResource<Bookmark[]>(articleId ? null : '/bookmarks?pageNo=1&pageSize=' + pageSize + (folder ? '&folderId=' + folder.id : ''))

  async function saveBookmark() {
    if (!articleId || busy) return
    setBusy(true)
    try {
      assertSuccess(await api('/bookmarks/' + Number(articleId), { method: 'PUT', body: { folderIds: selected, recommId } }))
      router.back()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }

  async function saveFolder() {
    if (!editing || !name.trim() || busy) return
    setBusy(true)
    try {
      const suffix = editing === 'new' ? '' : '/' + editing.id
      assertSuccess(await api('/bookmarks/names' + suffix, { method: editing === 'new' ? 'POST' : 'PUT', body: { name: name.trim() } }))
      setEditing(undefined)
      await folders.reload()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }
  function manage(entry: Folder) {
    Alert.alert(entry.name, undefined, [
      { text: t('重命名', 'Rename'), onPress: () => { setName(entry.name); setEditing(entry) } },
      { text: t('删除文件夹', 'Delete Folder'), style: 'destructive', onPress: () => Alert.alert(t('删除收藏文件夹？', 'Delete this bookmark folder?'), entry.name, [
        { text: t('取消', 'Cancel'), style: 'cancel' },
        { text: t('删除', 'Delete'), style: 'destructive', onPress: async () => {
          try { assertSuccess(await api('/bookmarks/names/' + entry.id, { method: 'DELETE' })); await folders.reload() }
          catch (error) { Alert.alert(message(error, locale)) }
        } },
      ]) },
      { text: t('取消', 'Cancel'), style: 'cancel' },
    ])
  }

  const header = <View>
    {!articleId && !folder && <MenuRow title={t('全部收藏', 'All Bookmarks')} onPress={() => { setPageSize(30); void items.reload() }} />}
    {!folder && (folders.value || []).map((entry) => <Pressable key={entry.id}
      accessibilityRole={articleId ? 'checkbox' : 'button'} accessibilityState={articleId ? { checked: selected.includes(entry.id) } : undefined}
      onPress={() => {
        if (articleId) setSelected((ids) => ids.includes(entry.id) ? ids.filter((id) => id !== entry.id) : [...ids, entry.id])
        else { setPageSize(30); setFolder(entry) }
      }} onLongPress={articleId ? undefined : () => manage(entry)}
      style={{ flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 52, borderBottomWidth: 0.5, borderColor: p.border, paddingHorizontal: 16 }}>
      <Icon name="folder-outline" size={20} />
      <Text style={{ flex: 1, fontSize: 16 }}>{entry.name}</Text>
      {articleId ? <Icon name={selected.includes(entry.id) ? 'checkmark-circle' : 'ellipse-outline'} color={p.green} />
        : <Text style={{ color: p.secondary }}>{entry.articleCount == null ? undefined : formatNumber(entry.articleCount)}</Text>}
    </Pressable>)}
    {!folder && folders.loading && !folders.value && <AccountLoading />}
    {!folder && !!folders.error && <AccountRetry compact title={t('收藏夹加载失败', 'Could Not Load Folders')} retry={folders.reload} />}
    {!!articleId && !editing && !folders.loading && !folders.error && !folders.value?.length &&
      <AccountEmpty variant="plain">{t('还没有收藏夹，新建一个吧', 'Create your first bookmark folder.')}</AccountEmpty>}
    {editing && <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, gap: 8 }}>
      <TextInput autoFocus value={name} onChangeText={setName} accessibilityLabel={t('文件夹名称', 'Folder Name')}
        placeholder={t('文件夹名称', 'Folder name')} placeholderTextColor={p.tertiary}
        allowFontScaling={allowFontScaling}
        style={{ flex: 1, color: p.foreground, backgroundColor: p.raised, borderRadius: 8, padding: 12, fontSize: 16 }} />
      <Button label={t('保存', 'Save')} disabled={!name.trim() || busy} onPress={() => void saveFolder()} />
    </View>}
  </View>
  return <Page footer>
    <Stack.Screen options={{
      title: articleId ? t('收藏到', 'Save To') : folder?.name || t('我的收藏', 'My Bookmarks'),
      headerLeft: folder ? () => <BackButton label={t('返回收藏文件夹', 'Back to Bookmark Folders')}
        onPress={() => { setFolder(undefined); setPageSize(30) }} /> : stackBackButton,
      headerRight: () => <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {!folder && <IconButton name="add" label={t('新建文件夹', 'New Folder')} onPress={() => { setName(''); setEditing('new') }} />}
        {!!articleId && <Button secondary label={t('完成', 'Done')} disabled={busy || folders.loading} onPress={() => void saveBookmark()} />}
      </View>,
    }} />
    {articleId
      ? <FlatList data={[]} ListHeaderComponent={header} renderItem={null} keyboardShouldPersistTaps="handled" />
      : <FlatList data={items.value || []} keyExtractor={({ article }) => String(article.articleId)}
        renderItem={({ item }) => <ArticleCard article={item.article} />}
        ListHeaderComponent={header} keyboardShouldPersistTaps="handled"
        ListEmptyComponent={items.loading ? <AccountLoading /> : items.error ? <AccountRetry compact title={t('加载失败', 'Could Not Load Bookmarks')} retry={items.reload} /> : <AccountEmpty />}
        ListFooterComponent={items.value?.length ? <AccountListFooter loading={items.loading}
          hasMore={items.value.length >= pageSize} onRetry={items.error ? items.reload : undefined} /> : undefined}
        onEndReachedThreshold={0.25} onEndReached={() => { if (!items.loading && !items.error && (items.value?.length || 0) >= pageSize) setPageSize(pageSize + 30) }} />}
    {!!articleId && <View style={{ padding: 16 }}><Button secondary label={t('取消', 'Cancel')} onPress={back} /></View>}
  </Page>
}
