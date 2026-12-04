import { useCallback, useEffect, useRef, useState } from 'react'
import { router, useLocalSearchParams, useNavigation } from 'expo-router'
import {
  Animated, Easing, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, findNodeHandle,
  useWindowDimensions, type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReduceMotion } from '../../components/AnchoredMenu'
import { useReportTabReady } from '../../components/DeferredTabPreload'
import { Feed } from '../../components/Feed'
import { GlassControlSurface, hasSoftScrollEdgeStyle, SystemHomeChannelLabel, SystemHomeScrollEdge } from '../../components/GlassControl'
import { ReedGlyph } from '../../components/ReedGlyph'
import { Avatar, Icon, Page, Text } from '../../components/ui'
import { isOfflineReadingSupported } from '../../learning/store'
import { useI18n } from '../../lib/i18n'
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
const lastPage = tabs.length - 1
const clampPage = (position: number) => Math.max(0, Math.min(lastPage, position))

export default function Home() {
  const { locale, t } = useI18n()
  const { homeTab } = useLocalSearchParams<{ homeTab?: string }>()
  const navigation = useNavigation<{ setParams: (params: { homeTab?: string }) => void }>()
  const requestedPage = tabs.findIndex(({ key }) => key === homeTab)
  const initialPage = Math.max(0, requestedPage)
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
  const [selected, setSelected] = useState(initialPage)
  const [pagerScrollHost, setPagerScrollHost] = useState<number | null>(null)
  const bindPager = useCallback((pager: ScrollView | null) => {
    setPagerScrollHost(findNodeHandle(pager))
  }, [])
  const [visited, setVisited] = useState(() => new Set([initialPage]))
  const [scrollToTop, setScrollToTop] = useState(0)
  const [tabPositions, setTabPositions] = useState([24, 82, 140])
  const reduceMotion = useReduceMotion()
  const [position] = useState(() => new Animated.Value(initialPage))
  const selectedRef = useRef(initialPage)
  const drag = useRef<{ start: number; origin: number; distance: number } | null>(null)
  const settings = useRef({ pageWidth, reduceMotion })
  settings.current = { pageWidth, reduceMotion }

  const visit = useCallback((...pages: number[]) => {
    setVisited((previous) => {
      const next = pages.filter((index) => index >= 0 && index < tabs.length && !previous.has(index))
      return next.length ? new Set([...previous, ...next]) : previous
    })
  }, [])

  const settle = useCallback((index: number) => {
    drag.current = null
    selectedRef.current = index
    visit(index)
    setSelected(index)
    if (settings.current.reduceMotion) {
      position.setValue(index)
      return
    }
    Animated.timing(position, {
      toValue: index, duration: 230, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    }).start()
  }, [position, visit])

  useEffect(() => {
    if (requestedPage < 0) return
    if (requestedPage !== selectedRef.current) settle(requestedPage)
    // Consume the request so reopening the same link can switch tabs again.
    navigation.setParams({ homeTab: undefined })
  }, [navigation, requestedPage, settle])

  function chooseTab(index: number) {
    if (index === selectedRef.current) {
      setScrollToTop((previous) => previous + 1)
      return
    }
    settle(index)
  }

  const [pan] = useState(() => PanResponder.create({
    // Native vertical lists keep their gestures until the motion is clearly horizontal.
    onMoveShouldSetPanResponderCapture: (_, { dx, dy, numberActiveTouches }) => {
      if (numberActiveTouches !== 1 || Math.abs(dx) < 7 || Math.abs(dx) <= Math.abs(dy) * 1.4) return false
      return dx < 0 ? selectedRef.current < lastPage : selectedRef.current > 0
    },
    onPanResponderGrant: () => {
      const start = selectedRef.current
      const gesture = { start, origin: start, distance: 0 }
      drag.current = gesture
      visit(start - 1, start + 1)
      position.stopAnimation((current) => {
        if (drag.current !== gesture) return
        gesture.origin = current
        position.setValue(clampPage(current - gesture.distance / settings.current.pageWidth))
      })
    },
    onPanResponderMove: (_, { dx }) => {
      const gesture = drag.current
      if (!gesture) return
      gesture.distance = dx
      position.setValue(clampPage(gesture.origin - dx / settings.current.pageWidth))
    },
    onPanResponderRelease: (_, { dx, vx }) => {
      const start = drag.current?.start
      if (start === undefined) return
      const distance = Math.abs(dx)
      const turnPage = distance >= settings.current.pageWidth * 0.26
        || (distance > 18 && Math.abs(vx) > 0.35 && Math.sign(dx) === Math.sign(vx))
      settle(turnPage ? clampPage(start - Math.sign(dx)) : start)
    },
    onPanResponderTerminate: () => settle(selectedRef.current),
  }))
  const underline = position.interpolate({
    inputRange: tabs.map((_, index) => index),
    outputRange: tabPositions,
    extrapolate: 'clamp',
  })
  const header = <>
    <View pointerEvents="box-none" accessibilityRole="tablist" style={[styles.tabs, { top: channelsTop, gap: topicGap }]}>
      {tabs.map(({ key, zh, en }, index) => <Pressable key={key} testID={`home-channel-${key}`}
        accessibilityRole="tab" accessibilityLabel={t(zh, en)}
        accessibilityState={{ selected: selected === index }}
        onLayout={({ nativeEvent: { layout } }) => {
          if (!layout.width) return
          const position = layout.x + (layout.width - underlineWidth) / 2
          setTabPositions((previous) => previous[index] === position ? previous
            : previous.map((value, current) => current === index ? position : value))
        }}
        onPress={() => chooseTab(index)} style={styles.tab}>
        <View pointerEvents="none">
          {/* React Native sizes the tab; UIKit sees the UILabel that determines the scroll-edge shape. */}
          <Text dynamicTypeRamp="headline" maxFontSizeMultiplier={1.4} numberOfLines={1}
            style={[styles.topicLabel, { color: ChannelLabel ? 'transparent' : selected === index ? p.foreground : p.secondary }]}>
            {t(zh, en)}</Text>
          {ChannelLabel && <ChannelLabel pointerEvents="none" style={StyleSheet.absoluteFillObject}
            title={t(zh, en)} ink={selected === index ? p.foreground : p.secondary} scalesText={allowTextScaling} />}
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
  const pages = <Animated.View style={[styles.pages, { width: pageWidth * tabs.length,
    transform: [{ translateX: position.interpolate({ inputRange: [0, lastPage], outputRange: [0, -lastPage * pageWidth] }) }] }]}>
    {tabs.map(({ key }, index) => <View key={key} style={{ width: pageWidth }}
      pointerEvents={selected === index ? 'auto' : 'none'} accessibilityElementsHidden={selected !== index}
      importantForAccessibility={selected === index ? 'auto' : 'no-hide-descendants'}>
      {visited.has(index) && (key === 'follow'
        ? <Following visible={selected === index} scrollToTop={scrollToTop} contentTopInset={feedTopInset} />
        : <Feed kind={key} visible={selected === index} scrollToTop={scrollToTop} contentTopInset={feedTopInset}
          onFirstReady={key === 'today' ? onTodayReady : undefined} />)}
    </View>)}
  </Animated.View>
  return <Page>
    <View style={styles.pager} {...pan.panHandlers}
      onLayout={({ nativeEvent: { layout } }) => {
        if (layout.width > 0) setPageWidth(layout.width)
      }}>
      {/* Keep the system edge on one stationary viewport while its feed pages move underneath. */}
      {HomeEdge ? <ScrollView ref={bindPager} horizontal style={styles.pager}
        contentContainerStyle={styles.pagerContent} scrollEnabled={false} scrollsToTop={false}
        showsHorizontalScrollIndicator={false} automaticallyAdjustsScrollIndicatorInsets={false}
        contentInsetAdjustmentBehavior="never">{pages}</ScrollView> : pages}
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
    {isOfflineReadingSupported && <Pressable accessibilityRole="button" accessibilityLabel={t('离线阅读', 'Offline reading')}
      testID="home-offline-reading" onPress={() => router.push('/reading')} style={styles.toolbarButton}>
      {({ pressed }) => <>
        {renderSurface(styles.roundSurface, pressed)}
        <View pointerEvents="none" style={pressed && styles.toolbarPressed}>
          <Icon name="book-outline" size={18} color={p.foreground} />
        </View>
      </>}
    </Pressable>}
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
  pagerContent: { flexGrow: 1 },
  pages: { flex: 1, flexDirection: 'row' },
})
