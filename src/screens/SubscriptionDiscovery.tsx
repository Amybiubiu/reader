import { router } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { FlatList, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import { normalizeSources, SubscriptionRow, type SourceListResponse, type SourceUser } from '../components/SubscriptionList'
import { Icon, Text } from '../components/ui'
import { useResource } from '../lib/resource'
import { usePalette } from '../lib/state'
import { AccountLoading, AccountRetry } from './AccountListStates'
import { useI18n } from '../lib/i18n'
import { interestName } from './interestNames'

const categoryColors = {
  blue: ['#e7f4ff', '#213344'], purple: ['#eeefff', '#2e3042'],
  yellow: ['#fff4e6', '#423522'], green: ['#edf8ed', '#263b30'],
} as const
export type SubscriptionTopic = { name: string; emoji: string; color: keyof typeof categoryColors }
export type CuratedSubscription = { shareId: string; username?: string; users?: Extract<SourceListResponse, unknown[]> }
export type SubscriptionSelections = { changed: Record<number, boolean>; onChange: (id: number, isFollowing: boolean) => void }
const topics: readonly SubscriptionTopic[] = [
  { name: 'AI', emoji: '🤖', color: 'green' },
  { name: '科技', emoji: '💡', color: 'blue' },
  { name: '开发', emoji: '💻', color: 'blue' },
  { name: '产品', emoji: '🧭', color: 'yellow' },
  { name: '工具', emoji: '🛠️', color: 'blue' },
  { name: '文学', emoji: '✒️', color: 'purple' },
  { name: '创业', emoji: '🚀', color: 'yellow' },
  { name: '投资', emoji: '💰', color: 'yellow' },
  { name: '商业', emoji: '📊', color: 'green' },
  { name: '科学', emoji: '🔬', color: 'green' },
  { name: '设计', emoji: '🎨', color: 'purple' },
  { name: '人文', emoji: '📚', color: 'purple' },
]
const groupKey = (group: CuratedSubscription) => group.shareId
const userKey = (user: SourceUser) => String(user.userId)
const brand = '#38a667'

export function SubscriptionDiscovery({ groups, loading, error, retry, status, scrollOffset, saveOffset, openTopic, openRss, selections }: {
  groups: CuratedSubscription[]
  loading: boolean
  error: unknown
  retry: () => void
  status: string
  scrollOffset: number
  saveOffset: (offset: number) => void
  openTopic: (topic: SubscriptionTopic) => void
  openRss: () => void
  selections: SubscriptionSelections
}) {
  const { locale, t } = useI18n()
  const p = usePalette()
  const initialOffset = useRef({ x: 0, y: scrollOffset }).current
  const header = <View>
    {!!status && <Pressable accessibilityRole="button" onPress={openRss}
      style={[styles.progress, { backgroundColor: p.dark ? '#3c2b20' : '#fbf3ed' }]}>
      <Text style={[styles.progressText, { color: p.dark ? '#e7ab79' : '#9a5b24' }]}>{status}</Text>
    </Pressable>}
    <Text accessibilityRole="header" style={styles.sectionTitle}>{t('分类找信息源', 'Browse by category')}</Text>
    <View style={styles.grid}>
      {Array.from({ length: 4 }, (_, row) => <View style={styles.gridRow} key={row}>
        {topics.slice(row * 3, row * 3 + 3).map((topic) => <Pressable key={topic.name}
          accessibilityRole="button" accessibilityLabel={interestName(topic.name, locale)} onPress={() => openTopic(topic)}
          style={({ pressed }) => [styles.category, { backgroundColor: categoryColors[topic.color][p.dark ? 1 : 0] }, pressed && styles.pressed]}>
          <Text style={styles.emoji}>{topic.emoji}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.categoryName}>{interestName(topic.name, locale)}</Text>
        </Pressable>)}
      </View>)}
    </View>
    <Pressable accessibilityRole="button" onPress={openRss}
      style={({ pressed }) => [styles.rssEntry, { backgroundColor: p.raised }, pressed && styles.pressed]}>
      <Text style={styles.rssText}>{t('添加信息源、RSS或导入OPML', 'Add a source or RSS feed, or import OPML')}</Text>
    </Pressable>
  </View>
  return <FlatList data={groups} keyExtractor={groupKey}
    renderItem={({ item }) => <CuratedGroup group={item} selections={selections} />}
    ListHeaderComponent={header}
    ListEmptyComponent={loading ? <AccountLoading style={styles.curatedLoading} label={t('正在加载精选订阅', 'Loading curated subscriptions')} />
      : error ? <AccountRetry compact title={t('精选订阅加载失败', 'Couldn’t load curated subscriptions')} retry={retry} style={styles.curatedLoading} /> : undefined}
    onScroll={({ nativeEvent }) => saveOffset(nativeEvent.contentOffset.y)} scrollEventThrottle={128} contentOffset={initialOffset}
    keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never"
    contentContainerStyle={styles.discovery} />
}

function CuratedGroup({ group, selections }: { group: CuratedSubscription; selections: SubscriptionSelections }) {
  const { t } = useI18n()
  const { width } = useWindowDimensions()
  const p = usePalette()
  const cardWidth = Math.max(140, width - 96)
  const cards = useMemo(() => {
    const users = normalizeSources(group.users)
    const result: SourceUser[][] = []
    for (let index = 0; index < users.length; index += 3) result.push(users.slice(index, index + 3))
    return result
  }, [group.users])
  return <View style={styles.curatedGroup}>
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/subscription/[id]', params: { id: group.shareId } })}
      style={({ pressed }) => [styles.curatedTitle, pressed && styles.pressed]}>
      <Text style={styles.curatedHeading}>{group.username || t('精选订阅', 'Curated subscriptions')}</Text>
      <Icon name="chevron-forward" size={17} color={p.foreground} />
    </Pressable>
    <FlatList horizontal data={cards} keyExtractor={(card) => userKey(card[0])}
      renderItem={({ item }) => <View style={{ width: cardWidth }}>
        {item.map((source) => <DiscoverySource key={source.userId} source={source} selections={selections} curated />)}
      </View>}
      ItemSeparatorComponent={CuratedCardGap} snapToInterval={cardWidth + 12} decelerationRate="fast"
      showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carousel} style={styles.carouselFrame} />
  </View>
}

function CuratedCardGap() {
  return <View style={styles.cardGap} />
}

export function DiscoverySource({ source, selections, curated, disabled }: {
  source: SourceUser; selections: SubscriptionSelections; curated?: boolean; disabled?: boolean
}) {
  const followed = selections.changed[source.userId]
  return <SubscriptionRow item={followed == null ? source : { ...source, hasFollow: followed }}
    onFollowChange={selections.onChange} discovery={curated ? 'curated' : 'list'} disabled={disabled} />
}

export function SubscriptionCategory({ topic, select, selections }: {
  topic: SubscriptionTopic; select: (topic: SubscriptionTopic) => void; selections: SubscriptionSelections
}) {
  const { locale } = useI18n()
  const p = usePalette()
  const { width } = useWindowDimensions()
  const strip = useRef<ScrollView>(null)
  const offsets = useRef<Record<string, { x: number; width: number }>>({})
  const centerTab = useCallback((animated: boolean) => {
    const layout = offsets.current[topic.name]
    if (layout) strip.current?.scrollTo({ x: Math.max(0, layout.x - (width - layout.width) / 2), animated })
  }, [topic.name, width])
  useEffect(() => { centerTab(true) }, [centerTab])
  return <>
    <View style={styles.topicBar}>
      <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false}
        onContentSizeChange={() => centerTab(false)} contentContainerStyle={styles.topicStrip}>
        {topics.map((item) => {
          const selected = item.name === topic.name
          const label = interestName(item.name, locale)
          return <Pressable key={item.name} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected }}
            onLayout={({ nativeEvent }) => { offsets.current[item.name] = nativeEvent.layout }}
            style={({ pressed }) => [styles.topic, { backgroundColor: selected ? (p.dark ? p.green : brand) : p.raised }, pressed && styles.pressed]}
            onPress={() => select(item)}>
            <Text style={[styles.topicText, { color: selected ? (p.dark ? p.background : '#fff') : p.foreground }]}>{item.emoji}  {label}</Text>
          </Pressable>
        })}
      </ScrollView>
    </View>
    <CategorySources key={topic.name} topic={topic} selections={selections} />
  </>
}

function CategorySources({ topic, selections }: { topic: SubscriptionTopic; selections: SubscriptionSelections }) {
  const { t } = useI18n()
  const p = usePalette()
  const section = useResource<SourceListResponse>('/recommendByInterest?limit=100&interests=' + encodeURIComponent(topic.name))
  const rows = useMemo(() => normalizeSources(section.value), [section.value])
  return <FlatList data={rows} keyExtractor={userKey} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}
    renderItem={({ item }) => <DiscoverySource source={item} selections={selections} />}
    ListEmptyComponent={section.loading ? <AccountLoading label={t('正在加载推荐信息源', 'Loading recommended sources')} />
      : section.error ? <AccountRetry compact title={t('加载失败，请稍后再试', 'Couldn’t load sources. Please try again later.')} retry={section.reload} />
        : <Text style={[styles.categoryEmpty, { color: p.tertiary }]}>{t('这个分类暂时没有推荐信息源', 'No recommended sources in this category yet.')}</Text>} />
}

const styles = StyleSheet.create({
  discovery: { paddingTop: 28, paddingHorizontal: 27, paddingBottom: 32 },
  sectionTitle: { fontSize: 18, lineHeight: 26, fontWeight: '500', marginBottom: 22 },
  grid: { gap: 12 },
  gridRow: { flexDirection: 'row', gap: 9 },
  category: { flex: 1, minWidth: 0, minHeight: 42, borderRadius: 11, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 7, paddingHorizontal: 8, paddingVertical: 3 },
  emoji: { fontSize: 16, flexShrink: 0 },
  categoryName: { flexShrink: 1, fontSize: 14, lineHeight: 19, fontWeight: '500' },
  rssEntry: { minHeight: 42, borderRadius: 10, marginTop: 32, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center' },
  rssText: { textAlign: 'center', fontSize: 14, lineHeight: 20, fontWeight: '500' },
  progress: { minHeight: 34, marginTop: -8, marginBottom: 18, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 9 },
  progressText: { fontSize: 13, lineHeight: 18 },
  curatedLoading: { marginTop: 36 },
  curatedGroup: { marginTop: 36 },
  curatedTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    minHeight: 36, marginBottom: 5, paddingRight: 2 },
  curatedHeading: { flex: 1, fontSize: 18, lineHeight: 26, fontWeight: '500' },
  carouselFrame: { marginRight: -18 },
  carousel: { paddingRight: 18 },
  cardGap: { width: 12 },
  topicBar: { height: 56 },
  topicStrip: { alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  topic: { minHeight: 36, borderRadius: 18, paddingHorizontal: 14, justifyContent: 'center' },
  topicText: { fontSize: 15, lineHeight: 21, fontWeight: '500' },
  categoryEmpty: { paddingVertical: 36, textAlign: 'center', fontSize: 15, lineHeight: 22 },
  pressed: { opacity: 0.68 },
})
