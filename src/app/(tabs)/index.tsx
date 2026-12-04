import { useCallback, useEffect, useState } from 'react'
import { router, useIsFocused, useLocalSearchParams, useNavigation } from 'expo-router'
import {
  Animated, Pressable, StyleSheet, View, findNodeHandle,
  useWindowDimensions, type ScrollView, type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReduceMotion } from '../../components/AnchoredMenu'
import { useReportTabReady } from '../../components/DeferredTabPreload'
import { Feed } from '../../components/Feed'
import { FeedSkeleton } from '../../components/FeedStates'
import { GlassControlSurface, hasSoftScrollEdgeStyle, SystemHomeChannelLabel, SystemHomeScrollEdge } from '../../components/GlassControl'
import { ReedGlyph } from '../../components/ReedGlyph'
import { Avatar, Page, Text } from '../../components/ui'
import { useI18n } from '../../lib/i18n'
import { usePagedTabs } from '../../lib/usePagedTabs'
import { useAllowTextScaling, usePalette, useSession } from '../../lib/state'
import { useNativeGlass } from '../../lib/useNativeGlass'
import { Following } from '../../screens/Following'

const tabs = [
  { key: 'today', zh: '今天', en: 'Today' },
  { key: 'discover', zh: '发现', en: 'For You' },
  { key: 'follow', zh: '关注', en: 'Following' },
] as const
const underlineWidth = 24
const toolbarHeight = 44
const toolbarControlHeight = 34
const toolbarInset = 16
const toolbarGap = 10
const toolbarButtonWidth = 44
const toolbarSurfaceInset = (toolbarButtonWidth - toolbarControlHeight) / 2
const topicBarHeight = 40
type Channel = typeof tabs[number]

export default function Home() {
  const { locale, t } = useI18n()
  const { homeTab } = useLocalSearchParams<{ homeTab?: string }>()
  const navigation = useNavigation<{ setParams: (params: { homeTab?: string }) => void }>()
  const focused = useIsFocused()
  const requestedChannel = tabs.find(({ key }) => key === homeTab)
  const [initialChannel] = useState(() => requestedChannel ?? tabs[0])
  const p = usePalette()
  const glass = useNativeGlass()
  const allowTextScaling = useAllowTextScaling()
  const { top } = useSafeAreaInsets()
  const channelsTop = top + toolbarHeight
  const feedTopInset = channelsTop + topicBarHeight
  const HomeEdge = glass ? SystemHomeScrollEdge : null
  const ChannelLabel = HomeEdge ? SystemHomeChannelLabel : null
  const reportTabReady = useReportTabReady()
  const onTodayReady = useCallback(() => reportTabReady('today'), [reportTabReady])
  const { width, fontScale } = useWindowDimensions()
  const topicGap = locale === 'zh-CN' ? 14 : width < 360 || fontScale > 1.25 ? 18 : 28
  const [pageWidth, setPageWidth] = useState(width)
  const [selected, setSelected] = useState(initialChannel)
  const [pagerScrollHost, setPagerScrollHost] = useState<number | null>(null)
  const [mountedChannels, setMountedChannels] = useState(() => new Set([initialChannel]))
  const [scrollToTop, setScrollToTop] = useState(0)
  const [tabPositions, setTabPositions] = useState([24, 82, 140])
  const reduceMotion = useReduceMotion()
  const mountChannel = useCallback((channel: Channel) => {
    setMountedChannels((previous) => previous.has(channel) ? previous : new Set([...previous, channel]))
  }, [])

  const activateChannel = useCallback((channel: Channel) => {
    mountChannel(channel)
    setSelected(channel)
  }, [mountChannel])
  const { underline: page, pagerRef, pagerProps, settledPage, select } = usePagedTabs({
    tabs, tab: selected, width: pageWidth, enabled: focused, reduced: reduceMotion, activate: activateChannel,
  })
  const bindPager = useCallback((pager: ScrollView | null) => {
    pagerRef.current = pager
    setPagerScrollHost(findNodeHandle(pager))
  }, [pagerRef])

  useEffect(() => {
    if (!requestedChannel) return
    select(requestedChannel)
    // Consume the request so reopening the same link can switch tabs again.
    navigation.setParams({ homeTab: undefined })
  }, [navigation, requestedChannel, select])

  useEffect(() => {
    if (!focused || settledPage === null) return
    const next = [tabs[settledPage + 1], tabs[settledPage - 1]].find((channel) => channel && !mountedChannels.has(channel))
    if (!next) return
    let idle: number | undefined
    const warm = () => mountChannel(next)
    const timer = setTimeout(() => {
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(warm)
      else warm()
    }, 150)
    return () => {
      clearTimeout(timer)
      if (idle !== undefined) cancelIdleCallback(idle)
    }
  }, [focused, mountChannel, mountedChannels, settledPage])

  const underline = page.interpolate({
    inputRange: tabs.map((_, index) => index),
    outputRange: tabPositions,
    extrapolate: 'clamp',
  })
  const header = <>
    <View pointerEvents="box-none" accessibilityRole="tablist" style={[styles.tabs, { top: channelsTop, gap: topicGap }]}>
      {tabs.map((channel, index) => <Pressable key={channel.key} testID={`home-channel-${channel.key}`}
        accessibilityRole="tab" accessibilityLabel={t(channel.zh, channel.en)}
        accessibilityState={{ selected: selected === channel }}
        onLayout={({ nativeEvent: { layout } }) => {
          if (!layout.width) return
          const position = layout.x + (layout.width - underlineWidth) / 2
          setTabPositions((previous) => previous[index] === position ? previous
            : previous.map((value, current) => current === index ? position : value))
        }}
        onPress={() => {
          if (selected === channel && settledPage === index) setScrollToTop((previous) => previous + 1)
          else select(channel)
        }} style={styles.tab}>
        <View pointerEvents="none">
          {/* React Native sizes the tab; UIKit sees the UILabel that determines the scroll-edge shape. */}
          <Text dynamicTypeRamp="headline" maxFontSizeMultiplier={1.4} numberOfLines={1}
            style={[styles.topicLabel, { color: ChannelLabel ? 'transparent' : selected === channel ? p.foreground : p.secondary }]}>
            {t(channel.zh, channel.en)}</Text>
          {ChannelLabel && <ChannelLabel pointerEvents="none" style={StyleSheet.absoluteFillObject}
            title={t(channel.zh, channel.en)} ink={selected === channel ? p.foreground : p.secondary} scalesText={allowTextScaling} />}
        </View>
      </Pressable>)}
      <Animated.View pointerEvents="none" style={[styles.underline, {
        backgroundColor: p.foreground, transform: [{ translateX: underline }],
      }]} />
    </View>
    <View pointerEvents="box-none" style={[styles.toolbarWindow, { top }]}>
      <HomeToolbar glass={glass} />
    </View>
  </>
  const headerStyle = [styles.headerLayer, { height: feedTopInset }]
  return <Page>
    <View style={styles.pager}
      onLayout={({ nativeEvent: { layout } }) => {
        if (layout.width > 0) setPageWidth(layout.width)
      }}>
      <Animated.ScrollView ref={bindPager} {...pagerProps} style={styles.pager} contentContainerStyle={styles.pagerContent}>
        {tabs.map((channel) => {
          const visible = selected === channel
          const animateEntrance = channel === initialChannel
          return <View key={channel.key} style={{ width: pageWidth }}
            pointerEvents={visible ? 'auto' : 'none'} accessibilityElementsHidden={!visible}
            importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
            {mountedChannels.has(channel)
              ? channel.key === 'follow'
                ? <Following visible={visible} scrollToTop={scrollToTop} contentTopInset={feedTopInset} animateEntrance={animateEntrance} />
                : <Feed kind={channel.key} visible={visible} scrollToTop={scrollToTop} contentTopInset={feedTopInset}
                  animateEntrance={animateEntrance} onFirstReady={channel.key === 'today' ? onTodayReady : undefined} />
              : <View style={{ paddingTop: feedTopInset }}><FeedSkeleton active={false} count={3} detailed={false} /></View>}
          </View>
        })}
      </Animated.ScrollView>
    </View>
    {HomeEdge
      ? <HomeEdge pointerEvents="box-none" style={headerStyle} softStyle={hasSoftScrollEdgeStyle || undefined}
        scrollHostTag={pagerScrollHost} fallbackColor={p.background}>{header}</HomeEdge>
      : <View pointerEvents="box-none" style={[headerStyle, { backgroundColor: p.background }]}>{header}</View>}
  </Page>
}

function HomeToolbar({ glass }: { glass: boolean }) {
  const { t } = useI18n()
  const p = usePalette()
  const { user } = useSession()
  const searchLabel = t('搜索', 'Search')

  function renderSurface(shape: ViewStyle, pressed: boolean) {
    return <View pointerEvents="none" style={[styles.toolbarSurface, shape, !glass && {
      backgroundColor: pressed ? p.raised : p.background, borderColor: p.border, borderWidth: StyleSheet.hairlineWidth,
    }]}>
      {glass && <GlassControlSurface radius={toolbarControlHeight / 2} />}
    </View>
  }

  return <View pointerEvents="box-none" style={styles.toolbar}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('我的主页', 'My profile')} testID="home-profile"
      onPress={() => router.push('/my')} style={({ pressed }) => [styles.avatar, pressed && styles.toolbarPressed]}>
      <Avatar uri={user?.avatar} name={user?.username} userId={user?.userId} size={28} />
    </Pressable>
    <Pressable testID="home-search" accessibilityRole="button" accessibilityLabel={searchLabel}
      onPress={() => router.push('/search')} style={styles.searchField}>
      {({ pressed }) => <>
        {renderSurface(styles.searchSurface, pressed)}
        <View style={[styles.searchContents, pressed && styles.toolbarPressed]}>
          <ReedGlyph name="search" size={18} color={p.secondary} />
          <Text dynamicTypeRamp="subheadline" maxFontSizeMultiplier={1.4} numberOfLines={1}
            style={[styles.searchText, { color: p.secondary }]}>{searchLabel}</Text>
        </View>
      </>}
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={t('添加信息源', 'Add a source')} testID="home-add-rss"
      onPress={() => router.push('/add-subscription')} style={styles.toolbarButton}>
      {({ pressed }) => <>
        {renderSurface(styles.roundSurface, pressed)}
        <View style={[styles.rssGlyph, pressed && styles.toolbarPressed]}>
          <ReedGlyph name="rss" size={18} color={p.foreground} />
        </View>
      </>}
    </Pressable>
  </View>
}

const styles = StyleSheet.create({
  headerLayer: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 5 },
  toolbarWindow: { position: 'absolute', left: 0, right: 0, zIndex: 5 },
  toolbar: { flexDirection: 'row', alignItems: 'center', height: toolbarHeight,
    paddingHorizontal: toolbarInset - toolbarSurfaceInset },
  avatar: { width: toolbarButtonWidth, height: toolbarHeight, alignItems: 'center', justifyContent: 'center',
    marginRight: toolbarGap - toolbarSurfaceInset },
  searchField: { height: toolbarHeight, flex: 1, minWidth: 0, justifyContent: 'center',
    marginRight: toolbarGap - toolbarSurfaceInset },
  searchContents: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  toolbarSurface: { position: 'absolute', top: (toolbarHeight - toolbarControlHeight) / 2,
    height: toolbarControlHeight, borderRadius: toolbarControlHeight / 2 },
  searchSurface: { left: 0, right: 0 },
  roundSurface: { left: toolbarSurfaceInset, width: toolbarControlHeight },
  searchText: { flex: 1, fontSize: 15, lineHeight: 20, includeFontPadding: false },
  toolbarButton: { width: toolbarButtonWidth, height: toolbarHeight, alignItems: 'center', justifyContent: 'center' },
  rssGlyph: { transform: [{ translateX: 0.5 }, { translateY: 0.5 }] },
  toolbarPressed: { opacity: 0.72 },
  tabs: { position: 'absolute', left: 0, right: 0, zIndex: 4, flexDirection: 'row', paddingHorizontal: 16, height: topicBarHeight },
  tab: { flexShrink: 1, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingBottom: 4 },
  topicLabel: { textAlign: 'center', fontSize: 16, fontWeight: '500' },
  underline: { width: underlineWidth, height: 3, borderRadius: 1.5, position: 'absolute', left: 0, bottom: 5 },
  pager: { flex: 1, overflow: 'hidden' },
  pagerContent: { flexGrow: 1, alignItems: 'stretch' },
})
