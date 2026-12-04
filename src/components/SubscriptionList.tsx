import { router } from 'expo-router'
import { useRef, useState } from 'react'
import { Alert, Pressable, StyleSheet, View } from 'react-native'
import { api, assertSuccess, message, type User } from '../lib/api'
import { usePalette, useSession } from '../lib/state'
import { Avatar, Button, Icon, Text } from './ui'
import { useI18n } from '../lib/i18n'

export type SourceUser = User & { descriptionZh?: string; recommendation?: string }
type SourceResponse = Partial<SourceUser> & {
  id?: number; nickname?: string; hasFollowed?: boolean; followed?: boolean; alreadyFollowed?: boolean; isFollowing?: boolean
}
type SourceSearch = {
  items?: SourceResponse[]; users?: SourceResponse[]; siteUsers?: SourceResponse[]; siteUser?: SourceResponse
  followedUsers?: SourceResponse[]; unfollowedUsers?: SourceResponse[]
  hasMore?: boolean
}
export type SourceListResponse = SourceResponse[] | SourceSearch
export function normalizeSources(response?: SourceListResponse, followed = false): SourceUser[] {
  function normalize(rows?: SourceResponse[], defaultFollowed = followed) {
    return (rows || []).flatMap((item): SourceUser[] => {
      const id = Number(item.userId ?? item.id)
      if (!(id > 0)) return []
      return [{
        ...item, userId: id, username: item.nickname || item.username || '',
        hasFollow: item.hasFollow ?? item.isFollowing ?? item.hasFollowed ?? item.followed ?? item.alreadyFollowed ?? defaultFollowed,
      }]
    })
  }
  if (Array.isArray(response)) return normalize(response)
  if (response?.followedUsers || response?.unfollowedUsers) {
    return [...normalize(response.followedUsers, true), ...normalize(response.unfollowedUsers, false)]
  }
  return normalize(response?.items || response?.users || response?.siteUsers || (response?.siteUser ? [response.siteUser] : []))
}

export function SubscriptionRow({ item, followed = false, onFollowChange, hideFollowAction, disabled, account = false, management = false, recommended = false, discovery }: {
  item: SourceUser
  followed?: boolean
  onFollowChange?: (userId: number, followed: boolean) => void
  hideFollowAction?: boolean
  disabled?: boolean
  account?: boolean
  management?: boolean
  recommended?: boolean
  discovery?: 'list' | 'curated'
}) {
  const { locale, t } = useI18n()
  const p = usePalette()
  const { requireUser, user } = useSession()
  const [localSelected, setLocalSelected] = useState<boolean>()
  const [loading, setLoading] = useState(false)
  const pending = useRef(false)
  const selected = (onFollowChange ? undefined : localSelected) ?? item.hasFollow ?? followed
  const subscribing = (recommended || discovery) && (item.userType === 'SITE' || item.userType === 'COLLECTION')
  const actionLabel = subscribing ? selected ? t('已订阅', 'Subscribed') : t('订阅', 'Subscribe') : selected ? t('已关注', 'Following') : t('关注', 'Follow')
  const name = item.username || t('未命名', 'Unnamed')
  const description = (locale === 'zh-CN' && item.descriptionZh?.trim()) || item.description?.trim()
  const secondary = description || (recommended || discovery ? item.recommendation : undefined)

  async function toggle() {
    if (disabled || pending.current || !requireUser()) return
    pending.current = true
    setLoading(true)
    try {
      assertSuccess(await api(selected ? '/cancelFollow' : '/follow', { method: 'POST', body: { followUserId: item.userId } }))
      if (onFollowChange) onFollowChange(item.userId, !selected)
      else setLocalSelected(!selected)
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { pending.current = false; setLoading(false) }
  }
  function pressFollow() {
    if (selected && !recommended) {
      Alert.alert(t('取消关注', 'Unfollow'), name, [
        { text: t('取消', 'Cancel'), style: 'cancel' },
        { text: t('取消关注', 'Unfollow'), style: 'destructive', onPress: () => void toggle() },
      ])
    } else void toggle()
  }

  const hasAction = !hideFollowAction && item.userId !== user?.userId
  const avatar = <Avatar uri={typeof item.avatar === 'string' ? item.avatar.trim() : undefined}
    name={name} size={recommended ? 36 : discovery === 'list' ? 45 : account || discovery ? 40 : 32} userId={item.userId}
    fallbackFontSize={recommended ? 16 : undefined} fallbackFontWeight={recommended ? '700' : undefined} />

  return <View style={[styles.row, account && styles.accountRow, management && styles.managementRow, { borderColor: p.border },
    recommended && styles.recommendedRow, recommended && !!secondary && styles.alignTop,
    discovery && styles.discoveryRow, discovery === 'curated' && styles.curatedRow]}>
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/user/[id]', params: { id: String(item.userId) } })}
      style={[styles.profile, account && styles.accountProfile, recommended && !!secondary && styles.alignTop]}>
      {recommended ? <View testID={`recommendation-avatar-${item.userId}`}
        style={[styles.recommendedAvatar, { borderColor: p.background }]}>{avatar}</View> : avatar}
      <View style={recommended ? styles.recommendedCopy : styles.copy}>
        <Text numberOfLines={1} dynamicTypeRamp={recommended || management ? 'body' : 'headline'}
          style={recommended || management ? styles.recommendedName : discovery ? styles.discoveryName : account ? styles.accountName : styles.name}>{name}</Text>
        {!!secondary && <Text numberOfLines={management || discovery === 'curated' || (recommended && !description) ? 1 : 2}
          style={[recommended || management ? styles.recommendedDescription : discovery === 'list' ? styles.discoveryDescription : styles.description,
            { color: discovery === 'curated' ? p.tertiary : p.secondary }]}>{secondary}</Text>}
      </View>
    </Pressable>
    {hasAction && (recommended || management
      ? <Pressable testID={recommended ? `recommendation-follow-${item.userId}` : undefined} accessibilityRole="button"
        accessibilityState={{ selected, busy: loading, disabled: !!disabled || loading }}
        disabled={disabled || loading} hitSlop={{ top: 9, bottom: 9, left: 4, right: 4 }} onPress={pressFollow}
        style={({ pressed }) => [styles.compactAction, locale === 'en' && styles.englishAction, recommended && styles.recommendedActionOffset, {
          backgroundColor: selected ? 'transparent' : p.foreground,
          borderColor: selected ? p.dark ? p.tertiary : '#c0c0c0' : p.foreground,
        }, pressed && styles.actionPressed, (disabled || loading) && styles.actionDisabled]}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.35} style={[styles.recommendedActionText, {
          color: selected ? p.dark ? p.foreground : '#444444' : p.background,
        }]}>{actionLabel}</Text>
      </Pressable>
      : discovery ? <Pressable accessibilityRole="button" accessibilityLabel={actionLabel}
        accessibilityState={{ selected, busy: loading, disabled: !!disabled || loading }}
        disabled={disabled || loading} hitSlop={{ top: 9, bottom: 9, left: 4, right: 4 }} onPress={pressFollow}
        style={({ pressed }) => [discovery === 'curated' ? styles.curatedAction
          : [styles.compactAction, locale === 'en' && styles.englishAction, styles.recommendedActionOffset, { borderColor: selected ? p.tertiary : p.green }], pressed && styles.actionPressed,
          (disabled || loading) && styles.actionDisabled]}>
        {discovery === 'curated'
          ? <Icon name={selected ? 'checkmark' : 'add-circle-outline'} color={selected ? p.tertiary : p.green} size={selected ? 18 : 27} />
          : <Text numberOfLines={1} maxFontSizeMultiplier={1.35} style={[styles.recommendedActionText,
            { color: selected ? p.foreground : p.green }]}>{actionLabel}</Text>}
      </Pressable> : <Button label={actionLabel} secondary={selected} disabled={disabled || loading} onPress={pressFollow} />)}
  </View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 62, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  profile: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  accountProfile: { gap: 11 },
  accountRow: { minHeight: 64, paddingHorizontal: 16, paddingVertical: 10 },
  managementRow: { minHeight: 0, paddingVertical: 14, borderBottomWidth: 0 },
  copy: { flexShrink: 1, gap: 3 },
  name: { fontSize: 15, fontWeight: '600' },
  accountName: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  description: { fontSize: 13, lineHeight: 18 },
  discoveryRow: { gap: 12, paddingVertical: 14, borderBottomWidth: 0, minHeight: 0 },
  curatedRow: { paddingVertical: 12, paddingHorizontal: 0 },
  discoveryName: { fontSize: 15, lineHeight: 20, fontWeight: '400' },
  discoveryDescription: { fontSize: 14, lineHeight: 20 },
  curatedAction: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  recommendedRow: { paddingVertical: 14, minHeight: 0, borderBottomWidth: 0 },
  alignTop: { alignItems: 'flex-start' },
  recommendedAvatar: { width: 38, height: 38, borderWidth: 1, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  recommendedCopy: { flex: 1, minWidth: 0 },
  recommendedName: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  recommendedDescription: { fontSize: 14, lineHeight: 20 },
  compactAction: { width: 60, minHeight: 26, borderWidth: 1, borderRadius: 13, flexShrink: 0,
    alignItems: 'center', justifyContent: 'center' },
  englishAction: { width: 'auto', minWidth: 60, paddingHorizontal: 8 },
  recommendedActionOffset: { marginTop: 2, marginRight: -2 },
  recommendedActionText: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  actionPressed: { opacity: 0.8, transform: [{ scale: 0.96 }] },
  actionDisabled: { opacity: 0.5 },
})
