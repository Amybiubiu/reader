import { Image } from 'expo-image'
import { router } from 'expo-router'
import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  Animated, Easing, Platform, Pressable, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent,
} from 'react-native'
import { type Comment, type User } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import type { CommentTarget } from '../lib/useOptimisticDiscussion'
import { useReduceMotion, type MenuAnchor } from './AnchoredMenu'
import { NativeMenuButton, hasNativeMenu, type NativeMenuAction } from './NativeMenuButton'
import { GlassControlSurface } from './GlassControl'
import { Avatar, Text } from './ui'

type DiscussionProps = {
  comments: Comment[]
  articleAuthorId?: number
  user: User | null
  hasLabels: boolean
  activeCommentId: number
  localKeys: ReadonlyMap<number, number>
  anchor: RefObject<View | null>
  onAnchorLayout: () => void
  onLayout: (event: LayoutChangeEvent) => void
  onReply: (target?: CommentTarget, row?: View | null) => void
  onLike: (comment: Comment) => void
  onMenu: (comment: Comment, anchor: MenuAnchor) => void
  menuActions: (comment: Comment) => readonly NativeMenuAction[]
}

const openUser = (userId: number) => router.push({ pathname: '/user/[id]', params: { id: String(userId) } })
const englishLikes = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const englishDate = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric' })
const englishClock = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' })

export function formatLikeCount(count?: number, locale: 'en' | 'zh-CN' = 'zh-CN') {
  if (!count || count < 1) return ''
  if (locale === 'en') return englishLikes.format(count)
  return count < 10000 ? String(count) : `${(count / 10000).toFixed(1)}w`
}

export function commentDate(value?: number | string, locale: 'en' | 'zh-CN' = 'zh-CN') {
  if (!value) return ''
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value)
  if (!Number.isFinite(date.getTime())) return ''
  const now = new Date()
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60000)
  const calendarDay = (time: Date) => Date.UTC(time.getFullYear(), time.getMonth(), time.getDate()) / 86400000
  const days = calendarDay(now) - calendarDay(date)
  const twoDigits = (number: number) => String(number).padStart(2, '0')
  if (locale === 'en') {
    if (minutes < 1) return 'Just now'
    if (minutes < 60) return `${minutes} min ago`
    if (!days) return `${Math.floor(minutes / 60)} hr ago`
    if (days === 1) return `Yesterday ${englishClock.format(date)}`
    if (days <= 5) return `${days} days ago`
    return englishDate.format(date)
  }
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes}分钟前`
  if (!days) return `${Math.floor(minutes / 60)}小时前`
  if (days === 1) return `昨天 ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`
  if (days <= 5) return `${days}天前`
  return `${date.getFullYear()}年${twoDigits(date.getMonth() + 1)}月${twoDigits(date.getDate())}日`
}

function CommentBody({ comment }: { comment: Comment }) {
  const p = usePalette()
  const { t } = useI18n()
  const { width, fontScale } = useWindowDimensions()
  const [expanded, setExpanded] = useState(false)
  const [measurement, setMeasurement] = useState<{ key: string; limit?: number }>({ key: '' })
  const rejected = comment.mod === 'rejected'
  const content = rejected ? t('该评论因违规已被隐藏', 'This comment was hidden for violating the rules') : comment.content
  const replyPrefix = t('回复 ', 'Reply to ')
  const measureKey = JSON.stringify([width, fontScale, content, replyPrefix, comment.replyUsername])
  const measured = measurement.key === measureKey
  const truncated = measured && measurement.limit != null && !expanded
  const replyName = comment.replyToSecondComment ? comment.replyUsername : undefined
  const prefixLength = replyName ? Array.from(replyPrefix + replyName + '  ').length : 0
  const displayed = truncated ? Array.from(content).slice(0, Math.max(0, measurement.limit! - prefixLength)).join('').trimEnd() : content
  const expand = () => setExpanded(true)

  return <Text lineBreakStrategyIOS="standard"
      accessibilityActions={truncated ? [{ name: 'expand', label: t('展开', 'Show more') }] : undefined}
      onAccessibilityAction={truncated ? ({ nativeEvent }) => { if (nativeEvent.actionName === 'expand') expand() } : undefined}
      onTextLayout={(event) => {
        const { lines } = event.nativeEvent
        if (!measured) {
          if (lines.length <= 5) { setMeasurement({ key: measureKey }); return }
          const last = Array.from(lines[4].text.trimEnd()).length
          const suffixWidth = 40 * fontScale
          const room = last - Math.ceil(last * suffixWidth / Math.max(1, lines[4].width))
          const before = lines.slice(0, 4).reduce((count, line) => count + Array.from(line.text).length, 0)
          setMeasurement({ key: measureKey, limit: before + Math.max(0, room) })
        } else if (truncated && lines.length > 5 && measurement.limit! > prefixLength) {
          setMeasurement({ key: measureKey, limit: Math.max(prefixLength, measurement.limit! - 4) })
        }
      }} style={styles.content} selectable>
      {!!replyName && <>
        {replyPrefix}<Text onPress={comment.replyUserId ? () => openUser(comment.replyUserId!) : undefined}
          style={{ color: p.secondary }}>{replyName}</Text>{'  '}
      </>}
      {displayed}
      {truncated && <>{' '}<Text accessibilityLabel={t('展开', 'Show more')} accessibilityRole="button" onPress={(event) => {
        event.stopPropagation()
        expand()
      }} style={{ color: p.secondary }}>{t('展开', 'More')}</Text></>}
    </Text>
}

function CommentRow({ comment, root, articleAuthorId, onReply, onLike, onMenu, menuActions, anchor, onAnchorLayout, reducedMotion }: {
  comment: Comment
  root?: Comment
  articleAuthorId?: number
  onReply: DiscussionProps['onReply']
  onLike: DiscussionProps['onLike']
  onMenu: DiscussionProps['onMenu']
  menuActions: DiscussionProps['menuActions']
  anchor?: RefObject<View | null>
  onAnchorLayout: () => void
  reducedMotion: boolean
}) {
  const p = usePalette()
  const { locale, t } = useI18n()
  const { width } = useWindowDimensions()
  const rejected = comment.mod === 'rejected'
  const pending = comment.commentId < 0
  const actionColor = p.dark ? p.secondary : '#333c'
  const rowRef = useRef<View>(null)
  const row = anchor ?? rowRef
  const menuAnchor = useRef<View>(null)
  const [bodyPressed, setBodyPressed] = useState(false)
  const highlight = useRef(new Animated.Value(0)).current
  const pulse = useRef(new Animated.Value(1)).current
  const previousLiked = useRef(comment.liked)
  const date = commentDate(comment.gmtCreate, locale)
  const likes = formatLikeCount(comment.likeCount, locale)
  const menuIcon = <View>
    <GlassControlSurface radius={12} />
    <Image source={require('../../assets/reed/icons/more.png')} style={styles.commentMore}
      tintColor={p.dark ? p.foreground : undefined} />
  </View>

  useEffect(() => {
    if (!anchor) return
    if (reducedMotion) {
      highlight.setValue(1)
      const timer = setTimeout(() => highlight.setValue(0), 2000)
      return () => clearTimeout(timer)
    }
    const animation = Animated.sequence([
      Animated.timing(highlight, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(highlight, { toValue: 0, duration: 1300, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== 'web' }),
    ])
    animation.start()
    return () => animation.stop()
  }, [anchor, highlight, reducedMotion])

  useEffect(() => {
    if (!!previousLiked.current === !!comment.liked) return
    previousLiked.current = comment.liked
    if (reducedMotion) return
    pulse.setValue(0)
    const animation = Animated.timing(pulse, { toValue: 1, duration: 200, easing: Easing.out(Easing.ease), useNativeDriver: Platform.OS !== 'web' })
    animation.start()
    return () => { animation.stop(); pulse.setValue(1) }
  }, [comment.liked, pulse, reducedMotion])

  return <View ref={row} testID={'article-comment-row-' + comment.commentId} collapsable={false}
    onLayout={anchor ? onAnchorLayout : undefined}
    style={[styles.comment, bodyPressed && { backgroundColor: p.dark ? '#ffffff06' : '#11111106' }]}>
    {!!anchor && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, {
      opacity: highlight, backgroundColor: p.dark ? '#ffffff0a' : '#0000000a',
    }]} />}
    <Pressable accessibilityRole="button" accessibilityLabel={comment.username} hitSlop={4}
      style={({ pressed }) => [styles.avatar, pressed && styles.fadePressed]} onPress={() => openUser(comment.userId)}>
      <Avatar uri={comment.avatar} name={comment.username} size={root ? 24 : 34} userId={comment.userId} />
    </Pressable>
    <View style={styles.commentRight}>
      <View style={styles.commentHeader}>
        <Text accessibilityRole="link" onPress={() => openUser(comment.userId)} numberOfLines={1}
          style={{ color: p.secondary, fontSize: 14, fontWeight: p.dark ? '500' : '400', flexShrink: 1 }}>{comment.username}</Text>
        {articleAuthorId === comment.userId && <View style={[styles.authorTag, { backgroundColor: p.dark ? p.raised : p.green + '1a' }]}>
          <Text style={{ fontSize: 9, fontWeight: '500', color: p.green }}>{t('作者', 'Author')}</Text>
        </View>}
        <View ref={menuAnchor} collapsable={false} style={styles.menuAnchor}>
          {!pending && <NativeMenuButton label={t('更多评论操作', 'More comment actions')} testID={'native-comment-menu-' + comment.commentId}
            actions={hasNativeMenu ? menuActions(comment) : []} hitSlop={8}
            fallback={<Pressable accessibilityRole="button" accessibilityLabel={t('更多评论操作', 'More comment actions')} hitSlop={8}
              style={({ pressed }) => pressed && styles.fadePressed}
              onPress={() => menuAnchor.current?.measureInWindow((x, y, w, h) => onMenu(comment, { right: width - x - w, top: y + h }))}>
              {menuIcon}
            </Pressable>}>
            {menuIcon}
          </NativeMenuButton>}
        </View>
      </View>
      <Pressable accessible={false} onPress={() => onReply({ comment, root }, row.current)} disabled={rejected || pending}
        onPressIn={() => setBodyPressed(true)} onPressOut={() => setBodyPressed(false)} style={styles.commentContent}>
        <CommentBody comment={comment} />
      </Pressable>
      <View style={styles.commentActions}>
        <Text dynamicTypeRamp="caption1" numberOfLines={1}
          style={{ color: p.tertiary, fontSize: 12, lineHeight: 17, flexShrink: 1 }}>{date}</Text>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" accessibilityLabel={comment.liked ? t('取消评论赞', 'Unlike comment') : t('赞评论', 'Like comment')}
            accessibilityState={{ selected: !!comment.liked }} disabled={pending} onPress={() => onLike(comment)} hitSlop={6}
            style={({ pressed }) => [styles.action, pressed && !reducedMotion && styles.scalePressed]}>
            <Animated.View style={{
              opacity: pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0.8, 1] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.3, 1.2, 1] }) }],
            }}>
              <Image source={comment.liked ? require('../../assets/reed/icons/list-liked.png') : require('../../assets/reed/icons/list-like.png')}
                tintColor={p.dark && !comment.liked ? p.secondary : undefined} style={styles.actionIcon} />
            </Animated.View>
            <Text style={[styles.actionText, { color: actionColor }]}>{likes || t('赞', 'Like')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('回复', 'Reply')} onPress={() => onReply({ comment, root }, row.current)}
            disabled={rejected || pending} hitSlop={6}
            style={({ pressed }) => [styles.action, rejected && { opacity: 0.35 }, pressed && !reducedMotion && styles.scalePressed]}>
            <Image source={require('../../assets/reed/icons/reply.png')} tintColor={p.dark ? p.secondary : undefined}
              style={styles.actionIcon} />
            <Text style={[styles.actionText, { color: actionColor }]}>{t('回复', 'Reply')}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </View>
}

export function ArticleDiscussion({
  comments, articleAuthorId, user, hasLabels, activeCommentId, localKeys, anchor, onAnchorLayout, onLayout, onReply, onLike, onMenu, menuActions,
}: DiscussionProps) {
  const p = usePalette()
  const { t, formatNumber } = useI18n()
  const reducedMotion = useReduceMotion()
  const [shown, setShown] = useState<Record<number, number>>({})
  const rowProps = { articleAuthorId, onReply, onLike, onMenu, menuActions, onAnchorLayout, reducedMotion }

  return <View onLayout={onLayout}>
    <View style={[styles.divider, { backgroundColor: p.dark ? '#ffffff1a' : '#00000014' }]} />
    <Pressable accessibilityRole="button" accessibilityLabel={t('留下你的想法吧', 'Share your thoughts')} onPress={() => onReply()}
      style={({ pressed }) => [styles.entry, pressed && styles.fadePressed]}>
      {!!user?.userId && <Avatar uri={user.avatar} name={user.username} size={34} userId={user.userId} />}
      <View style={[styles.entryField, { backgroundColor: p.raised }]}>
        <Text style={{ color: p.dark ? p.tertiary : p.secondary, fontSize: 14 }}>{t('留下你的想法吧', 'Share your thoughts')}</Text>
      </View>
    </Pressable>
    {comments.length > 0 ? <>
      {comments.map((comment, index) => {
        const replies = comment.replyList ?? []
        const targetIndex = replies.findIndex((reply) => reply.commentId === activeCommentId)
        const parentKey = localKeys.get(comment.commentId) ?? comment.commentId
        const visibleCount = Math.max(shown[parentKey] ?? 1, targetIndex + 1)
        const remainingReplies = replies.length - visibleCount
        return <View key={parentKey} style={index ? styles.nextThread : undefined}>
          {comment.replyToArticle !== false && <CommentRow {...rowProps}
            anchor={comment.commentId === activeCommentId ? anchor : undefined} comment={comment} />}
          {replies.length > 0 && <View style={styles.replies}>
            {replies.slice(0, visibleCount).map((reply) => <CommentRow {...rowProps} key={localKeys.get(reply.commentId) ?? reply.commentId}
              anchor={reply.commentId === activeCommentId ? anchor : undefined} comment={reply} root={comment} />)}
          </View>}
          {replies.length > visibleCount && <Pressable accessibilityRole="button" style={({ pressed }) => [styles.expand, pressed && styles.fadePressed]}
            onPress={() => setShown((previous) => ({ ...previous, [parentKey]: visibleCount + 6 }))}>
            <View style={[styles.expandRule, { backgroundColor: p.dark ? '#ffffff1f' : '#0000001f' }]} />
            <Text style={{ color: p.dark ? p.secondary : '#4a4a4a', fontSize: 13, lineHeight: 20, fontWeight: '500' }}>
              {t(`展开 ${remainingReplies} 条回复`, `Show ${formatNumber(remainingReplies)} more ${remainingReplies === 1 ? 'reply' : 'replies'}`)}
            </Text>
          </Pressable>}
        </View>
      })}
      <Text style={[styles.end, { color: p.tertiary }]}>{t('- 到底了 -', 'End of comments')}</Text>
    </> : <View style={[styles.empty, !hasLabels && { marginTop: 24 }]}>
      <Text style={[styles.emptyText, { color: p.tertiary }]}>{t('暂无评论，', 'No comments yet. ')}<Text accessibilityRole="button" onPress={() => onReply()}
        style={{ color: p.link }}>{t('写评论', 'Write a comment')}</Text></Text>
    </View>}
  </View>
}

const styles = StyleSheet.create({
  divider: { height: StyleSheet.hairlineWidth, marginBottom: 20 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 8, paddingBottom: 16, paddingHorizontal: 16 },
  entryField: { minHeight: 34, flex: 1, borderRadius: 15, justifyContent: 'center', paddingHorizontal: 16 },
  empty: { alignItems: 'center', paddingTop: 24, paddingBottom: 120 },
  emptyText: { marginTop: 14, fontSize: 15, lineHeight: 20 },
  end: { textAlign: 'center', marginVertical: 60, fontSize: 12 },
  nextThread: { marginTop: 10 },
  comment: { flexDirection: 'row', paddingLeft: 16, paddingRight: 26, paddingVertical: 8, gap: 12 },
  avatar: { alignSelf: 'flex-start' },
  commentRight: { flex: 1, minWidth: 0 },
  commentHeader: { alignItems: 'center', flexDirection: 'row', height: 20 },
  authorTag: { marginLeft: 5, width: 30, height: 15, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  menuAnchor: { marginLeft: 'auto' },
  commentMore: { width: 24, height: 24, opacity: 0.6 },
  commentContent: { marginTop: 4 },
  content: { fontSize: 15, lineHeight: 24 },
  commentActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12, opacity: 0.9 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 16 },
  actionIcon: { width: 16, height: 16 },
  actionText: { minWidth: 12, fontSize: 12, fontWeight: '500' },
  replies: { marginLeft: 46 },
  expand: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 62 },
  expandRule: { width: 24, height: 1 },
  fadePressed: { opacity: 0.72 },
  scalePressed: { transform: [{ scale: 0.96 }] },
})
