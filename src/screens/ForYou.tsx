import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { ArticleCard } from '../components/ArticleCard'
import { FeedMessage, TopicListSkeleton } from '../components/FeedStates'
import { useReaderTabBarInset } from '../components/ReedTabBar'
import { Button, Icon, MenuRow, Text, openUrl } from '../components/ui'
import { message, streamEvents, type Article } from '../lib/api'
import { useResource } from '../lib/resource'
import { useAllowTextScaling, usePalette, useSession } from '../lib/state'
import { useI18n } from '../lib/i18n'

export interface Topic { topicId: string; title: string; articles?: Article[]; summary?: string; unread?: boolean }
interface Refinement {
  raw_query: string
  title: string
  prompt: string
  search_plan?: object
  suggestions?: string[]
  meta?: { content_type?: string; keywords?: string[]; blocked_words?: string[]; refresh_hint?: string }
}
interface Event extends Partial<Refinement> {
  topicId?: string
  keyword?: string
  refinement?: Refinement
  articles?: Article[]
  items?: { title: string; url: string }[]
  message?: string
  subscribed?: boolean
  stage?: 'quick' | 'curated'
}
type Plan = { topicId: string; refinement: Refinement }

export function ForYou({ visible, scrollToTop }: { visible: boolean; scrollToTop: number }) {
  const { locale, t } = useI18n()
  const tabBarInset = useReaderTabBarInset()
  const { user, ready, requireUser } = useSession()
  const p = usePalette()
  const allowFontScaling = useAllowTextScaling()
  const accountId = user?.userId
  const topics = useResource<Topic[]>(user ? '/agent/subscriptions' : null)
  const presets = useResource<Event[] | { prompts?: Event[] }>('/agent/prompts')
  const [query, setQuery] = useState('')
  const [plan, setPlan] = useState<Plan>()
  const [statusCopy, setStatus] = useState<[string, string]>()
  const status = statusCopy ? t(...statusCopy) : ''
  const [preview, setPreview] = useState<Article[]>([])
  const [web, setWeb] = useState<Event['items']>([])
  const [busy, setBusy] = useState(false)
  const list = useRef<ScrollView>(null)
  const lastScrollRequest = useRef(scrollToTop)
  const work = useRef<AbortController | null>(null)
  const refreshTopics = topics.reload
  const enteredAccount = useRef<number | undefined>(undefined)
  const loadingTopics = useRef(topics.loading)
  loadingTopics.current = topics.loading
  useEffect(() => {
    if (!accountId) enteredAccount.current = undefined
  }, [accountId])
  useFocusEffect(useCallback(() => {
    if (!visible || !accountId) return
    // useResource already starts the first request when this account becomes available.
    if (enteredAccount.current === accountId && !loadingTopics.current) void refreshTopics()
    enteredAccount.current = accountId
  }, [accountId, refreshTopics, visible]))
  useEffect(() => () => work.current?.abort(), [])

  async function run(next?: Plan, input = query.trim()) {
    if (!input || work.current || !requireUser()) return
    const controller = new AbortController()
    work.current = controller
    setBusy(true)
    setPlan(undefined)
    setPreview([])
    setWeb([])
    setStatus(next ? ['正在搜索…', 'Searching…'] : ['正在生成搜索计划…', 'Creating a search plan…'])
    let seenPlan = false
    let sawResults = false
    let subscribed: boolean | undefined
    try {
      await streamEvents<Event>(next ? '/agent/execute' : '/agent/refine', {
        body: next, params: next ? undefined : { query: input }, signal: controller.signal,
      }, (event, data) => {
        if (!data || controller.signal.aborted) return
        if (event === 'status' && data.message) {
          const english = /\p{Script=Han}/u.test(data.message) ? 'Searching…' : data.message
          setStatus([data.message, english])
        }
        if (event === 'web' && data.items) setWeb(data.items)
        if (event === 'done') subscribed = data.subscribed
        if (Array.isArray(data.articles)) {
          sawResults = true
          setPreview(data.articles)
        }
        if (!next && event === 'data' && !data.articles) {
          const details = data.refinement || data
          const raw = details.raw_query || input
          const contentType = details.meta?.content_type?.toUpperCase()
          setPlan({
            topicId: data.topicId || raw,
            refinement: {
              raw_query: raw, title: details.title || raw, prompt: details.prompt || raw,
              search_plan: details.search_plan, suggestions: details.suggestions,
              meta: { ...details.meta, content_type: contentType === 'NEWS' || contentType === 'COMMUNITY' ? contentType : 'KNOWLEDGE' },
            },
          })
          seenPlan = true
          return true
        }
      })
      if (controller.signal.aborted) return
      if (seenPlan) setStatus(undefined)
      else if (sawResults || next) {
        setStatus(subscribed ? ['已添加订阅', 'Subscription added'] : sawResults ? ['搜索完成', 'Search complete'] : ['暂无相关内容', 'No related articles'])
        void refreshTopics()
      } else {
        setStatus(['暂无相关内容', 'No related articles'])
      }
    } catch (error) {
      if (!controller.signal.aborted) { setStatus(undefined); Alert.alert(message(error, locale)) }
    } finally {
      if (work.current === controller) { work.current = null; setBusy(false) }
    }
  }

  useEffect(() => {
    if (lastScrollRequest.current === scrollToTop) return
    lastScrollRequest.current = scrollToTop
    if (visible) list.current?.scrollTo({ y: 0 })
  }, [scrollToTop, visible])

  const promptRows = Array.isArray(presets.value) ? presets.value : presets.value?.prompts || []
  const loading = !ready || (!topics.value && topics.loading) || (!presets.value && presets.loading)
  const placeholder = p.dark ? p.tertiary : '#0006'
  const primary = p.dark ? p.foreground : '#1c1c1e'
  const muted = p.dark ? p.secondary : 'rgba(60,60,67,0.62)'
  const searchBorder = { borderColor: p.dark ? '#ffffff47' : '#00000042' }
  return <View style={{ flex: 1 }}>
    <ScrollView ref={list} nestedScrollEnabled directionalLockEnabled keyboardShouldPersistTaps="handled" refreshControl={user
      ? <RefreshControl refreshing={topics.loading && !!topics.value} onRefresh={refreshTopics} />
      : undefined} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.page, { paddingBottom: 24 + tabBarInset }]}>
      <View style={styles.searchLayer}>
        {!user ? <Pressable accessibilityRole="button" accessibilityLabel={t('搜索或订阅主题', 'Search or subscribe to a topic')} onPress={() => { requireUser() }}
          style={[styles.searchBar, searchBorder]}>
          <Text style={[styles.searchInput, { color: placeholder }]}>{t('想要探索什么？', 'What would you like to explore?')}</Text>
        </Pressable> : busy ? <View style={[styles.searchBar, searchBorder]}>
          <ActivityIndicator size="small" color="#9cab91" />
          <Text numberOfLines={1} accessibilityLiveRegion="polite" style={[styles.searchInput, { color: muted, fontWeight: '500' }]}>{status}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('停止搜索', 'Stop searching')} hitSlop={7}
            onPress={() => { work.current?.abort(); setStatus(undefined) }} style={[styles.send, { backgroundColor: p.raised }]}>
            <Icon name="close" color={muted} size={16} />
          </Pressable>
        </View> : <View style={[styles.searchBar, searchBorder]}>
          <TextInput value={query} onChangeText={setQuery} allowFontScaling={allowFontScaling} onSubmitEditing={() => void run()}
            accessibilityLabel={t('搜索或订阅主题', 'Search or subscribe to a topic')} placeholder={t('想要探索什么？', 'What would you like to explore?')} placeholderTextColor={placeholder} returnKeyType="search"
            autoCorrect={false} autoCapitalize="none" style={[styles.searchInput, { color: primary }]} />
          {!!query.trim() && <Pressable accessibilityRole="button" accessibilityLabel={t('搜索', 'Search')} hitSlop={7}
            onPress={() => void run()} style={[styles.send, { backgroundColor: primary }]}>
            <Icon name="arrow-up" color={p.background} size={18} />
          </Pressable>}
        </View>}
      </View>
      <View style={styles.body}>
        {!busy && !!status && <Text accessibilityLiveRegion="polite" style={[styles.suggestionTitle, { color: muted }]}>{status}</Text>}
        {plan && <View style={styles.plan}>
          <Text dynamicTypeRamp="headline" style={styles.topicTitle}>{plan.refinement.title}</Text>
          <TextInput value={plan.refinement.prompt} onChangeText={(prompt) => setPlan({ ...plan, refinement: { ...plan.refinement, prompt } })}
            allowFontScaling={allowFontScaling} multiline accessibilityLabel={t('搜索计划', 'Search plan')}
            style={[styles.planInput, { backgroundColor: p.raised, color: p.foreground }]} />
          <Button label={t('开始搜索', 'Start search')} disabled={!plan.refinement.prompt.trim()} onPress={() => void run(plan)} />
        </View>}
        {!!preview.length && <View style={[styles.topicList, { borderColor: p.border }]}>
          {preview.map((article) => <ArticleCard key={article.articleId} article={article} topic />)}
        </View>}
        {!!web?.length && <View>{web.map((item) => <MenuRow key={item.url} title={item.title} detail={t('站外搜索', 'Web search')} onPress={() => openUrl(item.url, locale)} />)}</View>}
        {loading ? <TopicListSkeleton active={visible} /> : <>
          {!busy && !plan && !!promptRows.length && <View>
            <Text style={[styles.suggestionTitle, { color: muted }]}>{t('试试搜索这些', 'Try these searches')}</Text>
            <View style={styles.chips}>
              {promptRows.map((item, index) => {
                const input = item.keyword || item.title
                if (!input) return null
                const refinement = item.refinement
                return <Pressable accessibilityRole="button" key={item.topicId || String(index)} onPress={() => {
                  setQuery(input)
                  void run(refinement ? { topicId: item.topicId || input, refinement } : undefined, input)
                }} style={({ pressed }) => [styles.chip, { backgroundColor: p.dark ? p.raised : '#1c1c1e0a' }, pressed && styles.pressed]}>
                  <Text style={[styles.chipLabel, { color: p.dark ? p.foreground : '#1c1c1ed1' }]}>{input}</Text>
                </Pressable>
              })}
            </View>
          </View>
          }
          <View>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: primary }]}>{t('我的订阅', 'My subscriptions')}</Text>
            {topics.value?.length ? topics.value.map((topic, index) => <View key={topic.topicId} style={index === 0 ? styles.firstTopic : styles.topic}>
              <Pressable accessibilityRole="button" hitSlop={6} onPress={() => router.push({ pathname: '/topic/[id]', params: { id: topic.topicId } })}
                style={({ pressed }) => [styles.topicHeader, pressed && styles.pressed]}>
                {topic.unread && <View style={styles.unread} />}
                <Text numberOfLines={2} style={[styles.topicTitle, { color: primary }]}>{topic.title}</Text>
                <Icon name="chevron-forward" color={muted} size={16} />
              </Pressable>
              {topic.articles?.length ? <View style={[styles.topicList, { borderColor: p.border }]}>
                {topic.articles.slice(0, 2).map((article) => <ArticleCard key={article.articleId} article={article} topic />)}
              </View> : <View style={[styles.empty, { backgroundColor: p.dark ? p.raised : '#1c1c1e09' }]}>
                <Text style={[styles.emptyText, { color: muted }]}>{t('内容准备中，完成后将在这里展示', 'Articles will appear here when they’re ready.')}</Text>
              </View>}
            </View>) : topics.error ? <FeedMessage title={t('加载失败', 'Couldn’t load content')} description={t('网络故障，请检查网络后重试', 'Check your connection and try again.')} label={t('重新加载', 'Reload')} onPress={refreshTopics} />
              : <View style={[styles.empty, styles.firstTopic, { backgroundColor: p.dark ? p.raised : '#1c1c1e09' }]}>
                <Text style={[styles.emptyText, { color: muted }]}>{t('暂无订阅，添加订阅后将在这里展示相关更新', 'No subscriptions yet. Add one to see updates here.')}</Text>
              </View>}
          </View>
        </>}
      </View>
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 12 },
  searchLayer: { minHeight: 50, paddingTop: 8, paddingRight: 6 },
  searchBar: { minHeight: 38, paddingVertical: 3, paddingLeft: 12, paddingRight: 6, borderRadius: 999,
    borderWidth: 0.85, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, minWidth: 0, fontSize: 15, lineHeight: 20, paddingLeft: 2, paddingVertical: 0 },
  send: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 3, gap: 32, marginTop: 14, paddingBottom: 8 },
  suggestionTitle: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 10, marginTop: 12 },
  chip: { minHeight: 32, paddingHorizontal: 14, borderRadius: 16, justifyContent: 'center' },
  chipLabel: { fontSize: 14, lineHeight: 20 },
  pressed: { opacity: 0.62 },
  sectionTitle: { paddingHorizontal: 4, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  firstTopic: { marginTop: 24 },
  topic: { marginTop: 36 },
  topicHeader: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 4, paddingBottom: 8, gap: 8 },
  topicTitle: { flexShrink: 1, flexGrow: 1, fontSize: 16, lineHeight: 22.4, fontWeight: '600' },
  topicList: { borderWidth: 1, borderRadius: 20, overflow: 'hidden', marginTop: 2 },
  unread: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#79b67f' },
  empty: { minHeight: 44, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, justifyContent: 'center' },
  emptyText: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  plan: { gap: 10 },
  planInput: { minHeight: 72, padding: 12, borderRadius: 9, fontSize: 15, textAlignVertical: 'top' },
})
