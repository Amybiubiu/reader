import { applyArticleActions, queueArticleAction, useArticleActions } from '../learning/article-actions'
import { useIsFocused, useNavigation } from 'expo-router'
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Animated, Easing, Platform, StyleSheet, View, findNodeHandle, type FlatList, type ListRenderItem, type ViewToken } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReaderTabBarInset } from './ReedTabBar'
import { api, assertSuccess, message, type Article } from '../lib/api'
import { nextArticleReaction, type ArticleReaction, type ArticleVote } from '../lib/articleReactions'
import { type FeedKind, useFeed } from '../lib/feed'
import { usePalette, useSession } from '../lib/state'
import { useReduceMotion } from './AnchoredMenu'
import { ArticleCard } from './ArticleCard'
import { FeedFooter, FeedMessage, FeedSkeleton } from './FeedStates'
import { PullRefreshIndicator, usePullToRefresh } from './PullToRefresh'
import { Text } from './ui'
import { useI18n } from '../lib/i18n'
import { isOfflineReadingSupported } from '../learning/store'

const dismissDuration = 280
const entranceRowCount = 6
const entranceRowDuration = 80
const entranceOffset = 12
const articleKey = (item: Article) => String(item.articleId)
const usesPlatformRefresh = Platform.OS !== 'ios'
const noReactions = new Map<number, ArticleReaction>()
type EmptyState = 'loading' | 'error' | 'empty'

export const Feed = memo(function Feed({
  kind, header, visible = true, scrollToTop = 0, emptyAction, onFirstReady,
  contentTopInset = 0, refreshIndicatorTop = contentTopInset, onScrollHostChange, animateEntrance = true,
}: {
  kind: FeedKind
  header?: ReactNode
  visible?: boolean
  scrollToTop?: number
  emptyAction?: () => void
  onFirstReady?: () => void
  contentTopInset?: number
  refreshIndicatorTop?: number
  onScrollHostChange?: (tag: number | null) => void
  animateEntrance?: boolean
}) {
  const { locale, t } = useI18n()
  const { top } = useSafeAreaInsets()
  const tabBarInset = useReaderTabBarInset()
  const { user, ready, requireUser } = useSession()
  const navigation = useNavigation()
  const screenFocused = useIsFocused()
  const activePage = visible && screenFocused
  const feed = useFeed(kind, user?.userId, ready)
  const list = useRef<FlatList<Article>>(null)
  const bindList = useCallback((instance: FlatList<Article> | null) => {
    list.current = instance
    if (onScrollHostChange) onScrollHostChange(findNodeHandle(instance?.getNativeScrollRef() ?? null))
  }, [onScrollHostChange])
  const lastScrollRequest = useRef(scrollToTop)
  const [refreshState, setRefreshState] = useState<EmptyState>()
  const refreshing = refreshState !== undefined
  const refreshInFlight = useRef(false)
  const [leaving, setLeaving] = useState(() => new Set<number>())
  const [reacting, setReacting] = useState<{ viewerId?: number; rows: Map<number, ArticleReaction> }>()
  const viewerId = user?.userId
  const actionState = useArticleActions(viewerId)
  const currentViewer = useRef(viewerId)
  currentViewer.current = viewerId
  const reactions = reacting?.viewerId === viewerId ? reacting?.rows ?? noReactions : noReactions
  const reduceMotion = useReduceMotion()
  const { progressByArticle, entranceActive } = useFeedEntrance(feed.items, animateEntrance && activePage && !reduceMotion)
  const voting = useRef(new Map<number, AbortController>())
  const seen = useRef(new Set<number>())
  const viewable = useRef<{ recommId?: string; itemIds: number[] }>({ itemIds: [] })
  const needsNextPage = useRef(false)
  const currentRecommendation = useRef<string | undefined>(undefined)
  const tracking = useRef(visible)
  const firstReady = useRef(false)
  tracking.current = visible
  currentRecommendation.current = feed.recommId
  useEffect(() => {
    const pendingVotes = voting.current
    setLeaving((previous) => previous.size ? new Set() : previous)
    setReacting(undefined)
    return () => {
      for (const controller of pendingVotes.values()) controller.abort()
      pendingVotes.clear()
    }
  }, [user?.userId])
  useEffect(() => { seen.current.clear() }, [feed.recommId, user?.userId])
  useEffect(() => {
    if (scrollToTop === lastScrollRequest.current) return
    lastScrollRequest.current = scrollToTop
    if (visible) list.current?.scrollToOffset({ offset: 0 })
  }, [scrollToTop, visible])

  const reportImpressions = useCallback(() => {
    const recommId = currentRecommendation.current
    if (!tracking.current || !navigation.isFocused() || !recommId || viewable.current.recommId !== recommId) return
    const itemIds = viewable.current.itemIds.filter((id) => !seen.current.has(id))
    if (!itemIds.length) return
    for (const id of itemIds) seen.current.add(id)
    void api('/rec/batch-impression', { method: 'POST', body: { itemIds, recommId } }).catch(() => {
      if (currentRecommendation.current === recommId) itemIds.forEach((id) => seen.current.delete(id))
    })
  }, [navigation])
  const report = useRef(reportImpressions)
  report.current = reportImpressions
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken<Article>[] }) => {
    viewable.current = { recommId: currentRecommendation.current, itemIds: viewableItems.map(({ item }) => item.articleId) }
    report.current()
  })
  const viewability = useRef({ itemVisiblePercentThreshold: 65, minimumViewTime: 900 })
  useEffect(() => {
    if (!visible || !feed.recommId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(reportImpressions, viewability.current.minimumViewTime)
    }
    schedule()
    const unsubscribe = navigation.addListener('focus', schedule)
    return () => { clearTimeout(timer); unsubscribe() }
  }, [feed.recommId, navigation, reportImpressions, visible])

  const { load, update, dismiss, recommId, showNewContent: applyNewContent } = feed
  useEffect(() => {
    const loaded = feed.page > 0 || ((kind === 'latest' || kind === 'hot') && !!feed.error)
    if (firstReady.current || feed.loading || !loaded || !onFirstReady) return
    const frame = requestAnimationFrame(() => {
      firstReady.current = true
      onFirstReady()
    })
    return () => cancelAnimationFrame(frame)
  }, [feed.error, feed.loading, feed.page, kind, onFirstReady])
  useEffect(() => {
    if (!activePage || !needsNextPage.current) return
    needsNextPage.current = false
    if (!feed.error && feed.items.length) void load()
  }, [activePage, feed.error, feed.items.length, load])
  const emptyState: EmptyState = feed.loading ? 'loading' : feed.error ? 'error' : 'empty'
  const refresh = useCallback(async () => {
    if (refreshInFlight.current) return
    refreshInFlight.current = true
    setRefreshState(emptyState)
    try { await load(true, true) }
    finally {
      refreshInFlight.current = false
      setRefreshState(undefined)
    }
  }, [emptyState, load])
  const pull = usePullToRefresh({ enabled: activePage, refreshing, onRefresh: refresh })
  useEffect(() => {
    if (!visible) return
    const parent = navigation as typeof navigation & { addListener: (event: 'tabPress', listener: () => void) => () => void }
    return parent.addListener('tabPress', () => {
      if (!navigation.isFocused()) return
      list.current?.scrollToOffset({ offset: 0 })
      if (!isOfflineReadingSupported) void refresh()
    })
  }, [navigation, refresh, visible])

  const vote = useCallback(async (item: Article, choice: ArticleVote) => {
    if (!requireUser() || voting.current.has(item.articleId)) return
    const id = item.articleId
    if (isOfflineReadingSupported && viewerId) {
      const displayed = applyArticleActions(item, actionState)
      const { value } = nextArticleReaction(displayed, choice)
      try {
        await queueArticleAction(viewerId, item, { kind: 'vote', value: value.liked ? 'like' : value.disliked ? 'dislike' : 'none' }, recommId)
        if (currentViewer.current === viewerId && kind === 'discover' && value.disliked) {
          if (!dismiss(id) && !applyNewContent()) void load()
        }
      } catch (error) {
        if (currentViewer.current === viewerId) Alert.alert(message(error, locale))
      }
      return
    }
    const controller = new AbortController()
    voting.current.set(id, controller)
    const shouldLeave = kind === 'discover' && choice === 'dislike' && !item.disliked
    const start = Date.now()
    const { path, value } = nextArticleReaction(item, choice)
    const changeReaction = (reaction?: ArticleReaction) => {
      setReacting((previous) => {
        const rows = new Map(previous?.viewerId === viewerId ? previous?.rows ?? noReactions : noReactions)
        if (reaction) rows.set(id, reaction)
        else rows.delete(id)
        return { viewerId, rows }
      })
    }
    if (shouldLeave) setLeaving((previous) => new Set([...previous, id]))
    else changeReaction(value)
    try {
      assertSuccess(await api(path, {
        method: 'POST', body: { articleId: id, recommId }, signal: controller.signal,
      }))
      if (shouldLeave && !reduceMotion) {
        const remaining = Math.max(0, dismissDuration - (Date.now() - start))
        if (remaining) await new Promise<void>((resolve) => setTimeout(resolve, remaining))
      }
      if (controller.signal.aborted || currentViewer.current !== viewerId) return
      if (shouldLeave) {
        if (!dismiss(id) && !applyNewContent()) void load()
      } else {
        update(id, value)
      }
    } catch (error) {
      if (!controller.signal.aborted && currentViewer.current === viewerId) Alert.alert(message(error, locale))
    } finally {
      if (voting.current.get(id) === controller) {
        voting.current.delete(id)
        if (!shouldLeave && currentViewer.current === viewerId) changeReaction()
        if (shouldLeave) setLeaving((previous) => {
          const next = new Set(previous)
          next.delete(id)
          return next
        })
      }
    }
  }, [actionState, applyNewContent, dismiss, kind, load, locale, recommId, reduceMotion, requireUser, update, viewerId])

  const homeFeed = kind === 'today' || kind === 'discover' ? kind : undefined
  const following = kind === 'latest' || kind === 'hot'
  const renderItem = useCallback<ListRenderItem<Article>>(({ item, index }) => {
    const optimistic = reactions.get(item.articleId)
    return <FeedRow article={optimistic ? { ...item, ...optimistic } : item} first={index === 0}
      kind={kind} homeFeed={homeFeed} following={following} recommId={recommId}
      leaving={leaving.has(item.articleId)} reduceMotion={reduceMotion} onVote={vote}
      entranceProgress={progressByArticle?.get(item.articleId)} entranceActive={entranceActive} />
  }, [entranceActive, following, homeFeed, kind, leaving, progressByArticle, reactions, recommId, reduceMotion, vote])

  const nearEnd = useCallback(() => {
    if (feed.error || !feed.items.length) return
    if (activePage) void load()
    else needsNextPage.current = true
  }, [activePage, feed.error, feed.items.length, load])

  const empty = kind === 'latest' ? { title: t('暂时没有新动态', 'No new activity yet'), description: t('你关注的人或订阅源有更新时，会展示在这里。', 'Updates from people and sources you follow will appear here.') }
    : kind === 'hot' ? { title: t('今天暂无更新', 'No updates today'), description: t('当天四星及以上信息源的新文章会展示在这里。', 'Today’s articles from sources rated four stars or higher will appear here.') }
      : { title: t('暂无数据', 'No articles yet'), description: t('当前没有内容，稍后再来看看吧', 'Check back later for new articles.') }
  const visibleEmptyState = refreshState ?? emptyState
  const retryEmpty = () => { if (!refreshInFlight.current) void load(true) }
  const showNewContent = () => {
    applyNewContent()
    list.current?.scrollToOffset({ offset: 0, animated: !reduceMotion })
  }
  const filterNotice = feed.filteringPending ? <FollowingFilterNotice /> : null

  return <View style={{ flex: 1 }}>
    {header && <View style={{ paddingTop: top }}>{header}</View>}
    {contentTopInset === 0 && filterNotice}
    <View style={styles.viewport}>
      <Animated.FlatList
        ref={bindList}
        data={feed.items} keyExtractor={articleKey} renderItem={renderItem}
        style={pull.custom ? { transform: [{ translateY: pull.gap }] } : undefined}
        contentContainerStyle={[styles.listContent, { paddingTop: contentTopInset, paddingBottom: tabBarInset }]}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled directionalLockEnabled scrollsToTop={activePage}
        automaticallyAdjustsScrollIndicatorInsets={false} contentInsetAdjustmentBehavior="never"
        onRefresh={usesPlatformRefresh ? refresh : undefined} refreshing={usesPlatformRefresh ? refreshing : undefined}
        progressViewOffset={usesPlatformRefresh && refreshIndicatorTop > 0 ? refreshIndicatorTop : undefined}
        alwaysBounceVertical={pull.custom}
        onScroll={pull.custom ? pull.onScroll : undefined}
        onScrollBeginDrag={pull.custom ? pull.onScrollBeginDrag : undefined}
        onScrollEndDrag={pull.custom ? pull.onScrollEndDrag : undefined}
        scrollEventThrottle={pull.custom ? 16 : undefined}
        onViewableItemsChanged={onViewableItemsChanged.current} viewabilityConfig={viewability.current}
        onEndReachedThreshold={0.55} onEndReached={nearEnd}
        ListHeaderComponent={contentTopInset > 0 ? filterNotice : null}
        ListEmptyComponent={visibleEmptyState === 'loading' ? <FeedSkeleton active={activePage && !refreshing} />
          : visibleEmptyState === 'error' ? <FeedMessage title={t('加载失败', 'Couldn’t load content')} description={t('网络故障，请检查网络后重试', 'Check your connection and try again.')} label={t('重新加载', 'Reload')}
            onPress={retryEmpty} />
            : <FeedMessage {...empty} label={emptyAction ? t('添加信息源', 'Add a source') : t('刷新试试', 'Refresh')} onPress={emptyAction ?? retryEmpty} />}
        ListFooterComponent={feed.items.length ? <FeedFooter loading={feed.loading && !refreshing} end={!feed.more}
          newContent={feed.hasNewContent ? showNewContent : undefined} retry={feed.error ? () => void load(!feed.more) : undefined} /> : null}
      />
      <PullRefreshIndicator pull={pull} top={refreshIndicatorTop} />
    </View>
  </View>
})

function useFeedEntrance(items: Article[], enabled: boolean) {
  const [timeline] = useState(() => new Animated.Value(0))
  const [progressByArticle, setProgressByArticle] = useState<ReadonlyMap<number, Animated.AnimatedInterpolation<number>>>()
  const [finished, setFinished] = useState(false)
  if (!progressByArticle && items.length) {
    // Give each initial row one interval on the same clock, with a quick fade and a softer landing.
    const initialRows = enabled ? items.slice(0, entranceRowCount) : []
    setProgressByArticle(new Map(initialRows.map(({ articleId }, index) => [articleId, timeline.interpolate({
      inputRange: [index, index + 0.5, index + 1],
      outputRange: [0, 0.75, 1],
      extrapolate: 'clamp',
    })])))
  }
  useEffect(() => {
    if (!progressByArticle?.size || finished) return
    if (!enabled) {
      setFinished(true)
      return
    }
    const animation = Animated.timing(timeline, {
      toValue: progressByArticle.size,
      duration: progressByArticle.size * entranceRowDuration,
      easing: Easing.linear,
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    })
    animation.start(({ finished }) => { if (finished) setFinished(true) })
    return () => animation.stop()
  }, [enabled, finished, progressByArticle, timeline])
  return { progressByArticle, entranceActive: enabled && !finished }
}

function FollowingFilterNotice() {
  const { t } = useI18n()
  const p = usePalette()
  return <Text style={[styles.filterNotice, { color: p.secondary }]}>
    {t('部分信息源正在按你的规则处理，处理后下拉刷新即可看到更多内容。', 'Some sources are being filtered. Pull down to refresh when more articles are ready.')}
  </Text>
}

const FeedRow = memo(function FeedRow({ article, first, kind, homeFeed, following, recommId, leaving, reduceMotion, onVote,
  entranceProgress, entranceActive,
}: {
  article: Article
  first: boolean
  kind: FeedKind
  homeFeed?: 'today' | 'discover'
  following: boolean
  recommId?: string
  leaving: boolean
  reduceMotion: boolean
  onVote: (article: Article, choice: 'like' | 'dislike') => void
  entranceProgress?: Animated.AnimatedInterpolation<number>
  entranceActive: boolean
}) {
  const display = leaving ? { ...article, disliked: true, liked: false,
    likeCnt: Math.max(0, (article.likeCnt || 0) - Number(!!article.liked)) } : article
  const card = <ArticleCard article={display} recommId={recommId} first={first} feed={kind} homeFeed={homeFeed} following={following}
    onVote={(choice) => onVote(article, choice)} />
  const row = homeFeed === 'discover' ? <DiscoverCard leaving={leaving} reduceMotion={reduceMotion}>{card}</DiscoverCard> : card
  if (!entranceProgress) return row
  // Keep the card mounted when the entrance releases its native opacity and transform.
  const entranceStyle = entranceActive ? {
    opacity: entranceProgress,
    transform: [{ translateY: entranceProgress.interpolate({ inputRange: [0, 1], outputRange: [entranceOffset, 0] }) }],
  } : undefined
  return <Animated.View collapsable={false} style={entranceStyle}>{row}</Animated.View>
})

function DiscoverCard({ leaving, reduceMotion, children }: { leaving: boolean; reduceMotion: boolean; children: ReactNode }) {
  const height = useRef(0)
  const [limit, setLimit] = useState(0)
  const progress = useRef(new Animated.Value(leaving ? 1 : 0)).current
  const isCollapsing = useRef(leaving)
  useEffect(() => {
    if (!leaving && !isCollapsing.current) return
    if (leaving) {
      isCollapsing.current = true
      if (height.current) setLimit(height.current)
    }
    const restoreSize = () => {
      isCollapsing.current = false
      setLimit(0)
    }
    if (reduceMotion) {
      progress.setValue(leaving ? 1 : 0)
      if (!leaving) restoreSize()
      return
    }
    const animation = Animated.timing(progress, {
      toValue: leaving ? 1 : 0,
      duration: dismissDuration,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: false,
    })
    animation.start(({ finished }) => { if (finished && !leaving) restoreSize() })
    return () => animation.stop()
  }, [leaving, progress, reduceMotion])

  return <Animated.View pointerEvents={leaving ? 'none' : 'auto'}
    accessibilityElementsHidden={leaving} importantForAccessibility={leaving ? 'no-hide-descendants' : 'auto'}
    style={[styles.dismissable, (leaving || limit > 0) && {
      height: progress.interpolate({ inputRange: [0, 1], outputRange: [limit || height.current, 0] }),
      opacity: progress.interpolate({ inputRange: [0, 0.44, 1], outputRange: [1, 0.98, 0] }),
      transform: [
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) },
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.99] }) },
      ],
    }]}>
    <View onLayout={({ nativeEvent: { layout } }) => {
      if (layout.height > 0) height.current = layout.height
    }}>{children}</View>
    {leaving && <View pointerEvents="none" style={styles.dismissShade} />}
  </Animated.View>
}

const styles = StyleSheet.create({
  viewport: { flex: 1, overflow: 'hidden' },
  listContent: { flexGrow: 1 },
  filterNotice: { fontSize: 12, lineHeight: 19, paddingHorizontal: 16, paddingVertical: 8 },
  dismissable: { overflow: 'hidden' },
  dismissShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(118, 118, 128, 0.055)' },
})
