import { applyArticleActions, queueArticleAction, useArticleActions } from '../learning/article-actions'
import { isOfflineReadingSupported } from '../learning/store'
import { useOfflineImage } from '../learning/offline-media'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Alert, Animated, Easing, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { api, assertSuccess, message, type Article, timeAgo, webUrl } from '../lib/api'
import { isArticleSocialSource } from '../lib/article-media'
import { rememberArticlePreview } from '../lib/article-preview'
import { nextArticleReaction, type ArticleReaction, type ArticleVote } from '../lib/articleReactions'
import { usePalette, useSession } from '../lib/state'
import { ArticleDetailLink } from './ArticleDetailLink'
import type { PostFeed } from '../learning/post-reading'
import { ArticleImageGrid } from './ArticleImageGrid'
import { Avatar, Text, openUrl } from './ui'
import { useI18n } from '../lib/i18n'

function plain(value?: string) {
  return value?.replace(/<\/?(?:p|h[1-6]|li|blockquote|pre|br|tr)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').trim()
}

function actionCount(count: number | undefined, label: string, locale: 'en' | 'zh-CN', formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string) {
  if (!count || count <= 0) return locale === 'en' ? undefined : label
  if (locale === 'en') return formatNumber(count, count > 9999 ? { notation: 'compact', maximumFractionDigits: 1 } : undefined)
  return count > 9999 ? (count / 10000).toFixed(1) + 'w' : String(count)
}

function followingTime(timestamp: number, locale: 'en' | 'zh-CN', formatDate: (value: number, options: Intl.DateTimeFormatOptions) => string) {
  const now = new Date()
  if (now.getTime() - timestamp < 7 * 86400000) {
    const relative = timeAgo(timestamp, locale)
    return locale === 'en' ? relative : relative.replace(/ /g, '')
  }
  const date = new Date(timestamp)
  if (locale === 'en') return formatDate(timestamp, { month: 'short', day: 'numeric', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return date.getFullYear() === now.getFullYear() ? month + '-' + day : date.getFullYear() + '-' + month + '-' + day
}

export function ArticleCard({
  article, feed, recommId, onComment, onVote, showUser = true, showLabel = true, profile = false, tintedProfile = false,
  transparentSurface = false, first = false, homeFeed, topic = false, following = false,
}: {
  article: Article
  feed?: PostFeed
  recommId?: string
  onComment?: () => void
  onVote?: (choice: ArticleVote) => void
  showUser?: boolean
  showLabel?: boolean
  profile?: boolean
  tintedProfile?: boolean
  transparentSurface?: boolean
  first?: boolean
  homeFeed?: 'today' | 'discover'
  topic?: boolean
  following?: boolean
}) {
  const { locale, t, formatDate, formatNumber } = useI18n()
  const p = usePalette()
  const cardBackground = transparentSurface ? undefined : p.background
  const stackedByline = profile || following
  const { fontSize, requireUser, user } = useSession()
  const { width } = useWindowDimensions()
  const scope = useMemo(() => ({ articleId: article.articleId, viewerId: user?.userId }), [article.articleId, user?.userId])
  const currentScope = useRef(scope)
  currentScope.current = scope
  const [selection, setSelection] = useState<{ scope: typeof scope; value: ArticleReaction; source: ArticleReaction; pending: boolean }>()
  const voting = useRef<AbortController | null>(null)
  const [coverDimensions, setCoverDimensions] = useState<{ url: string; aspectRatio: number }>()
  const likeProgress = useRef(new Animated.Value(1)).current
  const didTapLike = useRef(false)
  const localReaction = selection?.scope === scope
    && (selection.pending || (selection.source.liked === article.liked && selection.source.disliked === article.disliked
      && selection.source.likeCnt === article.likeCnt)) ? selection : undefined
  const actionState = useArticleActions(user?.userId)
  const actionArticle = applyArticleActions(article, actionState)
  const liked = localReaction?.value.liked ?? actionArticle.liked
  const disliked = localReaction?.value.disliked ?? actionArticle.disliked
  const likeCount = localReaction?.value.likeCnt ?? actionArticle.likeCnt
  useEffect(() => () => { voting.current?.abort(); voting.current = null }, [scope])
  useEffect(() => {
    if (!didTapLike.current) return
    didTapLike.current = false
    let active = true
    void AccessibilityInfo.isReduceMotionEnabled().then((reduceMotion) => {
      if (!active || reduceMotion) return
      likeProgress.setValue(0)
      Animated.timing(likeProgress, {
        toValue: 1, duration: 200, easing: Easing.out(Easing.ease), useNativeDriver: Platform.OS !== 'web',
      }).start()
    }).catch(() => {})
    return () => { active = false; likeProgress.stopAnimation(); likeProgress.setValue(1) }
  }, [likeProgress, liked])

  async function vote(choice: ArticleVote) {
    if (onVote) {
      if (choice === 'like' && user) didTapLike.current = true
      onVote(choice)
      return
    }
    if (voting.current || !requireUser()) return
    if (choice === 'like') didTapLike.current = true
    if (isOfflineReadingSupported && user) {
      const { value } = nextArticleReaction({ liked, disliked, likeCnt: likeCount }, choice)
      try { await queueArticleAction(user.userId, article, { kind: 'vote', value: value.liked ? 'like' : value.disliked ? 'dislike' : 'none' }, recommId) }
      catch (error) { if (currentScope.current === scope) Alert.alert(message(error, locale)) }
      return
    }
    const controller = new AbortController()
    voting.current = controller
    const { path, value } = nextArticleReaction({ liked, disliked, likeCnt: likeCount }, choice)
    const next = { scope, value, source: { liked: article.liked, disliked: article.disliked, likeCnt: article.likeCnt }, pending: true }
    setSelection(next)
    try {
      assertSuccess(await api(path, {
        method: 'POST', body: { articleId: article.articleId, recommId }, signal: controller.signal,
      }))
      if (!controller.signal.aborted && currentScope.current === scope) {
        setSelection((selection) => selection === next ? { ...next, pending: false } : selection)
      }
    } catch (error) {
      if (!controller.signal.aborted && currentScope.current === scope) {
        setSelection((selection) => selection === next ? localReaction : selection)
        Alert.alert(message(error, locale))
      }
    } finally {
      if (voting.current === controller) voting.current = null
    }
  }
  const titleSize = fontSize === 'small' ? 16 : 17
  const title = article.mod === 'rejected' ? t('内容未通过风控审核，暂时无法查看', 'This article is unavailable after moderation.')
    : plain(locale === 'en' ? article.title : article.title && (article.translatedTitleZh || article.title))
  const preview = article.mod === 'rejected' ? '' : plain(locale === 'en' ? article.content : (article.content && article.translatedContentZh)
    || (article.contentLang !== 'zh' && article.summaryZh) || article.content || article.summaryZh)
  const excerpt = article.nativeUserPost && !title ? preview : preview?.replace(/\s+/g, ' ')
  const excerptSize = width >= 720 ? (title ? 13 : 14)
    : title ? (fontSize === 'large' ? 16 : 15)
      : fontSize === 'large' ? 17 : fontSize === 'medium' ? 16 : 15
  const grid = article.nativeUserPost || article.userType === 'NORMAL' || isArticleSocialSource(article)
  const photos = grid && article.mod !== 'rejected'
    ? (Array.isArray(article.imageUrls) ? article.imageUrls.filter((url) => typeof url === 'string' && url.trim()) : [])
    : []
  if (grid && !photos.length && article.mainPicUrl && article.mod !== 'rejected') photos.push(article.mainPicUrl)
  const smallCover = homeFeed === 'today' || topic
  const cover = !grid && article.mod !== 'rejected' && (smallCover || article.picSize === 0 || article.picSize === 1)
    ? webUrl(article.mainPicUrl) : null
  const coverSource = useOfflineImage(cover)
  const large = !!cover && article.picSize === 1 && !smallCover
  const coverAspectRatio = cover && coverDimensions?.url === cover ? coverDimensions.aspectRatio : 1.8
  const username = article.username || article.userName
  const numericTime = Number(article.gmtCreate)
  const createdAt = Number.isFinite(numericTime) && numericTime > 0
    ? (numericTime < 1e12 ? numericTime * 1000 : numericTime)
    : new Date(article.gmtCreate ?? 0).getTime()
  const showTime = Number.isFinite(createdAt) && (!homeFeed || Date.now() - createdAt <= 3 * 86400000)
  const relativeTime = article.gmtCreate && showTime && !following ? timeAgo(createdAt, locale) : ''
  const userTime = article.gmtCreate && showTime && following ? followingTime(createdAt, locale, formatDate)
    : locale === 'en' ? relativeTime : relativeTime.replace(/ /g, '')
  const commentsCount = article.commentsCnt ?? 0
  const commentsLabel = commentsCount ? (locale === 'en' ? `${formatNumber(commentsCount)} ${commentsCount === 1 ? 'comment' : 'comments'}` : `评论 ${commentsCount}`)
    : t('评论', 'Comment')
  const likeLabel = likeCount ? (locale === 'en' ? `${formatNumber(likeCount)} ${likeCount === 1 ? 'like' : 'likes'}` : `赞 ${likeCount}`)
    : t('赞', 'Like')
  const commentCountText = actionCount(commentsCount, '评论', locale, formatNumber)
  const likeCountText = actionCount(likeCount, '赞', locale, formatNumber)
  const actionColor = p.dark ? p.secondary : '#333c'
  const actionTint = p.dark ? p.secondary : undefined
  const metadataColor = p.dark || tintedProfile ? p.tertiary : '#999'
  const metadataStyle = [styles.metadata, { color: metadataColor }, p.dark && styles.darkMetadata]
  const actionStyle = [styles.action, following && styles.followAction]
  const followBylineID = following ? 'follow-card-' + article.articleId : undefined
  const prepareArticle = () => rememberArticlePreview(article, user?.userId, { title, excerpt })
  const comments = () => {
    prepareArticle()
    onComment?.()
  }
  const openSource = () => {
    if (article.url) {
      void api(`/article/${article.articleId}/link-click`, { method: 'POST', body: recommId ? { recommId } : {} }).catch(() => {})
      openUrl(article.url, locale)
    }
  }
  const openLabel = () => router.push({ pathname: '/label', params: {
    name: article.label, userId: !following && article.userId ? String(article.userId) : undefined,
  } })
  const label = showLabel && !!article.label && (following
    ? <FollowingLabel name={article.label} icon={article.labelEmoji} onPress={openLabel} />
    : <Text accessibilityRole="link" onPress={(event) => {
    event.stopPropagation()
    openLabel()
  }} dynamicTypeRamp="caption1" numberOfLines={1} style={[styles.tag, { color: actionColor, backgroundColor: p.raised }]}>
    {[article.labelEmoji || '🏷️', article.label].join(' ')}
  </Text>)
  const commentButton = <Pressable accessibilityRole="button" accessibilityLabel={commentsLabel}
    onPress={onComment ? comments : undefined} hitSlop={8} style={({ pressed }) => [actionStyle, pressed && styles.pressed]}>
    <View collapsable={false} style={styles.actionBody}>
      <Image accessible={false} source={require('../../assets/reed/icons/list-comment.png')} style={styles.actionIcon}
        contentFit="contain" tintColor={actionTint} />
      {commentCountText && <Text dynamicTypeRamp="caption1" style={[styles.count, { color: actionColor }]}>{commentCountText}</Text>}
    </View>
  </Pressable>
  const sourceButton = <Pressable accessibilityRole="button" accessibilityLabel={article.url ? t('打开原文', 'Open original') : t('查看文章', 'View article')}
    onPress={article.url ? openSource : undefined} hitSlop={8} style={({ pressed }) => [styles.sourceAction, following && styles.followSourceAction, pressed && styles.pressed]}>
    <View collapsable={false}>
      <Image accessible={false} source={require('../../assets/reed/icons/list-link.png')} style={styles.actionIcon}
        contentFit="contain" tintColor={actionTint} />
    </View>
  </Pressable>
  const card = (trigger: ReactNode) => <View collapsable={false} testID={`article-card-${article.articleId}`}
    style={[styles.card, first && styles.firstCard, first && homeFeed && styles.firstHomeCard, topic && styles.topicCard, {
      backgroundColor: cardBackground,
    }]}>
    {showUser && (following || !!username) && <Pressable accessibilityRole="button"
      onPress={() => article.userId && router.push({ pathname: '/user/[id]', params: { id: String(article.userId) } })}
      style={({ pressed }) => [styles.user, stackedByline && styles.profileUser,
        following && !!label && styles.followUserWithLabel, pressed && styles.pressed]}>
      <Avatar uri={article.userAvatar || article.avatar} name={username} size={stackedByline ? 32 : 22} userId={article.userId}
        testID={followBylineID && followBylineID + '-avatar'}
        fallbackFontSize={following ? 16 : undefined} fallbackFontWeight={following ? '700' : undefined} />
      <View style={[styles.userText, stackedByline && styles.profileUserText]}>
        <View style={stackedByline ? undefined : styles.byline}>
          {!!username && <Text testID={followBylineID && followBylineID + '-author'} dynamicTypeRamp="footnote" numberOfLines={1}
            style={stackedByline ? [styles.profileName, p.dark && styles.darkProfileName]
              : [styles.name, { color: p.secondary }, p.dark ? styles.darkByline : !tintedProfile && styles.lightName]}>
            {username}
          </Text>}
          {!stackedByline && label}
          {!stackedByline && !!userTime && <Text dynamicTypeRamp="caption1" numberOfLines={1}
            style={[styles.time, { color: p.dark || tintedProfile ? p.tertiary : p.secondary },
              p.dark ? styles.darkByline : !tintedProfile && styles.lightTime]}>
            {userTime.replace(/^(\d+)(?=\D)/, '$1 ')}
          </Text>}
        </View>
        {stackedByline && !!(userTime || label || article.actionName) && <View style={[styles.byline, following && styles.followByline]}>
          {!!userTime && <Text testID={followBylineID && followBylineID + '-time'} dynamicTypeRamp="caption1" numberOfLines={1}
            style={metadataStyle}>{userTime}</Text>}
          {following && !!userTime && !!label && <View style={styles.followLabelGap} />}
          {label}
          {following && !!article.actionName && !!(userTime || label) &&
            <Text dynamicTypeRamp="caption1" style={[metadataStyle, styles.followMetadataDot]}>·</Text>}
          {!!article.actionName && <Text numberOfLines={1} style={metadataStyle}>{article.actionName}</Text>}
        </View>}
        {!stackedByline && !!article.actionName && <Text numberOfLines={1} style={metadataStyle}>{article.actionName}</Text>}
      </View>
    </Pressable>}
    {trigger}
    <View style={[styles.actions, !title && styles.untitledActions]}>
      {onComment ? commentButton : <ArticleDetailLink articleId={article.articleId} feed={feed} recommId={recommId}
        showComments onOpen={prepareArticle}>{commentButton}</ArticleDetailLink>}
      <Pressable accessibilityRole="button" accessibilityLabel={likeLabel} accessibilityState={{ selected: !!liked }}
        onPress={() => void vote('like')} hitSlop={8} style={actionStyle}>
        <Animated.View style={{
          opacity: likeProgress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0.8, 1] }),
          transform: [{ scale: likeProgress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.3, 1.2, 1] }) }],
        }}>
          <Image accessible={false} source={liked ? require('../../assets/reed/icons/list-liked.png') : require('../../assets/reed/icons/list-like.png')}
            style={styles.actionIcon} contentFit="contain" tintColor={liked ? undefined : actionTint} />
        </Animated.View>
        {likeCountText && <Text dynamicTypeRamp="caption1" style={[styles.count, { color: actionColor }]}>{likeCountText}</Text>}
      </Pressable>
      {article.url ? sourceButton : <ArticleDetailLink articleId={article.articleId} feed={feed} recommId={recommId}
        onOpen={prepareArticle}>{sourceButton}</ArticleDetailLink>}
      <Pressable accessibilityRole="button" accessibilityLabel={t('不喜欢', 'Dislike')} accessibilityState={{ selected: !!disliked }}
        hitSlop={8} onPress={() => void vote('dislike')}
        style={({ pressed }) => [following && styles.followLastAction, pressed && styles.pressed]}>
        <Image accessible={false} source={disliked ? require('../../assets/reed/icons/list-disliked.png') : require('../../assets/reed/icons/list-dislike.png')}
          style={styles.actionIcon} contentFit="contain" tintColor={disliked ? undefined : actionTint} />
      </Pressable>
    </View>
  </View>
  const link = <ArticleDetailLink articleId={article.articleId} feed={feed} recommId={recommId} onOpen={prepareArticle} renderCard={card}>
    <Pressable testID={`article-open-${article.articleId}`}
      accessibilityRole="button" accessibilityLabel={title || excerpt?.slice(0, 80) || t('查看文章', 'View article')}>
      <View pointerEvents="none" style={!large && styles.row}>
        <View style={styles.preview}>
          {!!title && <View collapsable={false} testID="article-zoom-card-title">
            <Text dynamicTypeRamp="headline" lineBreakStrategyIOS="standard" numberOfLines={2}
              style={{ fontSize: titleSize, lineHeight: titleSize * 1.5, letterSpacing: titleSize * 0.01,
                fontWeight: p.dark ? '600' : '500' }}>{title}</Text>
          </View>}
          {large && <Image source={coverSource} contentFit="cover" recyclingKey={cover} cachePolicy="memory-disk" transition={300}
            onLoad={({ source }) => {
              if (source.width > 0 && source.height > 0) setCoverDimensions({ url: cover, aspectRatio: source.width / source.height })
            }} style={[styles.large, { aspectRatio: coverAspectRatio, backgroundColor: p.dark ? p.raised : '#fafafa' }]} />}
          {!!excerpt && <Text dynamicTypeRamp="body" lineBreakStrategyIOS="standard" numberOfLines={title ? (width >= 720 ? 3 : 2) : 4}
            style={{ fontSize: excerptSize, lineHeight: excerptSize * ((title ? 1.5 : 1.55) + (p.dark ? 0.06 : 0)),
              marginTop: title && !large ? 6 : 0,
              letterSpacing: excerptSize * 0.001, color: title ? (p.dark || tintedProfile ? p.secondary : '#5c6062') : p.foreground }}>{excerpt}</Text>}
          {photos.length > 0 && <ArticleImageGrid images={photos} firstImage={article.firstContentImage} variant="feed" />}
        </View>
        {!!cover && !large && <Image source={coverSource} contentFit="cover" recyclingKey={cover} cachePolicy="memory-disk" transition={300}
          style={[styles.cover, { backgroundColor: p.dark ? p.raised : '#fafafa' }]} />}
      </View>
    </Pressable>
  </ArticleDetailLink>
  // Keep the separator attached to the list while UIKit animates the card.
  return <View pointerEvents="box-none" style={[styles.listRow, topic && styles.topicListRow, {
    borderBottomColor: p.dark ? (topic ? '#ffffff0a' : '#ffffff1a') : (topic ? '#0000000a' : '#00000014'),
    backgroundColor: cardBackground,
  }]}>{link}</View>
}

function FollowingLabel({ name, icon, onPress }: { name: string; icon?: string; onPress: () => void }) {
  const p = usePalette()
  const [failedIcon, setFailedIcon] = useState<string>()
  const uri = icon && /^https?:\/\//i.test(icon) ? webUrl(icon) : null
  const text = uri ? '🏷️' : icon || '🏷️'
  return <Pressable accessibilityRole="link" accessibilityLabel={name} onPress={(event) => {
    event.stopPropagation()
    onPress()
  }} style={({ pressed }) => [styles.followLabel, { backgroundColor: p.raised }, pressed && styles.pressed]}>
    {uri && uri !== failedIcon
      ? <Image accessible={false} source={uri} recyclingKey={uri} style={styles.followLabelIcon} onError={() => setFailedIcon(uri)} />
      : <Text style={styles.followLabelEmoji}>{text}</Text>}
    <Text dynamicTypeRamp="caption1" numberOfLines={1} style={[styles.followLabelName, { color: p.dark ? p.secondary : '#333' }]}>
      {name}
    </Text>
  </Pressable>
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: 16, paddingVertical: 16 },
  firstCard: { paddingTop: 8 },
  firstHomeCard: { paddingTop: 9 },
  topicCard: { paddingVertical: 15 },
  listRow: { borderBottomWidth: StyleSheet.hairlineWidth },
  topicListRow: { borderBottomWidth: 1 },
  user: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 22, marginBottom: 6 },
  userText: { flex: 1, minWidth: 0, gap: 2 },
  profileUser: { gap: 10, minHeight: 32, marginBottom: 10 },
  followUserWithLabel: { alignItems: 'flex-start' },
  profileUserText: { alignItems: 'flex-start', gap: 3 },
  byline: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  followByline: { gap: 0 },
  followLabelGap: { width: 6 },
  followMetadataDot: { marginHorizontal: 5, flexShrink: 0, fontWeight: '700' },
  followLabel: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: 150, flexShrink: 1, minWidth: 0,
    minHeight: 21, borderRadius: 11, paddingLeft: 5, paddingRight: 7, overflow: 'hidden' },
  followLabelIcon: { width: 12, height: 12, borderRadius: 3 },
  followLabelEmoji: { fontSize: 12, lineHeight: 14, flexShrink: 0 },
  followLabelName: { fontSize: 12, lineHeight: 21, fontWeight: '500', flexShrink: 1 },
  name: { flexShrink: 1, fontSize: 14, lineHeight: 17.5 },
  lightName: { opacity: 0.82 },
  profileName: { fontSize: 13, lineHeight: 15, fontWeight: '500' },
  darkProfileName: { lineHeight: 17, fontWeight: '600' },
  time: { fontSize: 13, lineHeight: 16.25 },
  lightTime: { opacity: 0.7 },
  metadata: { fontSize: 12, lineHeight: 12, flexShrink: 1 },
  darkMetadata: { fontSize: 13, lineHeight: 17, fontWeight: '500' },
  darkByline: { lineHeight: 18, fontWeight: '500' },
  tag: { flexShrink: 1, maxWidth: 150, borderRadius: 11, overflow: 'hidden', fontSize: 12, lineHeight: 21, fontWeight: '500', paddingLeft: 5, paddingRight: 7 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  preview: { flex: 1, minWidth: 0 },
  cover: { width: 88, height: 88, borderRadius: 4 },
  large: { width: '100%', maxHeight: 500, borderRadius: 4, marginVertical: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  untitledActions: { marginTop: 8 },
  actionIcon: { width: 16, height: 16 },
  action: { flex: 1, minHeight: 16, flexDirection: 'row', alignItems: 'center', gap: 4 },
  actionBody: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  sourceAction: { flex: 0.8 },
  followAction: { flex: 0, flexGrow: 1, flexShrink: 1 },
  followSourceAction: { flex: 0, flexGrow: 0.8, flexShrink: 1, minWidth: 16 },
  followLastAction: { width: 16 },
  count: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  pressed: { opacity: 0.72 },
})
