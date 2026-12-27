import { Image } from 'expo-image'
import { router, useFocusEffect } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Animated, findNodeHandle, Platform, Pressable, Share, StyleSheet, View, useWindowDimensions,
  type FlatList, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AnchoredMenu, useReduceMotion, type MenuAction } from '../components/AnchoredMenu'
import { ArticleCard } from '../components/ArticleCard'
import { ArticleDetailLink } from '../components/ArticleDetailLink'
import { commentDate } from '../components/ArticleDiscussion'
import { BackButton, backButtonInset, backButtonSize } from '../components/BackButton'
import { GlassControlSurface, GlassPressable, hasProfileEdgeTail, hasSoftScrollEdgeStyle, SystemHomeChannelLabel, SystemHomeScrollEdge } from '../components/GlassControl'
import { LoginInline } from '../components/LoginInline'
import { NativeMenuButton, SystemGlassAction, hasNativeMenu, hasVocabularyGlassButton } from '../components/NativeMenuButton'
import { PullRefreshIndicator, usePullToRefresh } from '../components/PullToRefresh'
import { Avatar, Icon, MenuGlyph, Page, Text, openUrl } from '../components/ui'
import { useOfflineImage } from '../learning/offline-media'
import { isOfflineReadingSupported, openReadingStore } from '../learning/store'
import { ApiError, api, assertSuccess, message, origin, webUrl, type Article, type User } from '../lib/api'
import { useProfileResource, type ProfileDetails } from '../lib/profile-resource'
import { useResource } from '../lib/resource'
import { PaletteProvider, useAllowTextScaling, usePalette, useSession } from '../lib/state'
import { AccountLoading, AccountRetry } from './AccountListStates'
import { ProfileActivityList, type ProfileActivityItem, type ProfileListItem } from './ProfileActivityList'
import { ProfileBookmarkFolderRow, type BookmarkMode, type ProfileBookmarkFolder } from './ProfileBookmarks'
import { ProfileCommunity } from './ProfileCommunity'
import { ProfileAtmosphere, ProfileCover, SiteProfileAtmosphere, useProfilePalette } from './ProfileCover'
import { ProfileRating } from './ProfileRating'
import { SourceManagementSheet, type SourceManagementAction } from './SourceManagementSheet'
import { useProfileScrollOffsets } from './useProfileScrollOffsets'
import { usePagedTabs } from '../lib/usePagedTabs'
import { profileTabs, useProfileActivityStore,
  type ProfileTab as Tab, type ProfileComment } from './useProfileActivity'
import { useI18n } from '../lib/i18n'
import { WithoutNativeGlass, useNativeGlass } from '../lib/useNativeGlass'

type Account = ProfileDetails & {
  urlKey?: string
  descriptionZh?: string
  rss?: string[]
  avgRating?: number
  initialRating?: number
  myRating?: number
  canRate?: boolean
  ratingCount?: number
  ratingVisible?: boolean
  submitList?: Article[]
  blogroll?: { title?: string; url?: string; description?: string }[]
  importing?: boolean
  showImportButton?: boolean
  canConvertToNormal?: boolean
  rating?: number
  tempo?: string
}
const profileRefreshInterval = 15000
const profileSoftEdgeTail = 40
const siteHeaderHorizontalPadding = 16
const siteSubscriberAvatarSize = 28
const siteSubscriberAvatarGap = 7
const profileControlGap = 4
const siteSubscriberUnits = {
  en: [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']],
  'zh-CN': [[1e12, '万亿'], [1e8, '亿'], [1e4, '万']],
} as const

export function Profile({ id, mine = false, initialTab }: { id?: string; mine?: boolean; initialTab?: string }) {
  const { locale, t, formatNumber } = useI18n()
  const allowTextScaling = useAllowTextScaling()
  const basePalette = usePalette()
  const { top, bottom, left, right } = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const { user, ready, requireUser, signOut } = useSession()
  const routeId = Number(id)
  const userId = mine ? user?.userId : Number.isSafeInteger(routeId) && routeId > 0 ? routeId : undefined
  const own = !!userId && userId === user?.userId
  const profile = useProfileResource<Account>(userId, own, user?.userId)
  const value = profile.value?.userId ? profile.value : undefined
  const siteList = useRef<FlatList<ProfileListItem> | null>(null)
  const siteHeaderHeight = useRef(0)
  const bindSiteList = useCallback((list: FlatList<ProfileListItem> | null) => { siteList.current = list }, [])
  const site = value?.userType === 'SITE'
  const guest = mine && !user
  const hasVocabulary = isOfflineReadingSupported && own && !site
  const tabs = profileTabs
  const [tab, setTab] = useState<Tab>(() => tabs.find((item) => item.query === initialTab || item.id === initialTab) ?? tabs[1])
  const [bookmarkMode, setBookmarkMode] = useState<BookmarkMode>('articles')
  const [savedVisited, setSavedVisited] = useState(tab.id === 'saved')
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [focused, setFocused] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [communityOpen, setCommunityOpen] = useState(false)
  const [ratingOpen, setRatingOpen] = useState(false)
  const [managementAction, setManagementAction] = useState<SourceManagementAction>()
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState<string>()
  const [compactSiteHeader, setCompactSiteHeader] = useState(false)
  const siteHeaderCollapsed = useRef(false)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [tabsTop, setTabsTop] = useState<number>()
  const [pendingHeaderHeight, setPendingHeaderHeight] = useState<number>()
  const [tabsHeight, setTabsHeight] = useState(40)
  const [stickyTabs, setStickyTabs] = useState(false)
  const tabsArePinned = useRef(false)
  const [coverVisible, setCoverVisible] = useState(true)
  const coverIsVisible = useRef(true)
  const [coverScroll] = useState(() => new Animated.Value(0))
  const glass = useNativeGlass()
  const [siteScrollHost, setSiteScrollHost] = useState<number | null>(null)
  const [pagerScrollHost, setPagerScrollHost] = useState<number | null>(null)
  const handleScroll = useRef<(event: NativeSyntheticEvent<NativeScrollEvent>) => void>(() => {})
  const onScroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { y: coverScroll } } }], {
    useNativeDriver: Platform.OS !== 'web',
    listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => handleScroll.current(event),
  }), [coverScroll])
  const coverHeight = top + 100
  const coverStretch = useMemo(() => ({
    lift: coverScroll.interpolate({ inputRange: [-coverHeight, 0], outputRange: [-coverHeight / 2, 0], extrapolateRight: 'clamp' }),
    scale: coverScroll.interpolate({ inputRange: [-coverHeight, 0], outputRange: [2, 1], extrapolateRight: 'clamp' }),
  }), [coverScroll, coverHeight])
  const [refreshing, setRefreshing] = useState(false)
  const refreshLock = useRef(false)
  const reduced = useReduceMotion()
  const [loaderFor, setLoaderFor] = useState<number>()
  useEffect(() => {
    if (value || !profile.loading || !userId) return
    const delay = setTimeout(() => setLoaderFor(userId), 1300)
    return () => clearTimeout(delay)
  }, [profile.loading, userId, value])
  const blocked = useResource<boolean>(user && userId && !own ? '/hasBlockedUser?blockedUserId=' + userId : null)
  const [savedBlock, setSavedBlock] = useState<{ viewer: number; source: number; blocked: boolean }>()
  const account = user?.userId
  useEffect(() => {
    if (!isOfflineReadingSupported || !account || !userId || own) return
    let active = true
    void openReadingStore().then((store) => {
      if (!active) return
      const key = 'blocked:' + userId
      if (typeof blocked.value === 'boolean') store.saveOfflineResource(key, blocked.value, account)
      const cached = store.readOfflineResource<boolean>(key, account) === true
      setSavedBlock({ viewer: account, source: userId, blocked: cached })
    }).catch(() => {})
    return () => { active = false }
  }, [account, blocked.value, own, userId])
  const isBlocked = blocked.value ?? (savedBlock?.viewer === account && savedBlock?.source === userId && savedBlock?.blocked) === true
  const artwork = !isBlocked ? value : undefined
  const [failedCover, setFailedCover] = useState<string>()
  const [displayedCover, setDisplayedCover] = useState<string>()
  const [coverOpacity] = useState(() => new Animated.Value(0))
  const cover = artwork?.bgImage !== failedCover ? artwork?.bgImage : undefined
  const handleCoverStatus = useCallback((_: string, status: 'ready' | 'failed') => {
    if (status === 'failed') setFailedCover(cover)
    else setDisplayedCover(cover)
  }, [cover])
  const p = useProfilePalette(basePalette, {
    site,
    siteId: artwork?.userId,
    cover,
    avatar: artwork?.avatar,
    localCover: profile.localCover,
    localAvatar: profile.localAvatar,
  })
  const fadeLateCover = !own && !reduced && cover != null
  const coverReady = !fadeLateCover || displayedCover === cover
  useEffect(() => {
    if (!fadeLateCover || !p.hasCoverArtwork || !coverReady) {
      coverOpacity.setValue(0)
      return
    }
    const reveal = Animated.timing(coverOpacity, {
      toValue: 1, duration: 160, useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    })
    reveal.start()
    return () => reveal.stop()
  }, [cover, coverOpacity, coverReady, fadeLateCover, p.hasCoverArtwork])
  const ProfileEdge = glass ? SystemHomeScrollEdge : null
  const SiteEdge = glass && site && p.siteAtmosphere && !isBlocked ? SystemHomeScrollEdge : null
  const SiteEdgeLabel = SiteEdge ? SystemHomeChannelLabel : null
  const blockResolved = !user || own || blocked.value === false
  const direction = site ? 'followers' : 'followings'
  const relations = useResource<{ users?: User[]; total?: number }>(value && !own && !isBlocked
    ? '/profile/relations?userId=' + userId + '&direction=' + direction + '&pageNo=1&pageSize=11'
    : null)
  const relationUsers = relations.value?.users?.slice(0, 11) ?? []
  const moreRelations = (relations.value?.total ?? 0) - relationUsers.length
  const communityRating = (value?.ratingCount ?? 0) > 3 && Number.isFinite(value?.avgRating)
  const rating = value?.ratingVisible ? (communityRating ? value.avgRating : value.initialRating) : undefined
  const activityStore = useProfileActivityStore(isBlocked ? undefined : userId, user?.userId, own)
  const folders = useResource<ProfileBookmarkFolder[]>(savedVisited && value && userId && !isBlocked
    ? (own ? '/bookmarks/names' : '/users/' + userId + '/bookmarks/names') : null)
  const folderRows = useMemo(() => Array.isArray(folders.value) ? folders.value.map((folder) => ({ folder })) : [], [folders.value])
  const showTabs = !isBlocked && (hasVocabulary || (!!value && !site))
  // Keep the public-profile pager in place while the account type is still loading.
  const showProfilePager = showTabs || (!own && !!userId && !value && profile.loading && !isBlocked)
  const pagerHeaderHeight = showTabs ? tabsTop : pendingHeaderHeight
  const profileUnavailable = !value && !profile.loading
  const profileMissing = !profile.error || (profile.error instanceof ApiError && (profile.error.status === 404 || profile.error.status === 410))
  const compactHeight = top + 48
  const pinOffset = tabsTop == null ? undefined : Math.max(0, tabsTop - compactHeight + 1)
  const stickyOpacity = useMemo(() => pinOffset == null ? 0 : coverScroll.interpolate({
    inputRange: [Math.max(0, pinOffset - 24), pinOffset + 2], outputRange: [0, 1], extrapolate: 'clamp',
  }), [coverScroll, pinOffset])
  const expandedHeaderOpacity = useMemo(() => Animated.subtract(1, stickyOpacity), [stickyOpacity])
  const headerShift = useMemo(() => Animated.multiply(coverScroll, -1), [coverScroll])
  const tabShift = useMemo(() => !pinOffset || tabsTop == null ? tabsTop ?? 0 : coverScroll.interpolate({
    inputRange: [0, pinOffset], outputRange: [tabsTop, tabsTop - pinOffset], extrapolateRight: 'clamp',
  }), [coverScroll, pinOffset, tabsTop])
  const updateHeaderPosition = useCallback((y: number) => {
    const pinned = pinOffset != null && y >= pinOffset - 0.5
    if (pinned !== tabsArePinned.current) {
      tabsArePinned.current = pinned
      setStickyTabs(pinned)
    }
    const cover = y < (coverIsVisible.current ? 103 : 97)
    if (cover !== coverIsVisible.current) {
      coverIsVisible.current = cover
      setCoverVisible(cover)
    }
  }, [pinOffset])
  const { activate: activateOffset, alignNeighbors, bindings, changeMode, record, settle } = useProfileScrollOffsets({
    tabs, tab, bookmarkMode, pinOffset, viewportHeight, coverScroll, onHeaderOffset: updateHeaderPosition,
  })

  const activateTab = useCallback((next: Tab) => {
    activateOffset(next)
    if (next.id === 'saved') setSavedVisited(true)
    setTab(next)
  }, [activateOffset])

  const selectBookmarkMode = useCallback((mode: BookmarkMode) => {
    if (mode === bookmarkMode) return
    changeMode(mode)
    setBookmarkMode(mode)
  }, [bookmarkMode, changeMode])
  const savedList = useMemo(() => ({
    mode: bookmarkMode,
    rows: folderRows,
    loading: folders.loading,
    error: folders.error,
    retry: folders.reload,
    select: selectBookmarkMode,
  }), [bookmarkMode, folderRows, folders.error, folders.loading, folders.reload, selectBookmarkMode])

  const onPagerDrag = useCallback(() => alignNeighbors(), [alignNeighbors])
  const { underline, pagerRef, pagerProps, select: selectTab } = usePagedTabs({
    tabs, tab, width, enabled: focused && showTabs && tabsTop != null, reduced,
    activate: activateTab, onDragStart: onPagerDrag,
  })
  const bindPager = useCallback((pager: ScrollView | null) => {
    pagerRef.current = pager
    setPagerScrollHost(findNodeHandle(pager))
  }, [pagerRef])
  const activeScrollHost = focused && stickyTabs ? pagerScrollHost : null
  const accountId = value?.userId
  const viewerId = user?.userId
  const hasSiteAtmosphere = site && !isBlocked && p.siteAtmosphere != null
  const tintedProfile = site || p.atmosphere !== undefined
  const renderRow = useCallback(({ item }: { item: ProfileActivityItem }) => 'folder' in item
    ? <ProfileBookmarkFolderRow folder={item.folder} userId={accountId ?? 0} />
    : 'comment' in item ? <ProfileCommentRow item={item} ownId={viewerId} />
      : <ArticleCard article={'article' in item ? item.article : item} profile={!site} tintedProfile={tintedProfile}
        transparentSurface={hasSiteAtmosphere} showLabel={site} />,
  [accountId, hasSiteAtmosphere, site, tintedProfile, viewerId])
  useEffect(() => {
    if (!focused || !showTabs) return
    const index = tabs.indexOf(tab)
    const warm = setTimeout(() => {
      const before = tabs[index - 1]
      const after = tabs[index + 1]
      if (before) activityStore.prepare(before)
      if (after) activityStore.prepare(after)
    }, 250)
    return () => clearTimeout(warm)
  }, [activityStore, focused, showTabs, tab, tabs])
  const share = () => {
    void Share.share({ message: origin + '/reed/' + (site ? 'site-user' : 'user') + '/' + userId }).catch((error) => Alert.alert(message(error, locale)))
  }
  const visited = useRef(false)
  const lastProfileRefresh = useRef(Date.now())
  const lastViewer = useRef(user?.userId)
  const reload = profile.reload
  const reloadFolders = folders.reload
  const refresh = useCallback(async () => {
    if (refreshLock.current) return
    refreshLock.current = true
    lastProfileRefresh.current = Date.now()
    setRefreshing(true)
    try {
      await Promise.allSettled([
        reload(), activityStore.load(tab, true), ...(tab.id === 'saved' ? [reloadFolders()] : []),
      ])
    } finally {
      refreshLock.current = false
      setRefreshing(false)
    }
  }, [activityStore, reload, reloadFolders, tab])
  const pullRefresh = usePullToRefresh({
    enabled: own && showTabs && focused,
    refreshing,
    onRefresh: refresh,
    offset: coverScroll,
    onScroll,
    onScrollEndDrag: settle,
  })
  useFocusEffect(useCallback(() => {
    const now = Date.now()
    let refreshTimer: ReturnType<typeof setTimeout> | undefined
    if (visited.current && (lastViewer.current !== user?.userId || (mine && now - lastProfileRefresh.current >= profileRefreshInterval))) {
      refreshTimer = setTimeout(() => {
        lastProfileRefresh.current = Date.now()
        void reload()
      }, 180)
    }
    visited.current = true
    lastViewer.current = user?.userId
    setFocused(true)
    return () => {
      clearTimeout(refreshTimer)
      setFocused(false)
      setMenuOpen(false)
      setCommunityOpen(false)
      setRatingOpen(false)
      setNotice(undefined)
    }
  }, [mine, reload, user?.userId]))

  const visitedFolders = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!savedVisited) return
    if (visitedFolders.current) void reloadFolders()
    visitedFolders.current = true
  }, [reloadFolders, savedVisited]))

  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(undefined), 2000)
    return () => clearTimeout(timeout)
  }, [notice])

  useEffect(() => {
    setImporting(!!value?.importing)
  }, [value?.importing])

  async function changeBlock() {
    if (!value || busy || !requireUser()) return
    setBusy(true)
    try {
      assertSuccess(await api(isBlocked ? '/cancelBlockUser' : '/blockUser',
        { method: 'POST', body: { followUserId: value.userId } }))
      blocked.setValue(!isBlocked)
      if (isBlocked) await profile.reload()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }

  async function changeFollow() {
    if (!value || busy || !requireUser()) return
    setBusy(true)
    try {
      assertSuccess(await api(value.hasFollow ? '/cancelFollow' : '/follow', { method: 'POST', body: { followUserId: value.userId } }))
      profile.setValue({ ...value, hasFollow: !value.hasFollow })
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }
  async function reportError() {
    if (!userId || busy || !requireUser()) return
    setBusy(true)
    try {
      assertSuccess(await api('/report/error', { method: 'POST', body: { userId } }))
      setNotice(t('已收到您的反馈', 'Feedback received'))
    } catch (error) { setNotice(message(error, locale)) }
    finally { setBusy(false) }
  }
  async function importSiteContent() {
    if (!value || importing || !requireUser()) return
    setImporting(true)
    try {
      await api('/import', { method: 'POST', body: { userId: value.userId } })
      setNotice(t('导入已开始', 'Import started'))
      for (let attempt = 0; attempt < 12; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5000))
        const result = await api<{ importing?: boolean }>('/profile/importing', { params: { userId: value.userId } })
        if (!result.importing) {
          await profile.reload()
          setNotice(t('文章导入完成', 'Content import completed'))
          return
        }
      }
      setNotice(t('导入仍在后台进行', 'Import is still running in the background'))
    } catch (error) {
      setNotice(message(error, locale))
    } finally { setImporting(false) }
  }
  function reduceRecommendation() {
    if (!value || !requireUser()) return
    Alert.alert(t('减少推荐', 'Reduce recommendations'), t('减少该信息源在推荐流中的出现频率？', 'Show this source less often in recommendations?'), [
      { text: t('取消', 'Cancel'), style: 'cancel' },
      { text: t('确认', 'Confirm'), onPress: () => void (async () => {
        try {
          await api('/auth/delRec', { method: 'POST', body: { userId: value.userId } })
          setNotice(t('已减少推荐', 'Recommendations reduced'))
        } catch (error) { setNotice(message(error, locale)) }
      })() },
    ])
  }
  function convertRssUser() {
    if (!value || !requireUser()) return
    Alert.alert(t('转为普通用户', 'Convert to normal user'), t('确认将此 RSS 信息源转为普通用户？', 'Convert this RSS source to a normal user?'), [
      { text: t('取消', 'Cancel'), style: 'cancel' },
      { text: t('确认', 'Confirm'), onPress: () => void (async () => {
        try {
          await api(`/admin/site-users/${value.userId}/convert-to-normal`, { method: 'PUT' })
          await profile.reload()
          setNotice(t('已转为普通用户', 'Converted to a normal user'))
        } catch (error) { setNotice(message(error, locale)) }
      })() },
    ])
  }
  const shareAction = { label: t('分享', 'Share'), symbol: 'square.and.arrow.up', icon: require('../../assets/reed/icons/detail-menu-share.png'), run: share }
  const reportAction = { label: t('举报', 'Report'), symbol: 'flag', icon: require('../../assets/reed/icons/detail-report.png'), run: () => {
    if (requireUser()) router.push({ pathname: '/report', params: { userId: String(userId) } })
  } }
  const blockAction = { label: isBlocked ? t('取消拉黑', 'Unblock') : t('拉黑', 'Block'), symbol: 'hand.raised', destructive: !isBlocked,
    icon: require('../../assets/reed/icons/profile-menu-block.png'), run: () => {
    if (isBlocked) { void changeBlock(); return }
    if (requireUser()) Alert.alert(t('拉黑用户', 'Block user'), undefined, [
      { text: t('取消', 'Cancel'), style: 'cancel' },
      { text: t('拉黑', 'Block'), style: 'destructive', onPress: () => void changeBlock() },
    ])
  } }
  const rateAction: MenuAction = { label: t('评分', 'Rate'), symbol: 'star', icon: require('../../assets/reed/icons/profile-menu-rating.png'),
    run: () => { if (requireUser()) setRatingOpen(true) } }
  const sourceManagementActions: MenuAction[] = site && value && user ? [
    { label: t('发现友链', 'Discover links'), symbol: 'link', run: () => setManagementAction('blogroll') },
    ...((own || !!user.isAdmin) ? [{ label: importing ? t('导入中…', 'Importing…') : t('导入文章', 'Import content'), symbol: 'arrow.down.circle', run: () => void importSiteContent() }] : []),
    ...(user?.isAdmin ? [
      { label: t('推荐节奏', 'Recommendation tempo'), symbol: 'speedometer', run: () => setManagementAction('tempo') },
      { label: t('推荐配额', 'Recommendation quota'), symbol: 'chart.bar', run: () => setManagementAction('quota') },
      { label: t('个人内容规则', 'Personal content rule'), symbol: 'slider.horizontal.3', run: () => setManagementAction('personalRule') },
      { label: t('全局内容规则', 'Global content rule'), symbol: 'slider.horizontal.3', run: () => setManagementAction('globalRule') },
      { label: t('减少推荐', 'Reduce recommendations'), symbol: 'minus.circle', run: reduceRecommendation },
      ...(value.canConvertToNormal ? [{ label: t('转为普通用户', 'Convert to normal user'), symbol: 'person.crop.circle.badge.arrow.up', run: convertRssUser }] : []),
    ] satisfies MenuAction[] : []),
  ] : []
  const actions: MenuAction[] = isBlocked && !site ? [blockAction] : own ? [
    { label: t('设置', 'Settings'), symbol: 'gearshape', icon: require('../../assets/reed/icons/profile-menu-settings.png'), run: () => router.push('/settings') },
    shareAction,
    { label: t('加入社群', 'Join Community'), symbol: 'person.2', icon: require('../../assets/reed/icons/profile-menu-community.png'), run: () => setCommunityOpen(true) },
    { label: t('退出登录', 'Sign out'), symbol: 'rectangle.portrait.and.arrow.right', destructive: true,
      icon: require('../../assets/reed/icons/profile-menu-logout.png'),
      run: () => Alert.alert(t('退出登录', 'Sign out'), undefined, [
        { text: t('取消', 'Cancel'), style: 'cancel' },
        { text: t('退出', 'Sign out'), style: 'destructive', onPress: () => void signOut().catch((error) => Alert.alert(message(error, locale))) },
      ]) },
  ] : site ? [
    shareAction,
    ...sourceManagementActions,
    reportAction,
    { label: t('报告错误', 'Report a problem'), symbol: 'exclamationmark.triangle', icon: require('../../assets/reed/icons/profile-report-error.png'), run: () => void reportError() },
    blockAction,
    ...(value?.canRate === false ? [] : [rateAction]),
  ] : [shareAction, blockAction, reportAction, ...(value?.canRate && blockResolved ? [rateAction] : [])]

  const signIn = () => { requireUser() }
  const guestContent = ready
    ? <LoginInline subText={t('登录账号，查看个人主页', 'Sign in to view your profile')} onPress={signIn} />
    : <AccountLoading size={24} style={styles.listFrame} />
  if (guest) {
    return <WithoutNativeGlass><Page>
      <View style={{ paddingTop: top, paddingLeft: left + backButtonInset }}>
        <BackButton />
      </View>
      {guestContent}
    </Page></WithoutNativeGlass>
  }

  const displayName = value?.username || (own ? user?.username : undefined)
  const profileIdentity = displayName && <View pointerEvents="box-none" style={styles.profileIdentity}>
    <Text style={styles.profileName}>{displayName}</Text>
  </View>

  const onCover = !!value && !site && !isBlocked && coverVisible
  const coverControls = onCover && p.hasCoverArtwork === true && coverReady && !stickyTabs
  const glassDark = coverControls ? p.coverStatusBarStyle === 'light' : p.dark
  const controlsRight = right + 16
  const showVocabulary = hasVocabulary && ready && !isBlocked
  const showProfileMenu = !!value || showVocabulary
  const extraControlWidth = showVocabulary ? backButtonSize + profileControlGap : 0
  const compactSideInset = Math.max(left + backButtonInset, controlsRight + extraControlWidth) + backButtonSize + 10
  const vocabularyLabel = t('我的生词本', 'My Vocabulary')
  const openVocabulary = () => router.push('/vocabulary')
  const vocabularyControl = showVocabulary && (glass && SystemGlassAction && hasVocabularyGlassButton
    ? <SystemGlassAction icon="vocabulary" dark={glassDark}
      style={styles.iconButton} buttonTestID="profile-vocabulary" buttonLabel={vocabularyLabel} onGlassPress={openVocabulary} />
    : <Pressable testID="profile-vocabulary" accessibilityRole="button" accessibilityLabel={vocabularyLabel}
      onPress={openVocabulary} style={styles.iconButton}>
      {({ pressed }) => <>
        {glass ? <GlassControlSurface radius={18} pressed={pressed} style={styles.vocabularySurface} />
          : <View pointerEvents="none" style={[styles.vocabularySurface, { backgroundColor: coverControls ? '#1618168c' : p.raised }]} />}
        <Text allowFontScaling={false} style={[styles.vocabularyGlyph, {
          color: coverControls ? '#fff' : p.foreground,
        }, pressed && styles.pressed]}>V</Text>
      </>}
    </Pressable>)
  const moreLabel = t('更多', 'More')
  const menuIcon = <MenuGlyph overPhoto={coverControls} />
  const siteUrl = value?.urlKey ? (/^https?:\/\//i.test(value.urlKey) ? value.urlKey : 'https://' + value.urlKey) : undefined
  const siteToolbarColor = compactSiteHeader || !p.siteAtmosphere ? p.background : 'transparent'
  const controls = <View pointerEvents="box-none" style={[styles.controls, {
    paddingTop: top,
    paddingLeft: left + backButtonInset,
    paddingRight: controlsRight,
    backgroundColor: site ? (SiteEdge ? undefined : siteToolbarColor)
      : !stickyTabs && !profile.loading && (!p.hasCoverArtwork || !onCover) ? p.background : undefined,
  }]}>
    <BackButton overPhoto={coverControls} glassDark={glassDark} />
    {site && compactSiteHeader && <View pointerEvents="none" style={[styles.siteCompactTitle, { top }]}>
      <View pointerEvents="none" style={styles.siteCompactLabel}>
        <Text numberOfLines={1} style={[styles.siteCompactText, SiteEdgeLabel && { color: 'transparent' }]}
          testID="profile-site-compact-title">{value.username}</Text>
        {SiteEdgeLabel && <SiteEdgeLabel pointerEvents="none" style={StyleSheet.absoluteFillObject}
          title={value.username} ink={p.foreground} scalesText={allowTextScaling} pointSize={16} />}
      </View>
    </View>}
    {hasVocabulary && !value && <View pointerEvents="none" style={[styles.siteCompactTitle, { top, left: compactSideInset, right: compactSideInset }]}>
      <Text numberOfLines={1} accessibilityRole="header" style={styles.siteCompactText}>{user?.username || t('我的主页', 'My profile')}</Text>
    </View>}
    <View pointerEvents="box-none" style={styles.controlsTrailing}>
      {vocabularyControl}
      {showProfileMenu && <NativeMenuButton label={moreLabel} testID="native-profile-menu" actions={actions} style={styles.iconButton}
        glassDark={glassDark}
        fallback={<Pressable testID="native-profile-menu" accessibilityRole="button" accessibilityLabel={moreLabel}
          accessibilityState={{ expanded: menuOpen }} onPress={() => setMenuOpen(true)}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          {menuIcon}
        </Pressable>}>
        {menuIcon}
      </NativeMenuButton>}
    </View>
  </View>

  const openRelations = () => router.push({ pathname: '/my-following', params: { userId: String(userId), direction } })
  const relationRetry = !!relations.error && <Pressable accessibilityRole="button" onPress={() => void relations.reload()}
    style={({ pressed }) => [pressed && styles.pressed]}>
    <Text style={{ fontSize: 12, color: site ? p.secondary : p.dark ? p.tertiary : '#999' }}>{t('加载失败，点击重试', 'Couldn’t load. Tap to retry.')}</Text>
  </Pressable>
  const subscriberCount = relations.value?.total
  const subscriberLabel = (compact = false) => {
    if (typeof subscriberCount !== 'number' || !Number.isSafeInteger(subscriberCount) || subscriberCount < relationUsers.length) {
      return t('订阅者', 'Subscribers')
    }
    // Hermes on iOS can ignore Intl.NumberFormat's compact notation option.
    const unit = compact ? siteSubscriberUnits[locale].find(([threshold]) => subscriberCount >= threshold) : undefined
    const count = unit
      ? formatNumber(subscriberCount / unit[0], { maximumFractionDigits: 1 }) + unit[1]
      : formatNumber(subscriberCount)
    return t(`${count} 位订阅者`, `${count} ${subscriberCount === 1 ? 'subscriber' : 'subscribers'}`)
  }
  const relationWidth = width - left - right - 2 * siteHeaderHorizontalPadding
  const profilePreviewCount = Math.max(1, Math.floor((relationWidth + siteSubscriberAvatarGap) / (siteSubscriberAvatarSize + siteSubscriberAvatarGap)))
  const siteRelations = site && (relationUsers.length > 0 ? <Pressable accessibilityRole="button" accessibilityLabel={subscriberLabel()}
    accessibilityHint={t('查看订阅者', 'View the subscriber list')} testID="profile-site-subscribers" onPress={openRelations}
    style={({ pressed }) => [styles.siteRelations, pressed && styles.pressed]}>
    <View style={styles.siteRelationAvatars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {relationUsers.slice(0, profilePreviewCount).map((item) => <Avatar key={item.userId}
        uri={item.avatar} name={item.username} size={siteSubscriberAvatarSize} userId={item.userId} />)}
    </View>
    <View style={styles.siteRelationCaption}>
      <Text testID="profile-site-subscriber-label" numberOfLines={1} style={[styles.siteRelationHeading, { color: p.secondary }]}>
        {subscriberLabel(true)}
      </Text>
      <Icon name="chevron-forward" size={13} color={p.secondary} />
    </View>
  </Pressable> : relationRetry)
  const relationRow = !site && (relationUsers.length > 0 || !!relations.error) && <View pointerEvents="box-none" style={styles.userRelations}>
    <Pressable accessibilityRole="button" onPress={openRelations}
      style={({ pressed }) => [styles.relationHeading, pressed && styles.pressed]}>
      <Text style={{ fontSize: 13, color: p.dark ? p.secondary : '#555' }}>{t('TA 的关注', 'Following')}</Text>
    </Pressable>
    {relationUsers.length > 0 ? <View pointerEvents="box-none" style={[styles.relationAvatars, styles.userRelationAvatars]}>
      {relationUsers.map((item, index) => <Pressable key={item.userId} accessibilityRole="button" accessibilityLabel={item.username}
        onPress={() => router.push({ pathname: '/user/[id]', params: { id: String(item.userId) } })}
        style={({ pressed }) => [styles.relationTarget, index > 0 && styles.relationOverlap, pressed && styles.pressed]}>
        <View style={[styles.relationAvatar, { borderColor: p.background }]}>
          <Avatar uri={item.avatar} name={item.username} size={30} userId={item.userId} />
        </View>
      </Pressable>)}
      {moreRelations > 0 && <Pressable accessibilityRole="button" accessibilityLabel={t('查看全部', 'See all')} onPress={openRelations}
        style={({ pressed }) => [styles.relationAvatar, styles.moreRelations, { backgroundColor: p.raised, borderColor: p.background },
          pressed && styles.pressed]}>
        <Text style={{ fontSize: 12, color: p.secondary }}>+{locale === 'en' ? formatNumber(moreRelations) : moreRelations}</Text>
      </Pressable>}
    </View> : relationRetry}
  </View>
  const followLabel = site ? (value?.hasFollow ? t('已订阅', 'Subscribed') : t('订阅', 'Subscribe'))
      : (value?.hasFollow ? t('已关注', 'Following') : t('关注', 'Follow'))
  const onFollow = () => { void changeFollow() }
  const followAction = value && (site || blockResolved) ? (glass && SystemGlassAction
    ? <View style={styles.follow}>
      <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[styles.followText, styles.measureOnly]}>{followLabel}</Text>
      <SystemGlassAction style={StyleSheet.absoluteFill} title={followLabel} buttonLabel={followLabel}
        buttonTestID="profile-primary-action" dark={p.dark} disabled={busy} onGlassPress={onFollow} />
    </View>
    : <GlassPressable accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy, busy }}
      onPress={onFollow} style={({ pressed }) => [styles.follow, styles.followFallback, {
        borderColor: p.border, backgroundColor: p.raised,
      }, pressed && styles.pressed]}>
      <Text style={styles.followText}>{followLabel}</Text>
    </GlassPressable>) : null
  const editAction = <Pressable testID="profile-primary-action" accessibilityRole="button"
    onPress={() => router.push('/edit-profile')} style={({ pressed }) => [styles.editAction, pressed && styles.pressed]}>
    <View style={[styles.editSurface, { borderColor: p.border, backgroundColor: p.raised }]}>
      <Text style={styles.editLabel}>{t('编辑个人资料', 'Edit profile')}</Text>
    </View>
  </Pressable>
  const description = site && locale === 'zh-CN' ? value?.descriptionZh || value?.description : value?.description
  const header = isBlocked ? <View style={[styles.blocked, { paddingTop: top + 100 }]}>
    <Image source={require('../../assets/reed/icons/profile-blocked.png')} style={styles.blockedIcon} contentFit="contain" />
    <Text style={[styles.blockedText, { color: p.dark ? p.tertiary : '#999' }]}>{t('你已经拉黑对方，无法查看TA的内容', 'You’ve blocked this user. Their posts are hidden.')}</Text>
  </View> : value ? <View pointerEvents={showTabs ? 'box-none' : 'auto'}>
    {site ? <>
      <View onLayout={({ nativeEvent }) => { siteHeaderHeight.current = nativeEvent.layout.height }} style={[styles.siteHeader, { paddingTop: top + 54 }]}>
        <View style={styles.siteRow}>
          <Pressable testID="profile-site-logo" accessibilityRole={siteUrl ? 'link' : undefined} accessibilityLabel={siteUrl ? value.username : undefined}
            disabled={!siteUrl} onPress={() => openUrl(siteUrl, locale)}
            style={({ pressed }) => [styles.siteAvatar, pressed && styles.pressed]}>
            <SiteLogo uri={value.avatar} name={value.username} local={profile.localAvatar} />
          </Pressable>
          <View style={styles.siteIdentity}>
            <Text accessibilityRole={siteUrl ? 'link' : undefined}
              style={[styles.name, siteUrl && { textDecorationLine: 'underline', textDecorationColor: p.dark ? '#ffffffb8' : '#111111b8' }]}
              onPress={siteUrl ? () => openUrl(siteUrl, locale) : undefined}>{value.username}</Text>
            {!!(value.rss?.[0] || siteUrl) && <Pressable testID="profile-rss-link" accessibilityRole="link" onPress={() => {
              if (profile.fromCache && value.rss?.length) {
                siteList.current?.scrollToOffset({ offset: Math.max(0, siteHeaderHeight.current - top - backButtonSize), animated: true })
              } else openUrl(value.rss?.[0] || siteUrl, locale)
            }}
              style={({ pressed }) => [styles.siteLink, pressed && styles.pressed]}>
              {!!value.rss?.[0] && <Text style={{ color: p.link, fontSize: 13, lineHeight: 18 }}>rss:</Text>}
              <Text numberOfLines={1} style={{ color: p.link, fontSize: 13, lineHeight: 18, flexShrink: 1 }}>
                {value.rss?.[0] ? value.rss[0].replace(/^https?:\/\//i, '') : value.urlKey}
              </Text>
            </Pressable>}
          </View>
          {!own && followAction}
        </View>
        <View style={styles.siteBottom}>
          {!!description && <View>
            <Text numberOfLines={!expanded && description.length > 90 ? 3 : undefined}
              style={[styles.siteDescription, { color: p.secondary }]}>{description}</Text>
            {description.length > 90 && <Pressable accessibilityRole="button" accessibilityState={{ expanded }} hitSlop={6}
              onPress={() => setExpanded(!expanded)} style={({ pressed }) => [styles.siteExpand, pressed && styles.pressed]}>
              <Text style={{ color: p.secondary, fontSize: 12, fontWeight: '500' }}>{expanded ? t('收起', 'Show less') : t('展开更多', 'Show more')}</Text>
              <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={p.secondary} />
            </Pressable>}
          </View>}
          {typeof rating === 'number' && rating > 0 && <View style={styles.rating}>
            <View style={styles.ratingValue}>
              <Text style={styles.ratingScore}>{formatNumber(rating, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</Text>
              <View style={styles.ratingStars}>
                {Array.from({ length: 5 }, (_, index) => <Icon key={index} size={14}
                  name={rating >= index + 1 ? 'star' : rating > index ? 'star-half' : 'star-outline'}
                  color={rating > index ? '#f5a623' : '#dedbd5'} />)}
              </View>
            </View>
            {communityRating && <Text style={{ color: p.secondary, fontSize: 12, lineHeight: 20 }}>
              {t(`${value.ratingCount} 人评分`, `${formatNumber(value.ratingCount ?? 0)} ratings`)}
            </Text>}
          </View>}
          {siteRelations}
        </View>
      </View>
      <View style={styles.siteArticleSpacing} />
    </>
      : <>
        <Animated.View testID="profile-cover" pointerEvents="none" style={{ transform: [
          { translateY: coverStretch.lift }, reduced ? { scaleY: coverStretch.scale } : { scale: coverStretch.scale },
        ], height: coverHeight, backgroundColor: p.background }}>
          {p.hasCoverArtwork && <Animated.View pointerEvents="none" style={fadeLateCover && { opacity: coverOpacity }}>
            <ProfileCover height={coverHeight} userId={value.userId} name={value.username} avatar={value.avatar} cover={cover}
              localAvatar={profile.localAvatar} localCover={profile.localCover} showInitial={false} surfaceColor={p.atmosphere?.join ?? p.background}
              onCoverStatus={handleCoverStatus} />
          </Animated.View>}
        </Animated.View>
        <View pointerEvents="box-none" style={styles.profileSummary}>
          <View pointerEvents="box-none" style={styles.profileRow}>
            <View pointerEvents="none" style={[styles.profileAvatarFrame, { borderColor: p.atmosphere?.join ?? p.background }]}>
              <Avatar uri={value.avatar} name={value.username} size={56} userId={value.userId} fallbackFontSize={23} local={profile.localAvatar} />
            </View>
            {own ? editAction : followAction}
          </View>
          <View pointerEvents="box-none">
            {profileIdentity}
            {!!value.urlKey && <Text style={{ color: p.secondary, fontSize: 14, lineHeight: 18 }}>@{value.urlKey}</Text>}
          </View>
          {!!description && <Pressable accessibilityRole="button" accessibilityHint={t('查看完整简介', 'Read full bio')}
            style={({ pressed }) => [styles.profileDescription, pressed && styles.pressed]}
            onPress={() => Alert.alert(t('简介', 'Bio'), description, [{ text: t('确认', 'OK') }])}>
            <Text style={styles.description}>{description}</Text>
          </Pressable>}
          {!own && relationRow}
        </View>
      </>}
  </View> : !hasVocabulary && profile.loading ? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <View style={{ height: coverHeight }} />
    <View style={styles.profileSummary}>
      <View style={styles.profileRow}>
        <View style={[styles.profileAvatarFrame, { backgroundColor: p.raised, borderColor: p.background }]} />
      </View>
      <View style={[styles.pendingName, { backgroundColor: p.raised }]} />
    </View>
  </View> : <View pointerEvents="box-none" style={[styles.profileSummary, { paddingTop: top + 48 }]}>{profileIdentity}</View>
  handleScroll.current = (event) => {
    if (!focused) return
    if (menuOpen) setMenuOpen(false)
    const y = Math.max(0, event.nativeEvent.contentOffset.y)
    if (site) {
      const compact = y >= 77
      if (compact !== siteHeaderCollapsed.current) {
        siteHeaderCollapsed.current = compact
        setCompactSiteHeader(compact)
      }
    } else if (showTabs) {
      record(y)
      updateHeaderPosition(y)
    }
  }
  const tabsOrigin = tabsTop == null ? 0 : tabsTop - (stickyTabs ? pinOffset ?? 0 : 0)
  const softEdgeTail = hasProfileEdgeTail && ProfileEdge ? profileSoftEdgeTail : 0
  const chromeStyle = [styles.stickyHeader, {
    height: showTabs ? Math.max(compactHeight, tabsOrigin + tabsHeight + softEdgeTail) : top + backButtonSize,
  }]
  const chromeBackground = showTabs ? (stickyTabs ? p.background : 'transparent')
    : SiteEdge ? siteToolbarColor : 'transparent'
  const profileTabsRow = <ProfileTabs tabs={tabs} width={width} selection={tab} underline={underline} onSelect={selectTab}
    nativeLabels={ProfileEdge != null} edgeTail={softEdgeTail} />
  const profileChrome = showTabs && <>
    {tabsTop != null && <Animated.View pointerEvents="box-none" style={[styles.stickyHeader, {
      backgroundColor: stickyTabs || p.atmosphere ? undefined : p.background,
      transform: [{ translateY: tabShift }],
    }]} onLayout={({ nativeEvent }) => setTabsHeight(nativeEvent.layout.height)}>
      {profileTabsRow}
    </Animated.View>}
    {value && <Animated.View pointerEvents="none" accessibilityElementsHidden={!stickyTabs}
      importantForAccessibility={stickyTabs ? 'auto' : 'no-hide-descendants'}
      style={[styles.stickyHeader, { paddingTop: top, opacity: stickyOpacity }]}>
      <View style={[styles.compactProfile, { paddingHorizontal: compactSideInset }]}>
        <View testID="profile-compact-identity" style={styles.compactProfileIdentity}>
          <Avatar uri={value.avatar} name={value.username} size={28} userId={value.userId} fallbackFontSize={14} local={profile.localAvatar} />
          <Text numberOfLines={1} style={styles.compactProfileName}>{value.username}</Text>
        </View>
      </View>
    </Animated.View>}
  </>
  const headerChrome = <>{profileChrome}{controls}</>
  let empty: React.ReactNode = null
  if (!isBlocked) {
    if (profileUnavailable) empty = <AccountRetry style={{ minHeight: viewportHeight * 0.6 }}
      title={profileMissing ? t('用户不存在', 'User not found') : t('主页加载失败', 'Couldn’t load the profile')}
      description={profileMissing ? t('该用户可能已注销，或当前链接有误', 'This account may have been deleted, or the link may be invalid.') : t('网络好像不太稳定，请稍后再试', 'Check your connection and try again.')}
      retry={userId ? refresh : undefined} />
    else if (!value) empty = loaderFor === userId
      ? <AccountLoading size={24} /> : null
  }

  return <PaletteProvider palette={p}><Page>
    {hasSiteAtmosphere && <SiteProfileAtmosphere palette={p} />}
    {focused && onCover && coverReady && <StatusBar style={p.coverStatusBarStyle} />}
    <View style={styles.refreshViewport}>
    <View style={styles.listFrame}>
    <View style={styles.listFrame} onLayout={({ nativeEvent }) => setViewportHeight(nativeEvent.layout.height)}>
      {showProfilePager ? <>
        <Animated.ScrollView ref={bindPager} {...pagerProps} testID="profile-pager"
          pointerEvents={showTabs ? 'auto' : 'none'} style={[styles.listFrame, pagerHeaderHeight == null && styles.hiddenPager]}>
          {tabs.map((page, index) => {
            const selected = page.id === tab.id
            const active = showTabs && selected
            const placeholder = !value ? (selected ? empty : null) : undefined
            return <View key={page.id} collapsable={false} accessibilityElementsHidden={!selected}
              importantForAccessibility={selected ? 'auto' : 'no-hide-descendants'}
              style={[styles.pagerPage, { width }]}>
              {(showTabs || selected) && <ProfileActivityList tab={page} store={activityStore} own={own} active={active && focused} prepare={active} disabled={!showTabs}
                {...bindings[index]}
                onScroll={active ? pullRefresh.onScroll : undefined}
                onScrollBeginDrag={active && pullRefresh.custom ? pullRefresh.onScrollBeginDrag : undefined}
                onScrollEndDrag={active && pullRefresh.custom ? pullRefresh.onScrollEndDrag : undefined}
                onScrollSettled={active ? settle : undefined}
                headerHeight={(pagerHeaderHeight ?? 0) + tabsHeight}
                minHeight={pinOffset == null || !viewportHeight ? undefined : viewportHeight + pinOffset}
                paddingBottom={bottom} fallbackPosts={page.id === 'posts' ? value?.submitList : undefined}
                saved={page.id === 'saved' ? savedList : undefined} placeholder={placeholder}
                onRefresh={own && selected && Platform.OS !== 'ios' ? refresh : undefined} refreshing={selected && refreshing}
                refreshTint={coverControls ? '#fff' : p.green} renderItem={renderRow} />}
            </View>
          })}
        </Animated.ScrollView>
        <Animated.View pointerEvents={stickyTabs ? 'none' : 'box-none'} accessibilityElementsHidden={stickyTabs}
          importantForAccessibility={stickyTabs ? 'no-hide-descendants' : 'auto'}
          style={[styles.stickyHeader, { opacity: expandedHeaderOpacity, transform: [{ translateY: headerShift }],
            paddingBottom: p.atmosphere ? tabsHeight : 0 }]}>
          {p.atmosphere && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFillObject, fadeLateCover && { opacity: coverOpacity }]}>
            <ProfileAtmosphere palette={p} throughTabs style={{ top: coverHeight }} />
          </Animated.View>}
          <View key={showTabs ? 'profile-header' : 'pending-header'} pointerEvents="box-none"
            onLayout={({ nativeEvent }) => (showTabs ? setTabsTop : setPendingHeaderHeight)(nativeEvent.layout.height)}>
            {header}
          </View>
        </Animated.View>
      </> : <ProfileActivityList tab={tab} store={activityStore} own={own} active={focused} listRef={bindSiteList} offlinePosts={profile.fromCache} prepare={!isBlocked && !!userId}
        onScroll={onScroll} header={header} paddingBottom={bottom}
        onScrollHostChange={SiteEdge ? setSiteScrollHost : undefined}
        fallbackPosts={tab.id === 'posts' ? value?.submitList : undefined} disabled={isBlocked || !value}
        placeholder={empty} emptyLabel={site && !value?.rss?.length ? t('暂无 RSS 订阅源', 'No RSS feeds yet') : undefined}
        site={site} onRefresh={own || site ? refresh : undefined} refreshing={refreshing}
        refreshTint={coverControls ? '#fff' : p.green} renderItem={renderRow} />}
    </View>
    {ProfileEdge ? <ProfileEdge pointerEvents="box-none" style={chromeStyle} fallbackColor={chromeBackground}
        softStyle={hasSoftScrollEdgeStyle || undefined} automaticStyle={!hasSoftScrollEdgeStyle}
        scrollHostTag={showTabs ? activeScrollHost : SiteEdge ? siteScrollHost : null}>{headerChrome}</ProfileEdge>
      : <View pointerEvents="box-none" style={[chromeStyle, { backgroundColor: chromeBackground }]}>{headerChrome}</View>}
    </View>
    {onCover && <PullRefreshIndicator pull={pullRefresh} top={top + 6} overCover={coverControls}
      accessibilityLabel={t('正在刷新个人主页', 'Refreshing profile')} />}
    </View>
    {!hasNativeMenu && <AnchoredMenu variant="profile" anchor={menuOpen ? { top: top + backButtonSize, right: controlsRight } : undefined}
      actions={actions} width={site ? 220 : 136} onClose={() => setMenuOpen(false)} />}
    {communityOpen && <ProfileCommunity onClose={() => setCommunityOpen(false)} />}
    {ratingOpen && !!userId && <ProfileRating key={userId} userId={userId} rating={value?.myRating} onClose={() => setRatingOpen(false)}
      onSave={(myRating) => {
        if (value) profile.setValue({ ...value, myRating })
        setRatingOpen(false)
        setNotice(t('评分成功', 'Rating saved'))
        void profile.reload()
      }} />}
    {managementAction && userId && <SourceManagementSheet action={managementAction} userId={userId}
      initialBlogroll={value?.blogroll} onClose={() => setManagementAction(undefined)} onNotice={setNotice} />}
    {!!notice && <View pointerEvents="none" style={styles.noticeWrap}>
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>
    </View>}
  </Page></PaletteProvider>
}

function SiteLogo({ uri, name, local }: { uri?: string; name?: string; local: boolean }) {
  const p = usePalette()
  const url = useOfflineImage(local ? uri : webUrl(uri))
  const [failedUrl, setFailedUrl] = useState<string>()
  if (url && url !== failedUrl) return <Image accessible={false} source={url} style={styles.siteLogo} contentFit="contain"
    recyclingKey={url} cachePolicy="memory-disk" onError={() => setFailedUrl(url)} />
  return <View style={[styles.siteLogo, styles.siteLogoFallback, { backgroundColor: p.raised }]}>
    <Text maxFontSizeMultiplier={1} style={styles.siteLogoInitial}>{Array.from(name?.trim() || '')[0] || '•'}</Text>
  </View>
}

const ProfileTabs = memo(function ProfileTabs({ tabs, selection, underline, onSelect, width, nativeLabels, edgeTail }: {
  tabs: readonly Tab[]
  selection: Tab; underline: Animated.AnimatedInterpolation<number>; onSelect: (item: Tab) => void; width: number
  nativeLabels: boolean; edgeTail: number
}) {
  const { locale, t } = useI18n()
  const p = usePalette()
  const allowTextScaling = useAllowTextScaling()
  const { fontScale } = useWindowDimensions()
  const ProfileLabel = nativeLabels ? SystemHomeChannelLabel : null
  const naturalSpacing = locale === 'en'
  const compactSpacing = width < 360 || (allowTextScaling && fontScale > 1.25)
  const equalInset = tabs.length > 4 ? 8 : 16
  const inset = naturalSpacing ? (compactSpacing ? 12 : 20) : equalInset
  const labelSize = tabs.length > 4 ? 13 : 15
  const [tabCenters, setTabCenters] = useState<Partial<Record<Tab['id'], number>>>({})
  const measured = naturalSpacing && tabs.every(({ id }) => tabCenters[id] != null)
  const offset = useMemo(() => {
    const tabWidth = Math.max(0, width - inset * 2) / tabs.length
    return underline.interpolate({
      inputRange: tabs.map((_, index) => index),
      outputRange: tabs.map(({ id }, index) => (measured ? tabCenters[id]! : inset + tabWidth * (index + 0.5)) - 11),
      extrapolate: 'clamp',
    })
  }, [inset, measured, tabCenters, tabs, underline, width])

  return <View accessibilityRole="tablist" style={[styles.tabs, {
    paddingHorizontal: inset, ...naturalSpacing && { justifyContent: 'space-between', columnGap: compactSpacing ? 8 : 12 },
  }]}>
    {tabs.map((item) => {
      const selected = item.id === selection.id
      const title = t(item.zh, item.en)
      const ink = selected ? p.foreground : p.secondary
      const textStyle = [styles.tabText, { fontSize: labelSize, color: ink, fontWeight: selected ? '500' : '400' } as const]
      return <Pressable key={item.id} testID={`profile-tab-${item.id}`} accessibilityRole="tab" accessibilityLabel={title}
        accessibilityState={{ selected }} onPress={() => onSelect(item)}
        hitSlop={naturalSpacing ? { left: 7, right: 7, top: 2, bottom: 2 } : undefined}
        onLayout={naturalSpacing ? ({ nativeEvent: { layout } }) => {
          const center = layout.x + layout.width / 2
          setTabCenters((previous) => previous[item.id] === center ? previous : { ...previous, [item.id]: center })
        } : undefined}
        style={({ pressed }) => [styles.tab, naturalSpacing && styles.intrinsicTab, pressed && styles.pressed]}>
        <View pointerEvents="none" style={naturalSpacing ? styles.intrinsicTabLabel : styles.tabLabel}>
          <Text dynamicTypeRamp="headline" maxFontSizeMultiplier={1.4} numberOfLines={1}
            style={[textStyle, ProfileLabel && styles.tabTextMeasure, naturalSpacing && styles.tabTextWidth]}>
            {title}
          </Text>
          {ProfileLabel && <ProfileLabel pointerEvents="none" style={StyleSheet.absoluteFillObject}
            title={title} ink={ink} scalesText={allowTextScaling} pointSize={labelSize} medium={selected}
            edgeTail={edgeTail || undefined} />}
        </View>
      </Pressable>
    })}
    {width > inset * 2 && (!naturalSpacing || measured) && <Animated.View pointerEvents="none" style={[styles.underline, {
      left: 0, backgroundColor: p.green,
      transform: [{ translateX: offset }],
    }]} />}
  </View>
})

function ProfileCommentRow({ item, ownId }: { item: ProfileComment; ownId?: number }) {
  const { locale, t } = useI18n()
  const p = usePalette()
  const { comment, replyToArticle, replyToComment } = item
  const articleId = comment.articleId || replyToArticle?.articleId
  const openUser = (userId?: number) => {
    if (userId && userId !== ownId) router.push({ pathname: '/user/[id]', params: { id: String(userId) } })
  }
  const row = <Pressable accessibilityRole="button" style={({ pressed }) => [styles.comment,
    pressed && { backgroundColor: p.dark ? '#ffffff06' : '#11111106' }]}>
    <View collapsable={false} style={styles.commentRow}>
      <Pressable accessibilityRole="button" accessibilityLabel={comment.username} onPress={() => openUser(comment.userId)}>
        <Avatar uri={comment.avatar} name={comment.username} size={28} userId={comment.userId} />
      </Pressable>
      <View style={styles.commentMain}>
        <View style={styles.commentAuthor}>
          <Text numberOfLines={1} style={styles.commentName} onPress={() => openUser(comment.userId)}>{comment.username}</Text>
          <Text style={{ fontSize: 13, color: p.secondary }}> · {commentDate(comment.gmtCreate, locale)}</Text>
        </View>
        <Text numberOfLines={6} style={styles.commentBody}>{comment.content}</Text>
        {replyToComment ? <View style={styles.quote}>
          <View style={[styles.quoteRule, { backgroundColor: p.dark ? '#ffffff29' : '#11111129' }]} />
          <Text numberOfLines={3} style={{ color: p.secondary, fontSize: 14, lineHeight: 20, flex: 1 }}
            onPress={() => openUser(replyToComment.userId)}>
            {replyToComment.username ? '@' + replyToComment.username + ': ' : ''}{replyToComment.content}
          </Text>
        </View> : replyToArticle ? <View style={[styles.commentArticle, { borderColor: p.border }]}>
          <Pressable onPress={() => openUser(replyToArticle.userId)} style={styles.commentAuthor}>
            <Avatar uri={replyToArticle.userAvatar} name={replyToArticle.username} size={24} userId={replyToArticle.userId} />
            <Text numberOfLines={1} style={styles.commentName}>{replyToArticle.username}</Text>
            <Text style={{ fontSize: 13, color: p.secondary }}> · {commentDate(replyToArticle.gmtCreate, locale)}</Text>
          </Pressable>
          <Text numberOfLines={3} style={styles.commentBody}>{replyToArticle.title?.trim() || t('无标题', 'Untitled')}</Text>
        </View> : (comment.replyToArticle || comment.replyToComment || comment.replyToSecondComment) && <Text
          style={{ marginTop: 8, fontSize: 14, color: p.tertiary }}>{comment.replyToArticle ? t('原文章已删除', 'The original article was deleted.') : t('原评论已删除', 'The original comment was deleted.')}</Text>}
      </View>
    </View>
  </Pressable>
  return articleId ? <ArticleDetailLink articleId={articleId} commentId={comment.commentId}>{row}</ArticleDetailLink> : row
}

const styles = StyleSheet.create({
  listFrame: { flex: 1 },
  refreshViewport: { flex: 1, overflow: 'hidden' },
  hiddenPager: { opacity: 0 },
  pagerPage: { flexShrink: 0, alignSelf: 'stretch' },
  stickyHeader: { position: 'absolute', top: 0, left: 0, right: 0 },
  compactProfile: { height: 47, alignItems: 'center', justifyContent: 'center' },
  compactProfileIdentity: { maxWidth: '100%', minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  compactProfileName: { flexShrink: 1, minWidth: 0, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  controls: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  controlsTrailing: { flexDirection: 'row', alignItems: 'center', gap: profileControlGap },
  iconButton: { width: backButtonSize, height: backButtonSize, alignItems: 'center', justifyContent: 'center' },
  noticeWrap: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 },
  notice: { color: '#fff', backgroundColor: '#000c', textAlign: 'center', paddingHorizontal: 15, paddingVertical: 10, borderRadius: 8,
    fontSize: 14, lineHeight: 20, overflow: 'hidden' },
  pressed: { opacity: 0.72 },
  pushed: { opacity: 0.9, transform: [{ scale: 0.96 }] },
  siteHeader: { paddingHorizontal: siteHeaderHorizontalPadding, paddingBottom: 12 },
  siteRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  siteAvatar: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  siteLogo: { width: 46, height: 46, borderRadius: 11, borderCurve: 'continuous' },
  siteLogoFallback: { alignItems: 'center', justifyContent: 'center' },
  siteLogoInitial: { fontSize: 21, fontWeight: '600' },
  siteIdentity: { flex: 1, minWidth: 0, gap: 4 },
  siteLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 },
  siteBottom: { marginTop: 10, gap: 8 },
  siteDescription: { fontSize: 14, lineHeight: 21 },
  siteExpand: { flexDirection: 'row', gap: 4, alignItems: 'center', alignSelf: 'flex-start', marginTop: 6 },
  siteArticleSpacing: { height: 12 },
  siteCompactTitle: { position: 'absolute', left: 64, right: 64, height: backButtonSize, alignItems: 'center', justifyContent: 'center' },
  siteCompactLabel: { width: '100%' },
  siteCompactText: { textAlign: 'center', fontSize: 16, fontWeight: '500' },
  rating: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 16, rowGap: 4, minHeight: 24 },
  ratingValue: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ratingScore: { fontWeight: '600', fontSize: 16, lineHeight: 24, fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
  ratingStars: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  profileSummary: { paddingHorizontal: 15 },
  profileIdentity: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  profileName: { fontSize: 18, lineHeight: 22, fontWeight: '800', flexShrink: 1, minWidth: 0 },
  profileRow: { minHeight: 60, marginTop: -26, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  profileAvatarFrame: { width: 60, height: 60, borderWidth: 2, borderRadius: 30 },
  pendingName: { width: 116, height: 22, marginTop: 16, borderRadius: 4 },
  profileDescription: { marginTop: 12 },
  editAction: { minHeight: 44, justifyContent: 'center', flexShrink: 1 },
  editSurface: { minHeight: 30, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 5,
    borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  editLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  vocabularySurface: { position: 'absolute', top: 4, right: 4, bottom: 4, left: 4, borderRadius: 18 },
  vocabularyGlyph: { fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }), fontSize: 17, fontWeight: '600' },
  name: { fontSize: 18, lineHeight: 23.4, fontWeight: '600' },
  description: { fontSize: 15, lineHeight: 22 },
  follow: { minWidth: 64, minHeight: 44, paddingHorizontal: 16, paddingVertical: 10, flexShrink: 1,
    alignItems: 'center', justifyContent: 'center' },
  followText: { fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center' },
  measureOnly: { opacity: 0 },
  followFallback: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth },
  tabs: { flexDirection: 'row' },
  tab: { flex: 1, minWidth: 0, paddingTop: 12, paddingBottom: 10, alignItems: 'center', justifyContent: 'center' },
  intrinsicTab: { flex: 0, flexShrink: 1 },
  tabLabel: { width: '100%' },
  intrinsicTabLabel: { maxWidth: '100%' },
  tabText: { textAlign: 'center', lineHeight: 18 },
  tabTextMeasure: { color: 'transparent' },
  tabTextWidth: { fontWeight: '500' },
  underline: { position: 'absolute', bottom: 0, width: 22, height: 3, borderRadius: 3 },
  userRelations: { paddingTop: 4, paddingBottom: 12 },
  siteRelations: { minHeight: 44, gap: 5, paddingVertical: 3 },
  siteRelationAvatars: { flexDirection: 'row', flexWrap: 'nowrap', gap: siteSubscriberAvatarGap },
  siteRelationCaption: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  relationHeading: { minHeight: 28, justifyContent: 'center' },
  siteRelationHeading: { fontSize: 13, lineHeight: 18, flexShrink: 1, minWidth: 0 },
  relationAvatars: { flexDirection: 'row', alignItems: 'center' },
  userRelationAvatars: { paddingTop: 4 },
  relationTarget: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  relationOverlap: { marginLeft: -10 },
  relationAvatar: { width: 32, height: 32, borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  moreRelations: { marginLeft: -4, alignItems: 'center', justifyContent: 'center' },
  blocked: { alignItems: 'center', gap: 12 },
  blockedIcon: { width: 38, height: 38, opacity: 0.6 },
  blockedText: { fontSize: 15, lineHeight: 22.5, textAlign: 'center' },
  comment: { marginHorizontal: 16, paddingVertical: 12 },
  commentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  commentMain: { flex: 1, minWidth: 0 },
  commentAuthor: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  commentName: { fontSize: 14, lineHeight: 20, fontWeight: '600', flexShrink: 1 },
  commentBody: { fontSize: 15, lineHeight: 22.5 },
  quote: { flexDirection: 'row', gap: 8, marginTop: 8, paddingTop: 2 },
  quoteRule: { width: 3, minHeight: 18, borderRadius: 2, marginTop: 4 },
  commentArticle: { marginTop: 8, padding: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
})
