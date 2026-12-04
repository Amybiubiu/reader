import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native'
import { normalizeSources, SubscriptionRow, type SourceListResponse, type SourceUser } from '../components/SubscriptionList'
import { Icon, IconButton, Page } from '../components/ui'
import { api, assertSuccess, message } from '../lib/api'
import { useResource } from '../lib/resource'
import { useAllowTextScaling, usePalette, useSession } from '../lib/state'
import { AccountEmpty, AccountListFooter, AccountLoading, AccountRetry } from '../screens/AccountListStates'
import { useI18n } from '../lib/i18n'

export default function MyFollowing() {
  const { locale, t } = useI18n()
  const { userId, direction } = useLocalSearchParams<{ userId?: string; direction?: 'followers' | 'followings' }>()
  const p = usePalette()
  const allowFontScaling = useAllowTextScaling()
  const { user, requireUser } = useSession()
  const own = (!userId || Number(userId) === user?.userId) && direction !== 'followers'
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [limit, setLimit] = useState(30)
  const [previousPage, setPreviousPage] = useState<{ scope: string; items: SourceUser[] }>()
  const [sharing, setSharing] = useState(false)
  const generating = useRef(false)
  const focused = useRef(false)
  const path = submitted && own ? '/followings/search?keyword=' + encodeURIComponent(submitted) + '&limit=' + limit
    : (!own && userId ? '/profile/relations?' : '/followings?') + new URLSearchParams({ pageNo: '1', pageSize: String(limit), ...(!own && userId ? { userId, direction: direction || 'followings' } : {}) }).toString()
  const rows = useResource<SourceListResponse>(path)
  const followingByDefault = !submitted && own
  const scope = [user?.userId, userId, direction, submitted].join(':')
  const cached = previousPage?.scope === scope ? previousPage.items : undefined
  const value = rows.value == null ? cached ?? [] : normalizeSources(rows.value, followingByDefault)
  const paginating = !!cached && rows.value == null
  const backendHasMore = Array.isArray(rows.value) ? undefined : rows.value?.hasMore
  const hasMore = !submitted && (backendHasMore ?? value.length >= limit)
  const lastPath = useRef<string | undefined>(undefined)
  const reload = rows.reload

  useFocusEffect(useCallback(() => {
    focused.current = true
    if (lastPath.current === path) void reload()
    lastPath.current = path
    return () => { focused.current = false }
  }, [path, reload]))

  function updateFollow(target: number, hasFollow: boolean) {
    rows.setValue((previous) => {
      if (!previous) return previous
      const items = normalizeSources(previous, followingByDefault).map((item) => item.userId === target ? { ...item, hasFollow } : item)
      return Array.isArray(previous) ? items : { ...previous, items, followedUsers: undefined, unfollowedUsers: undefined }
    })
  }

  async function share() {
    if (generating.current || !requireUser()) return
    generating.current = true
    setSharing(true)
    try {
      const response = await api<{ shareId?: string }>('/follow/opml/share', { method: 'POST' })
      assertSuccess(response)
      const shareId = response?.shareId?.trim()
      if (!shareId) throw new Error(t('生成订阅合集失败', 'Couldn’t create the subscription collection'))
      if (focused.current) router.push({ pathname: '/subscription/[id]', params: { id: shareId } })
    } catch (error) { if (focused.current) Alert.alert(message(error, locale)) }
    finally { generating.current = false; setSharing(false) }
  }

  return <Page footer>
    <Stack.Screen options={{ title: own ? t('我的关注', 'Following') : direction === 'followers' ? t('关注者', 'Followers') : t('关注列表', 'Following'), headerRight: own ? () => <View style={{ flexDirection: 'row' }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('分享订阅', 'Share subscriptions')} accessibilityState={{ busy: sharing, disabled: sharing }}
        disabled={sharing} onPress={() => void share()} style={({ pressed }) => ({ minWidth: 44, minHeight: 44,
          justifyContent: 'center', alignItems: 'center', opacity: pressed ? 0.55 : 1 })}>
        {sharing ? <ActivityIndicator size="small" color={p.green} /> : <Icon name="share-outline" />}
      </Pressable>
      <IconButton name="add" label={t('添加订阅', 'Add subscriptions')} onPress={() => router.push('/add-subscription')} />
    </View> : undefined }} />
    {own && <View style={[styles.search, { backgroundColor: p.raised }]}>
      <Icon name="search-outline" size={18} color={p.secondary} />
      <TextInput value={query} onChangeText={(text) => {
        setQuery(text)
        if (!text.trim() && submitted) { setPreviousPage(undefined); setLimit(30); setSubmitted('') }
      }} placeholder={t('搜索用户，发现更多值得关注的人', 'Search to discover more people to follow')} placeholderTextColor={p.tertiary} accessibilityLabel={t('搜索我的关注', 'Search following')} returnKeyType="search"
        allowFontScaling={allowFontScaling}
        onSubmitEditing={() => {
          if (query.trim() === submitted) { void reload(); return }
          setPreviousPage(undefined)
          setLimit(30)
          setSubmitted(query.trim())
        }} style={[styles.input, { color: p.foreground }]} />
    </View>}
    <FlatList data={value} keyExtractor={(item) => String(item.userId)}
      renderItem={({ item }) => <SubscriptionRow item={item} onFollowChange={updateFollow} disabled={rows.loading || paginating}
        account management={own} />}
      keyboardShouldPersistTaps="handled" refreshing={rows.loading && value.length > 0 && !paginating} onRefresh={rows.reload}
      onEndReachedThreshold={0.25} onEndReached={() => {
        if (hasMore && !rows.loading && !rows.error && !!rows.value) { setPreviousPage({ scope, items: value }); setLimit(limit + 30) }
      }}
      ListEmptyComponent={rows.loading ? <AccountLoading /> : rows.error ? <AccountRetry compact title={t('加载失败', 'Couldn’t load content')} retry={reload} />
        : <AccountEmpty variant="people">{submitted ? t('没有找到匹配用户', 'No matching users found') : own ? t('这里空空如也，\n去关注一些有趣的人吧~', 'You’re not following anyone yet.\nFind some people to follow.')
          : direction === 'followers' ? t('还没有人关注这个站点', 'No one follows this source yet.') : t('还没有关注用户', 'No following yet')}</AccountEmpty>}
      ListFooterComponent={!submitted && value.length > 0 ? <AccountListFooter bottom={40} hasMore={hasMore}
        loading={paginating && rows.loading} onRetry={rows.error ? reload : undefined} /> : undefined} />
  </Page>
}

const styles = StyleSheet.create({
  search: { minHeight: 40, marginHorizontal: 16, marginTop: 8, marginBottom: 12, borderRadius: 8,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 40, fontSize: 15, paddingVertical: 6 },
})
