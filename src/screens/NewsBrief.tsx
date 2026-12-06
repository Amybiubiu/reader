import { useScrollToTop } from '@react-navigation/native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Image } from 'expo-image'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react'
import {
  Alert, Animated, AppState, Easing, Pressable, ScrollView, StyleSheet, TextInput,
  useWindowDimensions, View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { setReedTabBarHidden, useReaderTabBarInset } from '../components/ReedTabBar'
import { Icon, Page, Status, Text as BaseText } from '../components/ui'
import { publicApi, timeAgo } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { usePalette, useSession } from '../lib/state'

type BriefItem = {
  id: string
  title: string
  summary: string
  category: string | null
  articleUrl: string
  originalUrl: string | null
  source: string
  publishedAt: string | null
  imageUrls: string[]
}
type Brief = { updatedAt: string; items: BriefItem[] }

const categories = new Map<string, { art: number[]; english: string }>([
  ['AI 模型', { english: 'Models', art: [
    require('../../assets/reed/brief/models.webp'), require('../../assets/reed/brief/models-blocks.webp'),
    require('../../assets/reed/brief/models-unlock.webp'),
  ] }],
  ['AI 产品', { english: 'Products', art: [
    require('../../assets/reed/brief/products.webp'), require('../../assets/reed/brief/products-package.webp'),
    require('../../assets/reed/brief/products-update.webp'),
  ] }],
  ['行业动态', { english: 'Industry', art: [
    require('../../assets/reed/brief/industry.webp'), require('../../assets/reed/brief/industry-chart.webp'),
  ] }],
  ['论文', { english: 'Research', art: [
    require('../../assets/reed/brief/research.webp'), require('../../assets/reed/brief/research-microscope.webp'),
  ] }],
  ['教程', { english: 'Guides', art: [
    require('../../assets/reed/brief/guides.webp'), require('../../assets/reed/brief/guides-notebook.webp'),
  ] }],
  ['观点', { english: 'Opinion', art: [
    require('../../assets/reed/brief/opinion.webp'), require('../../assets/reed/brief/opinion-pair.webp'),
  ] }],
])
const defaultCategory = { english: 'AI News', art: [
  require('../../assets/reed/brief/paper.webp'), require('../../assets/reed/brief/reed.webp'),
] }
const defaultPrompt = ['为我打造一个关于 AI 的动态版块。保持内容简洁、有信息量。',
  'Build me a feed about AI. Keep it concise and informative.'] as const
const promptKey = 'reed_brief_prompt'
const pullThreshold = 60
// This tab keeps the reference layout at a fixed type size instead of following
// the system Dynamic Type setting.
function Text(props: ComponentProps<typeof BaseText>) {
  return <BaseText allowFontScaling={false} {...props} />
}

export function NewsBrief() {
  const p = usePalette()
  const { t } = useI18n()
  const insets = useSafeAreaInsets()
  const tabInset = useReaderTabBarInset()
  const { height } = useWindowDimensions()
  const scroll = useRef<ScrollView>(null)
  useScrollToTop(scroll)
  const request = useRef<AbortController | null>(null)
  const drawer = useRef(new Animated.Value(0)).current
  const pull = useRef(0)
  const [editing, setEditing] = useState(false)
  const [prompt, setPrompt] = useState<string>()
  const [draft, setDraft] = useState('')
  const [shown, setShown] = useState<Brief>()
  const [latest, setLatest] = useState<Brief>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const load = useCallback(async (reveal = false) => {
    if (request.current && !reveal) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError(false)
    try {
      const next = await publicApi<Brief>('/feeds/brief', { signal: controller.signal })
      if (controller.signal.aborted) return
      setLatest(next)
      setShown((current) => {
        if (reveal || !current) return next
        const byId = new Map(next.items.map((item) => [item.id, item]))
        const common = current.items.flatMap((item) => byId.get(item.id) ?? [])
        const hasNew = next.items.some((item) => !current.items.some(({ id }) => id === item.id))
        return common.length && hasNew ? { ...current, items: common } : next
      })
    } catch {
      if (!controller.signal.aborted) setError(true)
    } finally {
      if (request.current === controller) {
        request.current = null
        setLoading(false)
      }
    }
  }, [])

  useFocusEffect(useCallback(() => {
    void load()
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load()
    }, 5 * 60_000)
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load()
    })
    return () => {
      clearInterval(timer)
      listener.remove()
      request.current?.abort()
      request.current = null
    }
  }, [load]))

  useEffect(() => {
    void AsyncStorage.getItem(promptKey).then((saved) => {
      if (saved) setPrompt(saved)
    }).catch(() => {})
  }, [])

  const promptText = prompt ?? t(defaultPrompt[0], defaultPrompt[1])

  const openTravel = Math.round(height * 0.6)
  const cardHeight = Math.max(260, openTravel - insets.top - 104)

  useEffect(() => {
    setReedTabBarHidden(editing)
    return () => setReedTabBarHidden(false)
  }, [editing])

  const openEditor = useCallback(() => {
    setDraft(promptText)
    setEditing(true)
    Animated.timing(drawer, {
      toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start()
  }, [drawer, promptText])

  const closeEditor = useCallback(() => {
    Animated.timing(drawer, {
      toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setEditing(false)
    })
  }, [drawer])

  const savePrompt = useCallback(() => {
    const next = draft.trim()
    if (next && next !== promptText) {
      setPrompt(next)
      void AsyncStorage.setItem(promptKey, next).catch(() => {})
    }
    closeEditor()
  }, [closeEditor, draft, promptText])

  const added = latest?.items.filter((item) => !shown?.items.some(({ id }) => id === item.id)).length ?? 0
  return <Page>
    <Animated.View style={[styles.content, {
      backgroundColor: p.background,
      transform: [{ translateY: drawer.interpolate({ inputRange: [0, 1], outputRange: [0, openTravel] }) }],
    }]}>
      <ScrollView ref={scroll} showsVerticalScrollIndicator={false} bounces alwaysBounceVertical
      keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets scrollEventThrottle={16}
      onScroll={({ nativeEvent }) => {
        if (editing) return
        pull.current = Math.max(0, -nativeEvent.contentOffset.y)
      }}
      onScrollEndDrag={() => {
        if (!editing && pull.current > pullThreshold) openEditor()
        pull.current = 0
      }}
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 28 + Math.max(tabInset, insets.bottom),
        paddingLeft: 18 + insets.left, paddingRight: 18 + insets.right }}>
      <View style={styles.column}>
        <View style={styles.masthead}>
          <View style={styles.mastheadTop}>
            <Text accessibilityRole="header" dynamicTypeRamp="headline" maxFontSizeMultiplier={1.2}
              style={styles.mastheadTitle}>{t('为你', 'For you')}</Text>
          </View>
          <View style={[styles.prompt, { backgroundColor: p.raised }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('调整动态偏好', 'Adjust feed preferences')}
              onPress={() => router.push('/topics')} style={({ pressed }) => [styles.promptText, pressed && styles.pressed]}>
              <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[styles.promptLabel, { color: p.secondary }]}>
                {promptText}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('刷新动态', 'Refresh brief')}
              disabled={loading} accessibilityState={{ busy: loading }} onPress={() => void load(true)}
              style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}>
              <Icon name="refresh" color={p.green} size={20} />
            </Pressable>
          </View>
        </View>
        {added > 0 && shown && <Pressable accessibilityRole="button" accessibilityLiveRegion="polite"
          onPress={() => { setShown(latest); scroll.current?.scrollTo({ y: 0 }) }}
          style={({ pressed }) => [styles.newItems, { backgroundColor: p.raised }, pressed && styles.pressed]}>
          <Icon name="arrow-up" color={p.green} size={15} />
          <Text maxFontSizeMultiplier={1.3} style={[styles.small, { color: p.green }]}>
            {t(added + ' 条新动态', added + (added === 1 ? ' new story' : ' new stories'))}
          </Text>
        </Pressable>}
        {shown?.items.length ? shown.items.map((item) => <BriefCard key={item.id} item={item} />)
          : <Status loading={loading} label={error ? t('暂时无法载入动态', 'Couldn’t load the brief') : t('暂时没有新闻', 'No stories yet')}
            action={error ? () => void load(true) : undefined} />}
      </View>
      </ScrollView>
    </Animated.View>
    <Animated.View pointerEvents={editing ? 'auto' : 'none'} style={[styles.drawer, {
      opacity: drawer.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.85, 1] }),
    }]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: '#000',
        opacity: drawer.interpolate({ inputRange: [0, 1], outputRange: [0, 0.35] }) }]} />
      <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button"
        accessibilityLabel={t('关闭说明', 'Dismiss instructions')} onPress={closeEditor} />
      <View style={[styles.sheetCard, { backgroundColor: p.raised, borderColor: p.border, marginTop: insets.top + 12, height: cardHeight }]}>
        <Text accessibilityRole="header" style={styles.sheetHeading}>{t('动态版块说明', 'Feed instructions')}</Text>
        <Text style={[styles.sheetNote, { color: p.secondary }]}>
          {t('你的动态版块由以下指示驱动。你对此提示做出的任何编辑都将应用于今后的动态版块帖子。',
            'Your feed is guided by the instructions below. Any edits you make apply to future stories.')}
        </Text>
        <View style={[styles.sheetRule, { backgroundColor: p.border }]} />
        <TextInput multiline value={draft} onChangeText={setDraft} allowFontScaling={false}
          placeholder={t('描述你想看到的动态…', 'Describe the brief you want…')}
          placeholderTextColor={p.tertiary} textAlignVertical="top"
          accessibilityLabel={t('动态提示词', 'Brief prompt')}
          style={[styles.sheetInput, { color: p.foreground }]} />
      </View>
      <View style={styles.sheetActions}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('取消', 'Cancel')} onPress={closeEditor}
          style={({ pressed }) => [styles.sheetButton, { backgroundColor: p.raised }, pressed && styles.pressed]}>
          <Text style={styles.sheetButtonLabel}>{t('取消', 'Cancel')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('收藏提示词', 'Save prompt')}
          accessibilityState={{ disabled: !draft.trim() || draft.trim() === promptText }}
          disabled={!draft.trim() || draft.trim() === promptText} onPress={savePrompt}
          style={({ pressed }) => [styles.sheetButton, { backgroundColor: p.raised }, pressed && styles.pressed]}>
          <Text style={[styles.sheetButtonLabel, { color: draft.trim() && draft.trim() !== promptText ? p.foreground : p.tertiary }]}>
            {t('收藏', 'Save')}
          </Text>
        </Pressable>
      </View>
    </Animated.View>
  </Page>
}

function BriefCard({ item }: { item: BriefItem }) {
  const p = usePalette()
  const { locale, t } = useI18n()
  const { fontSize } = useSession()
  const titleSize = fontSize === 'small' ? 15 : 16
  const category = categories.get(item.category ?? '') ?? defaultCategory
  const iconIndex = Array.from(item.id).reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0, 0)
  const avatar = category.art[iconIndex % category.art.length]
  const [failed, setFailed] = useState<string[]>([])
  const [liked, setLiked] = useState(false)
  const imageUrls = item.imageUrls.filter((url) => !failed.includes(url)).slice(0, 3)
  const source = item.source.replace(/^www\./, '')
  const when = timeAgo(item.publishedAt ?? undefined, locale)
  const details = [item.category && t(item.category, category.english), when, source].filter(Boolean).join(' · ')
  return <View style={styles.card}>
    <Image accessible={false} testID="brief-avatar" source={avatar} style={styles.avatar} contentFit="contain" />
    <View style={styles.story}>
      <Text dynamicTypeRamp="headline" maxFontSizeMultiplier={1.35}
        style={[styles.title, { fontSize: titleSize, lineHeight: titleSize * 1.4, letterSpacing: titleSize * 0.01 }]}>
        {item.title}
      </Text>
      {!!item.summary && <Text maxFontSizeMultiplier={1.35} style={styles.summary}>{item.summary}</Text>}
      {!!imageUrls.length && <View testID="brief-article-media"
        style={[styles.media, { backgroundColor: p.raised, aspectRatio: imageUrls.length === 1 ? 3 / 2 : 2 }]}>
        {imageUrls.map((url) => <Image key={url} source={url} style={styles.image} contentFit="cover" cachePolicy="memory-disk"
          accessible={false} onError={() => setFailed((previous) => [...previous, url])} />)}
      </View>}
      <View style={styles.storyFooter}>
        <Pressable accessibilityRole="button" accessibilityLabel={liked ? t('取消点赞', 'Unlike') : t('点赞', 'Like')}
          accessibilityState={{ selected: liked }} onPress={() => setLiked((value) => !value)}
          style={({ pressed }) => [styles.engageAction, pressed && styles.pressed]}>
          <Image accessible={false} source={liked ? require('../../assets/reed/icons/list-liked.png') : require('../../assets/reed/icons/list-like.png')}
            style={styles.likeIcon} contentFit="contain" tintColor={liked ? undefined : p.tertiary} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('动态信息', 'Story info')}
          onPress={() => Alert.alert(t('动态信息', 'Story info'), details)}
          style={({ pressed }) => [styles.engageAction, pressed && styles.pressed]}>
          <Icon name="information-circle-outline" size={20} color={p.tertiary} />
        </Pressable>
      </View>
    </View>
  </View>
}

const styles = StyleSheet.create({
  column: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  masthead: { gap: 12, paddingBottom: 4 },
  mastheadTop: { flexDirection: 'row', alignItems: 'center' },
  mastheadTitle: { fontSize: 24, fontWeight: '700', letterSpacing: -0.3 },
  content: { flex: 1, overflow: 'hidden', borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  drawer: { ...StyleSheet.absoluteFillObject },
  sheetCard: { marginHorizontal: 18, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, padding: 20 },
  sheetHeading: { fontSize: 17, fontWeight: '600' },
  sheetNote: { fontSize: 13, lineHeight: 19, marginTop: 10 },
  sheetRule: { height: StyleSheet.hairlineWidth, marginTop: 16, marginBottom: 4 },
  sheetInput: { flex: 1, fontSize: 15, lineHeight: 23, paddingTop: 12, paddingHorizontal: 0 },
  sheetActions: { flexDirection: 'row', gap: 12, paddingHorizontal: 18, paddingTop: 16 },
  sheetButton: { flex: 1, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  sheetButtonLabel: { fontSize: 16, fontWeight: '500' },
  prompt: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderRadius: 26, paddingLeft: 18, paddingRight: 4 },
  promptText: { flex: 1, minHeight: 52, justifyContent: 'center', paddingRight: 8 },
  promptLabel: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  small: { fontSize: 12, fontWeight: '500' },
  refresh: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  newItems: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 7, marginTop: 12, minHeight: 44,
    borderRadius: 6, paddingHorizontal: 14, paddingVertical: 8 },
  card: { flexDirection: 'row', gap: 12, paddingTop: 24, paddingBottom: 14 },
  avatar: { width: 44, height: 44, marginTop: 1 },
  story: { flex: 1, minWidth: 0 },
  title: { fontWeight: '700' },
  summary: { fontSize: 15, lineHeight: 23, marginTop: 8 },
  media: { width: '100%', maxHeight: 315, marginTop: 13, borderRadius: 10, overflow: 'hidden', flexDirection: 'row', gap: 2 },
  image: { flex: 1 },
  storyFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  likeIcon: { width: 18, height: 18 },
  engageAction: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  pressed: { opacity: 0.6 },
})
