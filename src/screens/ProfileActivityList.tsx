import { useArticleActions } from '../learning/article-actions'
import { memo, useCallback, useMemo, useRef, type ReactNode } from 'react'
import { Animated, RefreshControl, StyleSheet, View, findNodeHandle, type FlatList, type ListRenderItem, type ScrollViewProps } from 'react-native'
import type { Article } from '../lib/api'
import { usePalette, useSession } from '../lib/state'
import { AccountArticleSkeleton, AccountEmpty, AccountListFooter, AccountLoading, AccountRetry } from './AccountListStates'
import { ProfileBookmarkToolbar, type BookmarkMode, type ProfileBookmarkFolder } from './ProfileBookmarks'
import { profileItemKey, useProfileActivityPage, type ProfileActivityStore, type ProfileItem, type ProfileTab } from './useProfileActivity'
import { useI18n } from '../lib/i18n'

type FolderRow = { folder: ProfileBookmarkFolder }
export type ProfileActivityItem = ProfileItem | FolderRow
export type ProfileListItem = ProfileActivityItem

type Props = {
  tab: ProfileTab
  store: ProfileActivityStore
  active: boolean
  prepare: boolean
  listRef?: (list: FlatList<ProfileListItem> | null) => void
  onScrollHostChange?: (tag: number | null) => void
  initialOffset?: number
  onScroll?: ScrollViewProps['onScroll']
  onScrollBeginDrag?: ScrollViewProps['onScrollBeginDrag']
  onScrollEndDrag?: ScrollViewProps['onScrollEndDrag']
  onScrollSettled?: ScrollViewProps['onMomentumScrollEnd']
  onContentSizeChange?: ScrollViewProps['onContentSizeChange']
  header?: ReactNode
  headerHeight?: number
  minHeight?: number
  paddingBottom: number
  fallbackPosts?: Article[]
  offlinePosts?: boolean
  own?: boolean
  disabled?: boolean
  placeholder?: ReactNode
  site?: boolean
  emptyLabel?: string
  saved?: {
    mode: BookmarkMode
    rows: FolderRow[]
    loading: boolean
    error: unknown
    retry: () => void
    select: (mode: BookmarkMode) => void
  }
  refreshing?: boolean
  onRefresh?: () => void
  refreshTint?: string
  renderItem: ListRenderItem<ProfileActivityItem>
}

const emptyRows: ProfileListItem[] = []

function keyForRow(item: ProfileListItem) {
  return 'folder' in item ? 'folder-' + item.folder.id : profileItemKey(item)
}

export const ProfileActivityList = memo(function ProfileActivityList({
  tab, store, active, prepare, listRef, onScrollHostChange, initialOffset, onScroll, onScrollBeginDrag, onScrollEndDrag, onScrollSettled, onContentSizeChange,
  header, headerHeight, minHeight, paddingBottom, fallbackPosts, offlinePosts, own, disabled, placeholder, site, emptyLabel,
  saved, refreshing = false, onRefresh, refreshTint, renderItem,
}: Props) {
  const { t } = useI18n()
  const { green } = usePalette()
  const usingOfflinePosts = !!offlinePosts && tab.id === 'posts' && !!fallbackPosts?.length
  const activity = useProfileActivityPage(store, tab, prepare && !disabled && !usingOfflinePosts)
  const savedTab = tab.id === 'saved' ? saved : undefined
  const showingFolders = savedTab?.mode === 'folders'
  const baseRows = (usingOfflinePosts ? fallbackPosts : activity.rows ?? (tab.id === 'posts' ? fallbackPosts : undefined)) ?? emptyRows
  const { user } = useSession()
  const actions = useArticleActions(own ? user?.userId : undefined)
  const articleRows = useMemo(() => {
    if (!own || (tab.id !== 'saved' && tab.id !== 'liked') || !actions.size) return baseRows
    const rows = new Map(baseRows.map((row) => [keyForRow(row), row]))
    const kind = tab.id === 'saved' ? 'bookmark' : 'vote'
    for (const action of actions.values()) {
      if (action.kind !== kind) continue
      const key = profileItemKey(action.article)
      if (action.value === true || action.value === 'like') {
        if (!rows.has(key)) rows.set(key, action.article)
      } else rows.delete(key)
    }
    return [...rows.values()]
  }, [actions, baseRows, own, tab.id])
  const rows = disabled ? emptyRows : showingFolders ? savedTab.rows : articleRows
  const source = showingFolders ? savedTab : activity
  const { loading, error, retry } = source

  // Native contentOffset initializes a scene on mount. Later restores use its ref so that
  // rendering newly loaded rows cannot reset an already scrolled scene.
  const contentOffset = useRef(initialOffset == null ? undefined : { x: 0, y: initialOffset }).current
  const contentStyle = useMemo(() => ({ minHeight, paddingBottom }), [minHeight, paddingBottom])
  const folderMode = savedTab?.mode
  const selectFolderMode = savedTab?.select
  const count = rows.length
  const listHeader = useMemo(() => {
    if (header != null) return <>{header}</>
    if (headerHeight == null && !folderMode) return null
    return <>
      {headerHeight != null && <View pointerEvents="none" style={{ height: headerHeight }} />}
      {folderMode && selectFolderMode && <ProfileBookmarkToolbar mode={folderMode} count={count} select={selectFolderMode} />}
    </>
  }, [count, folderMode, header, headerHeight, selectFolderMode])
  const listEmpty = useMemo(() => {
    if (disabled || placeholder !== undefined) return placeholder == null ? null : <>{placeholder}</>
    if (loading) return site ? <AccountArticleSkeleton /> : <AccountLoading />
    if (error) return <AccountRetry compact title={t('加载失败', 'Couldn’t load content')} retry={retry} />
    return <AccountEmpty variant={showingFolders ? 'plain' : 'articles'}>{emptyLabel}</AccountEmpty>
  }, [disabled, emptyLabel, error, loading, placeholder, retry, showingFolders, site, t])
  const paging = !showingFolders && !usingOfflinePosts
  const listFooter = !disabled && count > 0 && (paging || !!error)
    ? <AccountListFooter loading={paging && activity.loading && !activity.refreshing}
      hasMore={!paging || activity.hasMore} onRetry={error ? retry : undefined} />
    : undefined
  const refreshControl = useMemo(() => onRefresh && <RefreshControl refreshing={active && refreshing}
    enabled={active} onRefresh={active ? onRefresh : undefined} tintColor={refreshTint ?? green} colors={[green]} />,
  [active, green, onRefresh, refreshTint, refreshing])
  const load = activity.load
  const loadMore = useCallback(() => { void load() }, [load])
  const canLoadMore = active && !disabled && paging && count > 0 && activity.hasMore && !loading && !error
  const attachList = useCallback((list: FlatList<ProfileListItem> | null) => {
    listRef?.(list)
    if (onScrollHostChange) onScrollHostChange(findNodeHandle(list?.getNativeScrollRef() ?? null))
  }, [listRef, onScrollHostChange])

  return <Animated.FlatList
    ref={attachList}
    style={styles.list}
    data={rows}
    renderItem={renderItem}
    keyExtractor={keyForRow}
    ListHeaderComponent={listHeader}
    ListEmptyComponent={listEmpty}
    ListFooterComponent={listFooter}
    contentContainerStyle={contentStyle}
    contentOffset={contentOffset}
    onScroll={onScroll}
    scrollEventThrottle={16}
    onScrollEndDrag={onScrollEndDrag ?? onScrollSettled}
    onScrollBeginDrag={onScrollBeginDrag}
    onMomentumScrollEnd={onScrollSettled}
    onContentSizeChange={onContentSizeChange}
    onEndReachedThreshold={0.4}
    onEndReached={canLoadMore ? loadMore : undefined}
    initialNumToRender={6}
    maxToRenderPerBatch={5}
    windowSize={headerHeight == null ? 9 : 5}
    nestedScrollEnabled
    directionalLockEnabled
    showsVerticalScrollIndicator={false}
    contentInsetAdjustmentBehavior="never"
    scrollsToTop={active}
    bounces
    alwaysBounceVertical={headerHeight != null || minHeight != null}
    refreshControl={refreshControl}
  />
})

const styles = StyleSheet.create({
  list: { flex: 1 },
})
