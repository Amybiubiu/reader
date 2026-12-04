import { BackButton, backButtonInset, backButtonSize } from '../components/BackButton'
import { usePreventRemove } from '@react-navigation/native'
import { File, Paths } from 'expo-file-system'
import { Image } from 'expo-image'
import { Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, FlatList, Keyboard, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { normalizeSources, type SourceListResponse } from '../components/SubscriptionList'
import { Icon, Page, Text, back } from '../components/ui'
import { api, assertSuccess, message, webUrl } from '../lib/api'
import { useResource } from '../lib/resource'
import { useAllowTextScaling, usePalette, useSession } from '../lib/state'
import { AccountLoading, AccountRetry } from '../screens/AccountListStates'
import {
  DiscoverySource, SubscriptionCategory, SubscriptionDiscovery,
  type CuratedSubscription, type SubscriptionSelections, type SubscriptionTopic,
} from '../screens/SubscriptionDiscovery'
import { useI18n } from '../lib/i18n'

const opmlMimeTypes = ['text/x-opml', 'text/xml', 'application/xml']
const maximumOpmlSize = 20 * 1024 * 1024

function isOpmlDocument(value: string) {
  const xml = value.replace(/^\s*(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*/i, '')
  return /^<opml[\s>]/i.test(xml)
}

export default function AddSubscription() {
  const { user } = useSession()
  return <SubscriptionScreen key={user?.userId ?? 'guest'} />
}

function subscriptionStatus(raw: string | undefined, chinese: string, english: string): [string, string] {
  return [raw || chinese, raw && !/\p{Script=Han}/u.test(raw) ? raw : english]
}

function SubscriptionScreen() {
  const { locale, t, formatNumber } = useI18n()
  const p = usePalette()
  const allowFontScaling = useAllowTextScaling()
  const { requireUser, user } = useSession()
  const { top, left, right } = useSafeAreaInsets()
  const params = useLocalSearchParams<{ mode?: string }>()
  const directRss = params.mode === 'rss'
  const [mode, setMode] = useState<'home' | 'category' | 'rss'>(directRss ? 'rss' : 'home')
  const [keyword, setKeyword] = useState('')
  const [search, setSearch] = useState<{ keyword: string; submission: number }>()
  const [category, setCategory] = useState<SubscriptionTopic>()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [taskId, setTaskId] = useState('')
  const [statusCopy, setStatus] = useState<[string, string]>()
  const status = statusCopy ? t(...statusCopy) : ''
  const [rssResult, setRssResult] = useState<SourceListResponse>()
  const [fileName, setFileName] = useState('')
  const [readingFile, setReadingFile] = useState(false)
  const [opmlPreview, setOpmlPreview] = useState(false)
  const [followingAll, setFollowingAll] = useState(false)
  const [followChanges, setFollowChanges] = useState<Record<number, boolean>>({})
  const [showLinkGuide, setShowLinkGuide] = useState(false)
  const scrollOffset = useRef(0)
  const submitting = useRef(false)
  const pickingFile = useRef(false)
  const batching = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const curated = useResource<CuratedSubscription[]>(directRss ? null : '/follow/opml/shares')
  const groups = useMemo(() => Array.isArray(curated.value) ? curated.value.filter((group) => !!group?.shareId) : [], [curated.value])
  const selections: SubscriptionSelections = {
    changed: followChanges,
    onChange: (userId, hasFollow) => setFollowChanges((changes) => ({ ...changes, [userId]: hasFollow })),
  }
  const nestedMode = mode !== 'home' && !directRss
  usePreventRemove(nestedMode, () => setMode('home'))

  function goBack() {
    Keyboard.dismiss()
    if (nestedMode) setMode('home')
    else back()
  }

  function clearSearch() {
    setKeyword('')
    setSearch(undefined)
  }

  function submitSearch() {
    const term = keyword.trim()
    if (!term) { clearSearch(); return }
    Keyboard.dismiss()
    setSearch((previous) => ({ keyword: term, submission: (previous?.submission ?? 0) + 1 }))
  }

  function openTopic(topic: SubscriptionTopic) {
    Keyboard.dismiss()
    setCategory(topic)
    setMode('category')
  }

  function openRss() {
    Keyboard.dismiss()
    setMode('rss')
    if (taskId || busy) return
    const input = keyword.trim() || search?.keyword || ''
    if (/^(https?:\/\/|www\.|[\w-]+(?:\.[\w-]+)+)/i.test(input)) {
      const link = /^https?:\/\//i.test(input) ? input : 'https://' + input
      setUrl(link)
      void subscribe(link)
    }
  }

  useEffect(() => {
    if (!taskId) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let attempts = 0
    async function check() {
      try {
        const progress = await api<{ status?: string; stage?: string; message?: string; msg?: string; error?: string; result?: SourceListResponse & { followed?: boolean } }>('/tap', { params: { taskId }, signal: controller.signal })
        const stage = (progress?.status || progress?.stage || '').toLowerCase()
        if (controller.signal.aborted) return
        if (['success', 'completed', 'done', 'failed', 'error'].includes(stage)) {
          const notice = progress?.error || progress?.message || progress?.msg
          setStatus(['failed', 'error'].includes(stage)
            ? subscriptionStatus(notice, '订阅接入失败', 'Couldn’t add the subscription')
            : subscriptionStatus(notice, '已找到信息源', 'Sources found'))
          setRssResult(progress?.result)
          setTaskId('')
          return
        }
      } catch (error) {
        if (controller.signal.aborted) return
        if (attempts > 2) { setStatus([message(error, 'zh-CN'), message(error, 'en')]); setTaskId(''); return }
      }
      attempts++
      if (attempts >= 30) {
        setStatus(['订阅仍在处理中，可以稍后查看我的关注', 'Subscription is still processing. Check Following again later.'])
        setTaskId(''); return
      }
      timer = setTimeout(() => void check(), 4000)
    }
    timer = setTimeout(() => void check(), 1500)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [taskId])

  async function subscribe(value = url) {
    if (submitting.current || taskId || !requireUser()) return
    const input = value.trim()
    const isOpml = isOpmlDocument(input)
    const link = /^https?:\/\//i.test(input) && webUrl(input)
    if (!isOpml && !link) { Alert.alert(t('请输入完整链接或 OPML 内容', 'Enter a complete link or paste your OPML content.')); return }
    const importing = isOpml || (link && (/\.opml(?:[?#].*)?$/i.test(link) || /\/follow\/subscription\//.test(link)))
    submitting.current = true
    Keyboard.dismiss()
    setBusy(true)
    setStatus(undefined)
    setRssResult(undefined)
    setOpmlPreview(!!importing)
    try {
      const result = await api<SourceListResponse & { taskId?: string; msg?: string }>(importing ? '/follow/opml/import' : '/tap',
        { method: 'POST', body: isOpml ? { opml: input } : importing ? { shareUrl: link } : { url: link } })
      assertSuccess(result)
      if (!importing && !result?.taskId) throw new Error(result?.msg || t('启动接入任务失败', 'Couldn’t start adding the subscription'))
      if (result?.taskId) setTaskId(result.taskId)
      else setRssResult(result)
      setStatus(result?.taskId ? ['正在接入订阅…', 'Adding subscription…']
        : result?.msg ? subscriptionStatus(result.msg, '', 'Subscriptions imported') : undefined)
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { submitting.current = false; setBusy(false) }
  }

  function cancelTask() {
    setTaskId('')
    setStatus(undefined)
  }

  async function selectOpmlFile() {
    if (pickingFile.current || submitting.current || taskId || !requireUser()) return
    // Web file choosers may omit the cancel event. Keep the entry usable for another selection.
    pickingFile.current = Platform.OS !== 'web'
    let cachedFile: File | undefined
    try {
      // Keep the picker off the startup path and open it within the web click event.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getDocumentAsync } = require('expo-document-picker') as typeof import('expo-document-picker')
      const result = await getDocumentAsync({ type: [...opmlMimeTypes, 'application/octet-stream'], copyToCacheDirectory: true, base64: false })
      if (result.canceled || !mounted.current) return
      const asset = result.assets[0]
      if (!asset) throw new Error(t('读取文件失败', 'Couldn’t read the file'))
      if (!asset.file) cachedFile = new File(asset.uri)
      if (!/\.(opml|xml)$/i.test(asset.name) && !opmlMimeTypes.includes(asset.mimeType || '')) {
        throw new Error(t('仅支持 OPML 或 XML 文件', 'Choose an OPML or XML file.'))
      }
      setReadingFile(true)
      const size = asset.file?.size ?? cachedFile?.size ?? asset.size
      if (!size) throw new Error(t('文件为空或无法读取', 'The file is empty or unreadable.'))
      if (size > maximumOpmlSize || (asset.size ?? 0) > maximumOpmlSize) throw new Error(t('文件超过 20 MB', 'The file exceeds 20 MB.'))
      const text = await (asset.file?.text() ?? cachedFile?.text())
      if (!text || !isOpmlDocument(text)) throw new Error(t('所选文件不是有效的 OPML 订阅列表', 'The selected file isn’t a valid OPML subscription list.'))
      if (!mounted.current) return
      setFileName(asset.name)
      setReadingFile(false)
      await subscribe(text)
    } catch (error) {
      if (mounted.current) Alert.alert(message(error, locale))
    } finally {
      pickingFile.current = false
      if (mounted.current) setReadingFile(false)
      if (cachedFile?.uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/'))) {
        try { cachedFile.delete() } catch {}
      }
    }
  }

  function clearLink() {
    setUrl('')
    setFileName('')
    setStatus(undefined)
    setRssResult(undefined)
    setOpmlPreview(false)
  }

  const rssRows = useMemo(() => normalizeSources(rssResult, !!(rssResult && 'followed' in rssResult && rssResult.followed)), [rssResult])
  const unfollowed = rssRows.filter((source) => source.userId !== user?.userId && !(followChanges[source.userId] ?? source.hasFollow))
  async function followAll() {
    if (batching.current || !unfollowed.length || !requireUser()) return
    batching.current = true
    setFollowingAll(true)
    const ids = unfollowed.map((source) => source.userId)
    try {
      assertSuccess(await api('/batchFollow', { method: 'POST', body: { followUserIds: ids } }))
      setFollowChanges((changes) => Object.assign({}, changes, Object.fromEntries(ids.map((id) => [id, true]))))
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { batching.current = false; setFollowingAll(false) }
  }

  const rssForm = <View style={styles.form}>
    <View style={[styles.rssInputRow, { backgroundColor: p.raised }]}>
      {fileName ? <Text numberOfLines={1} style={styles.fileName}>{fileName}</Text>
        : <TextInput value={url} onChangeText={setUrl} inputMode="url" autoCapitalize="none" autoCorrect={false}
        placeholder={t('粘贴链接、RSS 或者 OPML 内容', 'Paste a link, RSS feed, or OPML content')} accessibilityLabel={t('订阅链接', 'Subscription link')} placeholderTextColor={p.tertiary}
        allowFontScaling={allowFontScaling} editable={!busy && !taskId && !readingFile} returnKeyType="go" onSubmitEditing={() => void subscribe()}
        style={[styles.input, { color: p.foreground }]} />}
      {!!(url || fileName) && !taskId && !busy && !followingAll && <Pressable accessibilityRole="button"
        accessibilityLabel={fileName ? t('清除文件', 'Clear file') : t('清除链接', 'Clear link')} hitSlop={8} onPress={clearLink}>
        <Icon name="close-circle" size={17} color={p.tertiary} />
      </Pressable>}
      {((!fileName && !!url.trim()) || !!taskId) && <Pressable accessibilityRole="button"
        disabled={busy || readingFile} onPress={taskId ? cancelTask : () => void subscribe()}
        style={({ pressed }) => [styles.searchButton, pressed && styles.pressed]}>
        <Text style={[styles.searchAction, { color: p.green }]}>{taskId ? t('取消', 'Cancel') : t('确认', 'OK')}</Text>
      </Pressable>}
    </View>
    <View style={styles.rssHint}>
      <Text style={[styles.rssHintText, { color: p.tertiary }]}>{taskId ? t('处理中可关闭，后台继续处理', 'You can leave this screen while processing continues.') : t('支持博客、Newsletter、RSS、Atom 源及 OPML', 'Supports blogs, newsletters, RSS, Atom, and OPML.')}</Text>
      {!taskId && <Pressable accessibilityRole="button" accessibilityLabel={t('如何填写链接', 'Which link should I use?')} accessibilityState={{ expanded: showLinkGuide }}
        hitSlop={8} onPress={() => setShowLinkGuide((previous) => !previous)}>
        <Icon name="information-circle-outline" size={17} color={p.secondary} />
      </Pressable>}
    </View>
    {showLinkGuide && <View style={[styles.linkGuide, { backgroundColor: p.raised }]}>
      <Text style={styles.linkTitle}>{t('平台账号请优先用主页链接', 'Use the author or show page when possible')}</Text>
      <Text style={[styles.linkDescription, { color: p.secondary }]}>{t('订阅社交媒体、播客等平台内容时，优先粘贴作者或节目主页链接。没有主页链接时，再尝试文章、帖子或视频链接。', 'For social media, podcasts, and other platforms, paste the author or show page. If you can’t find one, use a link to an article, post, or video.')}</Text>
    </View>}
    {!url.trim() && !fileName && !busy && !taskId && !readingFile && !rssResult && <Pressable accessibilityRole="button"
      accessibilityLabel={t('上传 OPML 文件', 'Upload OPML file')} onPress={() => void selectOpmlFile()}
      style={({ pressed }) => [styles.uploadFile, { backgroundColor: p.raised }, pressed && styles.pressed]}>
      <Icon name="document-text-outline" color={p.secondary} size={19} />
      <Text style={styles.uploadFileText}>{t('上传 OPML 文件', 'Upload OPML file')}</Text>
    </Pressable>}
    {readingFile || busy || taskId
      ? <AccountLoading label={readingFile ? t('正在读取 OPML…', 'Reading OPML…') : status || (opmlPreview ? t('正在导入 OPML…', 'Importing OPML…') : t('正在处理…', 'Processing…'))} />
      : !!status && <Text accessibilityLiveRegion="polite" style={{ color: p.secondary }}>{status}</Text>}
    {opmlPreview && !!rssResult && <View style={styles.resultBar}>
      <Text style={styles.linkTitle}>{rssRows.length
        ? t(`找到 ${rssRows.length} 个信息源`, `Found ${formatNumber(rssRows.length)} ${rssRows.length === 1 ? 'source' : 'sources'}`)
        : t('未找到可导入的信息源', 'No sources available to import')}</Text>
      {unfollowed.length > 0 && <Pressable accessibilityRole="button" accessibilityState={{ disabled: followingAll, busy: followingAll }}
        disabled={followingAll} onPress={() => void followAll()} style={styles.searchButton}>
        <Text style={[styles.rssAction, { color: p.green }]}>{followingAll ? t('关注中…', 'Following…') : t('关注全部', 'Follow all')}</Text>
      </Pressable>}
    </View>}
    {rssRows.map((item) => <DiscoverySource key={item.userId} source={item} selections={selections} disabled={followingAll} />)}
  </View>

  return <Page footer>
    <Stack.Screen options={{ headerShown: false }} />
    <View style={[styles.searchHeader, { marginTop: top, paddingLeft: left + backButtonInset, paddingRight: right + 16 }]}>
      <BackButton onPress={goBack} />
      {mode === 'home' ? <>
      <View style={[styles.search, { backgroundColor: p.raised }]}>
        <Icon name="search-outline" size={19} color={p.tertiary} />
        <TextInput value={keyword} onChangeText={(value) => { setKeyword(value); if (!value.trim()) setSearch(undefined) }}
          placeholder={t('通过关键词、URL、RSS 来搜索', 'Search by keyword, URL, or RSS feed')} accessibilityLabel={t('搜索信息源', 'Search sources')} placeholderTextColor={p.tertiary}
          returnKeyType="search" onSubmitEditing={submitSearch} allowFontScaling={allowFontScaling}
          style={[styles.input, { color: p.foreground }]} />
        {!!keyword && <Pressable accessibilityRole="button" accessibilityLabel={t('清除搜索', 'Clear search')} hitSlop={8} onPress={clearSearch}>
          <Icon name="close-circle" size={17} color={p.tertiary} />
        </Pressable>}
      </View>
      <Pressable accessibilityRole="button" onPress={submitSearch} style={({ pressed }) => [styles.searchButton, pressed && styles.pressed]}>
        <Text style={[styles.searchAction, { color: p.green }]}>{t('搜索', 'Search')}</Text>
      </Pressable>
      </> : <View pointerEvents="none" style={styles.titleBox}>
        <Text accessibilityRole="header" dynamicTypeRamp="headline" style={styles.title}>{mode === 'category' ? t('分类找信息源', 'Browse by category') : t('添加信息源', 'Add a source')}</Text>
      </View>}
    </View>
    {mode === 'category' && category ? <SubscriptionCategory topic={category} select={setCategory} selections={selections} />
      : mode === 'rss' ? <ScrollView keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="never">{rssForm}</ScrollView>
        : search ? <SubscriptionResults key={search.submission} keyword={search.keyword} openRss={openRss} selections={selections} />
          : <SubscriptionDiscovery groups={groups} loading={curated.loading} error={curated.error} retry={curated.reload}
            status={taskId ? t('上次提交的链接仍在处理中', 'Your previous link is still processing') : status} openTopic={openTopic} openRss={openRss}
            scrollOffset={scrollOffset.current} saveOffset={(offset) => { scrollOffset.current = Math.max(0, offset) }} selections={selections} />}
  </Page>
}

function SubscriptionResults({ keyword, openRss, selections }: { keyword: string; openRss: () => void; selections: SubscriptionSelections }) {
  const { t } = useI18n()
  const p = usePalette()
  const results = useResource<SourceListResponse>('/follow/search?limit=20&keyword=' + encodeURIComponent(keyword))
  const rows = useMemo(() => normalizeSources(results.value), [results.value])

  return <FlatList data={rows} keyExtractor={(item) => String(item.userId)} keyboardShouldPersistTaps="handled"
    renderItem={({ item }) => <DiscoverySource source={item} selections={selections} />}
    ListHeaderComponent={rows.length ? <Text style={[styles.resultTitle, { color: p.tertiary }]}>{t('搜索结果', 'Search results')}</Text> : undefined}
    ListEmptyComponent={results.loading ? <AccountLoading style={styles.loading} label={t('正在搜索信息源', 'Searching sources')} />
      : results.error ? <AccountRetry title={t('搜索失败，请稍后再试', 'Search failed. Please try again later.')} retry={results.reload} label={t('重新搜索', 'Search again')} compact style={styles.failure} />
        : <View style={styles.empty}>
          <View style={styles.emptyBody}>
            <Image accessible={false} source={require('../../assets/reed/icons/subscription-search-empty.png')}
              style={styles.emptyIcon} contentFit="contain" tintColor={p.dark ? p.secondary : undefined} />
            <Text accessibilityRole="header" style={styles.emptyTitle}>{t('暂未找到信息源', 'No sources found')}</Text>
            <Text style={[styles.emptyDescription, { color: p.tertiary }]}>{t('换个关键词、网站名或链接再试试', 'Try a different keyword, site name, or link.')}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={openRss}
            style={({ pressed }) => [styles.rssEntry, { backgroundColor: p.raised }, pressed && styles.pressed]}>
            <Text style={styles.rssAction}>{t('添加信息源、RSS或导入OPML', 'Add a source or RSS feed, or import OPML')}</Text>
          </Pressable>
        </View>} />
}

const styles = StyleSheet.create({
  searchHeader: { height: backButtonSize, flexDirection: 'row', alignItems: 'center', gap: 6 },
  titleBox: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '600', lineHeight: 24 },
  search: { flex: 1, minWidth: 0, minHeight: 39, borderRadius: 17, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 3 },
  input: { flex: 1, minWidth: 0, minHeight: 39, paddingVertical: 6, fontSize: 16 },
  searchButton: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
  searchAction: { fontSize: 16, lineHeight: 24 },
  form: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 12 },
  rssInputRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8, borderRadius: 12, minHeight: 44 },
  fileName: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '500' },
  uploadFile: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 42, borderRadius: 10, marginTop: 10 },
  uploadFileText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  resultBar: { minHeight: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rssHint: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  rssHintText: { flexShrink: 1, fontSize: 13, lineHeight: 19 },
  linkGuide: { padding: 12, gap: 5, borderRadius: 10 },
  linkTitle: { fontSize: 14, fontWeight: '600', lineHeight: 19 },
  linkDescription: { fontSize: 13, lineHeight: 19 },
  loading: { paddingVertical: 24 },
  failure: { paddingVertical: 36 },
  resultTitle: { marginHorizontal: 20, paddingTop: 10, paddingBottom: 8, fontSize: 13, lineHeight: 18, fontWeight: '500' },
  empty: { paddingTop: 52 },
  emptyBody: { paddingHorizontal: 32, alignItems: 'center' },
  emptyIcon: { width: 34, height: 34, marginBottom: 18, opacity: 0.72 },
  emptyTitle: { textAlign: 'center', fontSize: 15, lineHeight: 21, fontWeight: '600' },
  emptyDescription: { textAlign: 'center', marginTop: 8, fontSize: 13, lineHeight: 19 },
  rssEntry: { minHeight: 42, marginTop: 120, marginHorizontal: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rssAction: { textAlign: 'center', fontSize: 14, fontWeight: '500' },
  pressed: { opacity: 0.62 },
})
