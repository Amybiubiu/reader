import { Stack, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, FlatList, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { MainTabHeader } from '../components/MainTabHeader'
import { useReaderTabBarInset } from '../components/ReedTabBar'
import { ArticleDetailLink } from '../components/ArticleDetailLink'
import { Avatar, Page, Text } from '../components/ui'
import { api, assertSuccess, message, timeAgo, type User } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { AccountListFooter, AccountLoading, AccountRetry } from './AccountListStates'

type Notice = { noticeId: number; unread: boolean; type: string; createdAt: number; actorUser?: User; targetArticle?: { articleId: number; title?: string }; targetComment?: { commentId: number; content: string }; appealReview?: { reviewNote?: string } }
const descriptions: Record<string, readonly [string, string]> = {
  ARTICLE_LIKE: ['赞了你的文章', 'Liked your article'],
  COMMENT_LIKE: ['赞了你的评论', 'Liked your comment'],
  ARTICLE_COMMENT: ['评论了你的文章', 'Commented on your article'],
  COMMENT_REPLY: ['回复了你的评论', 'Replied to your comment'],
  APPEAL_REVIEW_RESULT: ['申诉审核结果', 'Appeal review result'],
}

export function Notifications({ inTab = false }: { inTab?: boolean }) {
  const tabBarInset = useReaderTabBarInset()
  const p = usePalette()
  const { t, locale } = useI18n()
  const { height } = useWindowDimensions()
  const [items, setItems] = useState<Notice[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [unreadCount, setUnreadCount] = useState(0)
  const [readingAll, setReadingAll] = useState(false)
  const cursor = useRef<number | null>(null)
  const request = useRef<AbortController | null>(null)
  const failedReset = useRef(true)
  const hasItems = useRef(false)
  const reading = useRef(new Set<number>())
  const markingAll = useRef(false)
  const enteredTab = useRef(false)

  const load = useCallback(async (reset = false) => {
    if (!reset && (!cursor.current || request.current)) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setRefreshing(reset && hasItems.current)
    setError(null)
    try {
      const result = await api<{ items: Notice[]; nextCursor: number | null; hasMore: boolean; unreadCount?: number }>('/notifications',
        { params: { limit: 20, cursor: reset ? null : cursor.current }, signal: controller.signal })
      if (controller.signal.aborted) return
      const nextItems = Array.isArray(result?.items) ? result.items : []
      hasItems.current = nextItems.length > 0 || (!reset && hasItems.current)
      cursor.current = result?.hasMore ? result.nextCursor : null
      if (typeof result?.unreadCount === 'number') setUnreadCount(result.unreadCount)
      else if (reset) setUnreadCount(nextItems.filter((item) => item.unread).length)
      setItems((previous) => reset ? nextItems : [...previous, ...nextItems.filter((item) => !previous.some((other) => other.noticeId === item.noticeId))])
    } catch (cause) {
      if (!controller.signal.aborted) { failedReset.current = reset; setError(cause) }
    } finally {
      if (request.current === controller) { request.current = null; setLoading(false); setRefreshing(false) }
    }
  }, [])
  useEffect(() => {
    void load(true)
    return () => request.current?.abort()
  }, [load])
  useFocusEffect(useCallback(() => {
    if (!inTab) return
    if (enteredTab.current && !request.current) void load(true)
    enteredTab.current = true
  }, [inTab, load]))

  async function read(ids?: number[]) {
    if (markingAll.current || ids?.some((id) => reading.current.has(id))) return
    if (ids) ids.forEach((id) => reading.current.add(id))
    else { markingAll.current = true; setReadingAll(true) }
    try {
      const response = await api<{ success: boolean; unreadCount?: number }>(ids ? '/notifications/read' : '/notifications/read-all',
        { method: 'POST', body: ids ? { noticeIds: ids } : undefined })
      assertSuccess(response?.success)
      setItems((previous) => previous.map((item) => !ids || ids.includes(item.noticeId) ? { ...item, unread: false } : item))
      if (!ids || typeof response?.unreadCount === 'number') setUnreadCount(response?.unreadCount ?? 0)
      else setUnreadCount((count) => Math.max(0, count - ids.length))
    } catch (cause) { Alert.alert(message(cause, locale)) }
    finally {
      if (ids) ids.forEach((id) => reading.current.delete(id))
      else { markingAll.current = false; setReadingAll(false) }
    }
  }

  const disabled = unreadCount <= 0 || readingAll
  const readAllAction = <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy: readingAll }}
    onPress={() => void read()} disabled={disabled} style={styles.headerAction}>
    <Text style={[styles.readAll, { color: disabled ? p.tertiary : p.foreground }]}>{readingAll ? t('处理中…', 'Marking…') : t('全部已读', 'Mark All as Read')}</Text>
  </Pressable>
  return <Page footer={!inTab}>
    {inTab ? <MainTabHeader title={t('消息', 'Messages')} trailing={readAllAction} />
      : <Stack.Screen options={{ title: t('通知', 'Notifications'), headerRight: () => readAllAction }} />}
    <FlatList data={items} keyExtractor={(item) => String(item.noticeId)} refreshing={refreshing} onRefresh={() => void load(true)}
      contentContainerStyle={inTab && { paddingBottom: tabBarInset }}
      onEndReachedThreshold={0.35} onEndReached={() => { if (!error) void load() }}
      renderItem={({ item, index }) => {
        const preview = item.targetComment?.content || item.targetArticle?.title || item.appealReview?.reviewNote
        const actor = item.actorUser?.username || (item.type === 'APPEAL_REVIEW_RESULT' ? t('系统通知', 'System') : t('有人', 'Someone'))
        const copy = descriptions[item.type]
        const description = copy ? t(...copy) : t('与你有新的互动', 'Interacted with you')
        const articleId = item.targetArticle?.articleId
        const markRead = () => { if (item.unread) void read([item.noticeId]) }
        const row = <Pressable accessibilityRole="button" accessibilityLabel={[actor, description, preview].filter(Boolean).join(t('，', ', '))}
          onPress={articleId ? undefined : markRead}
          style={({ pressed }) => [styles.item, index === 0 ? styles.firstItem : { borderTopColor: p.border, borderTopWidth: StyleSheet.hairlineWidth },
            pressed && { opacity: 0.65 }]}>
          <View collapsable={false} style={styles.noticeRow}>
            <View>
              <Avatar uri={item.actorUser?.avatar} name={item.actorUser?.username} userId={item.actorUser?.userId} size={38} />
              {item.unread && <View style={[styles.unreadDot, { borderColor: p.background }]} />}
            </View>
            <View style={styles.noticeBody}>
              <Text numberOfLines={1} style={[styles.actor, { color: p.dark ? p.foreground : '#2d3330' }]}>
                {actor}
              </Text>
              <Text style={[styles.meta, { color: p.dark ? p.secondary : '#68706b' }]}>
                {description}{t('　', ' · ')}{timeAgo(item.createdAt, locale)}
              </Text>
              {!!preview && <View style={[styles.quote, { borderColor: p.border }]}>
                <Text style={[styles.preview, { color: p.dark ? p.secondary : '#636a65' }]} numberOfLines={2}>{preview}</Text>
              </View>}
            </View>
          </View>
        </Pressable>
        return articleId ? <ArticleDetailLink articleId={articleId} commentId={item.targetComment?.commentId}
          showComments={!!item.targetComment} onOpen={markRead}>{row}</ArticleDetailLink> : row
      }}
      ListEmptyComponent={loading ? <AccountLoading size={22} style={{ minHeight: height * 0.52 }} />
        : error ? <AccountRetry title={t('通知加载失败', 'Could Not Load Notifications')}
          description={t('网络好像不太稳定，稍后再试一次', 'Check your connection and try again.')}
          retry={() => void load(true)} style={{ minHeight: height * 0.6 }} />
          : <View style={[styles.empty, { minHeight: height * 0.52 }]}>
            <Text accessibilityRole="header" style={styles.emptyTitle}>{t('暂无通知', 'No Notifications Yet')}</Text>
            <Text style={[styles.emptyDescription, { color: p.dark ? p.secondary : '#6f7672' }]}>{t('有人点赞、评论或回复你时，会出现在这里', 'Likes, comments, and replies will appear here.')}</Text>
          </View>}
      ListFooterComponent={items.length > 0 ? <AccountListFooter loading={loading && !refreshing}
        hasMore={cursor.current != null} onRetry={error ? () => void load(failedReset.current) : undefined} /> : undefined} />
  </Page>
}

const styles = StyleSheet.create({
  headerAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  readAll: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  item: { marginHorizontal: 20, paddingVertical: 18 },
  noticeRow: { flexDirection: 'row', gap: 11 },
  firstItem: { paddingTop: 6 },
  unreadDot: { position: 'absolute', right: 1, top: 1, width: 8, height: 8, borderRadius: 4, borderWidth: 2, backgroundColor: '#ff1852' },
  noticeBody: { flex: 1, minWidth: 0 },
  actor: { fontSize: 14, lineHeight: 21, fontWeight: '500' },
  meta: { fontSize: 13, lineHeight: 19 },
  preview: { fontSize: 14, lineHeight: 21 },
  quote: { marginTop: 7, borderLeftWidth: 5, paddingLeft: 9, borderRadius: 2 },
  empty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, lineHeight: 28, fontWeight: '500', textAlign: 'center' },
  emptyDescription: { fontSize: 14, lineHeight: 22, marginTop: 8, textAlign: 'center' },
})
