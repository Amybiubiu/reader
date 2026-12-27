import * as Clipboard from 'expo-clipboard'
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { AccessibilityInfo, ActivityIndicator, Alert, Animated, Easing, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, View, type GestureResponderEvent, type ViewProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import { message, webUrl } from '../lib/api'
import { articleBrowserLoad, browserDocumentUrl, initialBrowserLoad } from '../lib/article-browser'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import type { ArticlePageDrag } from '../lib/useArticleBrowserSheet'
import { browserLanguageName, browserTranslationLanguages, NativeBrowserTranslationView, supportsNativePageDrag, supportsNativePageFocus, useBrowserTranslation, type BrowserTranslationViewRef } from '../lib/useBrowserTranslation'
import { useReduceMotion } from './AnchoredMenu'
import { NativeMenuButton, hasNativeMenu, type NativeMenuAction } from './NativeMenuButton'
import { GlassControlSurface } from './GlassControl'
import { useNativeGlass } from '../lib/useNativeGlass'
import { ReedGlyph, type ReedGlyphName } from './ReedGlyph'
import { Text, openUrl } from './ui'

type ChromeMaterialVariant = 'lightControl' | 'darkControl' | 'lightBackdrop' | 'darkBackdrop'
const NativeChromeMaterial = Platform.OS === 'ios'
  && requireOptionalNativeModule<{ supportsBrowserChrome?: boolean }>('ReedProfileMaterial')?.supportsBrowserChrome
  ? requireNativeViewManager<ViewProps & { variant: ChromeMaterialVariant }>('ReedProfileMaterial') : null

// Canvas follows the document's own color-scheme. Author backgrounds take precedence.
const websiteCanvas = `(() => {
  if (!document.head || document.head.querySelector('style[data-reed-website-canvas]')) return;
  const style = document.createElement('style');
  style.dataset.reedWebsiteCanvas = '';
  const rule = ':where(body) { background-color: Canvas; }';
  style.textContent = typeof CSSLayerBlockRule === 'function' ? '@layer { ' + rule + ' }' : rule;
  document.head.prepend(style);
})(); true;`

type Props = {
  url: string
  sheetTop: number
  sheetTranslation?: Animated.Value | Animated.AnimatedInterpolation<number>
  collapsedTop?: number
  minimizedTop?: number
  visible?: boolean
  interactive?: boolean
  focusAllowed: boolean
  pageDragging?: boolean
  obscuredHeight?: number
  minimized: boolean
  translateToEnglish?: number
  onMenuChange: (menu: BrowserMenuControls) => void
  onClose: () => void
  onPageDrag: (sample: ArticlePageDrag) => void
  onViewPortion?: (portion: number) => void
}

type PageTouch = {
  x: number; y: number; movedAt: number; distance: number; velocity: number; dragging: boolean
}

export function OriginalArticleBrowser({
  url, sheetTop, sheetTranslation, collapsedTop, minimizedTop, visible = sheetTop > 0,
  interactive = visible, focusAllowed, pageDragging = false, obscuredHeight, minimized, translateToEnglish, onMenuChange, onClose, onPageDrag, onViewPortion,
}: Props) {
  const p = usePalette()
  const { locale, t } = useI18n()
  const reducedMotion = useReduceMotion()
  const { top } = useSafeAreaInsets()
  const browser = useRef<WebView>(null)
  const translationView = useRef<BrowserTranslationViewRef>(null)
  const [source, setSource] = useState(url)
  const [current, setCurrent] = useState(url)
  const [history, setHistory] = useState({ back: false, forward: false })
  const [menu, setMenu] = useState(false)
  const [selectingLanguage, setSelectingLanguage] = useState(false)
  const [feedback, setFeedback] = useState<{ id: number; message: string }>()
  const [load, dispatchLoad] = useReducer(articleBrowserLoad, initialBrowserLoad)
  const [webViewVersion, setWebViewVersion] = useState(0)
  const acceptsInput = visible && interactive
  const pageInteractive = acceptsInput || (visible && pageDragging)
  const tracksPageDrag = pageInteractive && !minimized
  const chromeInteractive = acceptsInput && !minimized
  const { translatedUrl, translating, language, toggleTranslation, translateTo, resetTranslation, onTranslationMessage } =
    useBrowserTranslation(browser, translationView, visible, showFeedback)
  const navigation = useRef(url)
  const handledTranslation = useRef<number | undefined>(undefined)
  const loadingDocument = useRef(browserDocumentUrl(url))
  const loading = useRef(true)
  const progressScale = useRef(new Animated.Value(initialBrowserLoad.progress)).current
  const progressOpacity = useRef(new Animated.Value(1)).current
  const fallbackTouch = useRef<PageTouch | null>(null)
  const pageHeight = useRef(0)
  const measurePage = focusAllowed && visible && load.phase === 'ready' && !!onViewPortion
  // A preloaded or single-screen document can become visible without a scroll event.
  useEffect(() => {
    if (!measurePage) return
    browser.current?.injectJavaScript(`(() => {
      const root = document.scrollingElement;
      if (!root || !root.scrollHeight) return;
      window.ReactNativeWebView.postMessage('reed-viewport:' + JSON.stringify([
        root.scrollTop / root.scrollHeight, innerHeight / root.scrollHeight
      ]));
    })(); true;`)
  }, [measurePage, current, obscuredHeight])
  const finishPageTouch = useCallback((phase: 'end' | 'cancel', time = 0) => {
    const touch = fallbackTouch.current
    fallbackTouch.current = null
    if (!touch?.dragging) return
    onPageDrag({ phase, distance: touch.distance, velocity: time - touch.movedAt <= 85 ? touch.velocity : 0 })
  }, [onPageDrag])
  const chromeAnimation = useMemo(() => {
    if (!sheetTranslation || collapsedTop == null || minimizedTop == null || collapsedTop <= 0 || minimizedTop <= collapsedTop) return null
    const firstVisible = Math.min(top + 54, collapsedTop / 2)
    const fullyVisible = Math.min(firstVisible + 42, collapsedTop * 0.85)
    return {
      opacity: sheetTranslation.interpolate({
        inputRange: [firstVisible, fullyVisible, collapsedTop, minimizedTop], outputRange: [0, 1, 1, 0], extrapolate: 'clamp',
      }),
      buttonScale: sheetTranslation.interpolate({ inputRange: [collapsedTop, minimizedTop], outputRange: [1, 0.8], extrapolate: 'clamp' }),
      urlScale: sheetTranslation.interpolate({ inputRange: [collapsedTop, minimizedTop], outputRange: [1, 0.75], extrapolate: 'clamp' }),
    }
  }, [collapsedTop, minimizedTop, sheetTranslation, top])
  const title = new URL(current).hostname.replace(/^www\./, '')
  const isTranslated = translatedUrl === browserDocumentUrl(current)
  // iOS can translate a matching interactive document while slow subresources are still loading.
  const canTranslate = load.phase === 'ready' || (!!NativeBrowserTranslationView && load.phase === 'loading'
    && loadingDocument.current === browserDocumentUrl(current))

  useEffect(() => {
    if (!translateToEnglish || handledTranslation.current === translateToEnglish
      || !acceptsInput || !canTranslate || translating) return
    handledTranslation.current = translateToEnglish
    void translateTo(browserDocumentUrl(navigation.current), 'en', false)
  }, [acceptsInput, canTranslate, translateTo, translateToEnglish, translating])

  const historyMenuHeight = (Number(history.back) + Number(history.forward)) * 44

  useEffect(() => {
    if (acceptsInput) return
    setMenu(false)
    setSelectingLanguage(false)
  }, [acceptsInput])
  useEffect(() => {
    if (focusAllowed || supportsNativePageFocus) return
    // The cached webpage can keep its own input focused after it stops receiving touches.
    browser.current?.injectJavaScript('document.activeElement?.blur(); window.getSelection()?.removeAllRanges(); true;')
  }, [focusAllowed])
  useEffect(() => { if (!tracksPageDrag) finishPageTouch('cancel') }, [finishPageTouch, tracksPageDrag])

  function startPageTouch({ nativeEvent }: GestureResponderEvent) {
    if (nativeEvent.touches.length !== 1) return finishPageTouch('cancel')
    fallbackTouch.current = { x: nativeEvent.pageX, y: nativeEvent.pageY, movedAt: nativeEvent.timestamp, distance: 0, velocity: 0, dragging: false }
  }

  function movePageTouch({ nativeEvent }: GestureResponderEvent) {
    const touch = fallbackTouch.current
    if (!touch) return
    if (nativeEvent.touches.length !== 1) return finishPageTouch('cancel')
    const distance = touch.y - nativeEvent.pageY
    if (!touch.dragging && Math.hypot(nativeEvent.pageX - touch.x, distance) < 7) return
    if (!touch.dragging && distance <= Math.abs(nativeEvent.pageX - touch.x) * 1.25) {
      fallbackTouch.current = null
      return
    }
    const elapsed = nativeEvent.timestamp - touch.movedAt
    if (elapsed > 0) touch.velocity = (distance - touch.distance) * 1000 / elapsed
    onPageDrag({ phase: touch.dragging ? 'move' : 'begin', distance, velocity: touch.velocity })
    touch.dragging = true
    touch.distance = distance
    touch.movedAt = nativeEvent.timestamp
  }

  useEffect(() => {
    const timing = (value: Animated.Value, toValue: number, duration: number) => Animated.timing(value, {
      toValue, duration: reducedMotion ? 0 : duration, useNativeDriver: Platform.OS !== 'web',
      isInteraction: false, easing: Easing.out(Easing.cubic),
    })
    if (load.phase === 'failed') {
      progressOpacity.setValue(0)
      return
    }
    const animation = load.phase === 'loading'
      ? timing(progressScale, load.progress, 160)
      : Animated.sequence([
        timing(progressScale, 1, 150),
        timing(progressOpacity, 0, 120),
      ])
    animation.start()
    return () => animation.stop()
  }, [load, progressOpacity, progressScale, reducedMotion])

  function updateNavigation(candidate: string) {
    const next = webUrl(candidate)
    if (!next || next === navigation.current) return
    const document = browserDocumentUrl(next)
    if (document !== browserDocumentUrl(navigation.current)) resetTranslation(document)
    navigation.current = next
    setCurrent(next)
  }

  function startLoad(document: string) {
    loadingDocument.current = document
    loading.current = true
    progressScale.setValue(initialBrowserLoad.progress)
    progressOpacity.setValue(1)
    dispatchLoad({ type: 'start' })
  }

  function failLoad(reason: 'network' | 'timeout' | 'process') {
    loading.current = false
    dispatchLoad({ type: 'fail', reason })
  }

  function reload() {
    startLoad(browserDocumentUrl(navigation.current))
    resetTranslation()
    if (load.phase === 'failed' && load.reason === 'process') {
      setSource(navigation.current)
      setHistory({ back: false, forward: false })
      setWebViewVersion((version) => version + 1)
      return
    }
    browser.current?.reload()
  }

  function openPage(value: string) {
    const next = webUrl(value)
    if (!next || next === navigation.current) return
    resetTranslation()
    if (next === source) {
      // A new source prop won't navigate when a popup opens the original request again.
      browser.current?.injectJavaScript(`window.location.assign(${JSON.stringify(next)}); true;`)
    } else setSource(next)
  }

  function navigateHistory(direction: 'back' | 'forward') {
    setMenu(false)
    resetTranslation()
    if (direction === 'back') browser.current?.goBack()
    else browser.current?.goForward()
  }

  function showFeedback(text: string) {
    setFeedback((previous) => ({ id: (previous?.id ?? 0) + 1, message: text }))
  }

  const closeMenu = useCallback(() => {
    setMenu(false)
    setSelectingLanguage(false)
  }, [])

  async function copyLink() {
    setMenu(false)
    try {
      if (!(await Clipboard.setStringAsync(current))) throw new Error(t('复制链接失败', 'Could not copy the link'))
      showFeedback(t('链接已复制', 'Link copied'))
    } catch (error) {
      Alert.alert(message(error, locale))
    }
  }

  const openMenu = useCallback(() => setMenu(true), [])
  // Keep the menu stable while load progress changes, and use the live browser when an action runs.
  const commands = useRef({ navigateHistory, translateTo, toggleTranslation, copyLink })
  commands.current = { navigateHistory, translateTo, toggleTranslation, copyLink }
  const translationDisabled = translating || !canTranslate
  const { actions, languageActions } = useMemo(() => {
    const languageActions = (Object.keys(browserTranslationLanguages) as (keyof typeof browserTranslationLanguages)[]).map((target) =>
      browserAction('languages', browserLanguageName(locale, target), () => {
        closeMenu()
        void commands.current.translateTo(browserDocumentUrl(navigation.current), target)
      }, { id: `target-${target}`, selected: language === target, disabled: translationDisabled }))
    const actions = [
      ...(history.back ? [browserAction('historyBack', t('上一网页', 'Back'), () => commands.current.navigateHistory('back'))] : []),
      ...(history.forward ? [browserAction('historyForward', t('下一网页', 'Forward'), () => commands.current.navigateHistory('forward'))] : []),
      browserAction(isTranslated ? 'restore' : 'translate', translating ? t('正在翻译…', 'Translating…')
        : isTranslated ? t('显示原文', 'Show Original')
          : t(`翻译为${browserLanguageName(locale, language)}`, `Translate to ${browserLanguageName(locale, language)}`), () => {
        closeMenu()
        void commands.current.toggleTranslation(browserDocumentUrl(navigation.current))
      }, { id: 'translate', disabled: translationDisabled }),
      ...(NativeBrowserTranslationView ? [browserAction('languages', t('翻译语言', 'Translation Language'), () => setSelectingLanguage(true),
        { id: 'translation-language', disabled: translationDisabled, children: languageActions })] : []),
      browserAction('browser', t('在浏览器中打开', 'Open in Browser'), () => {
        closeMenu()
        const url = navigation.current
        void Linking.openURL(url).catch(() => openUrl(url, locale))
      }),
      browserAction('copy', t('复制链接', 'Copy Link'), () => void commands.current.copyLink()),
    ]
    return { actions, languageActions }
  }, [closeMenu, history.back, history.forward, isTranslated, language, locale, t, translating, translationDisabled])

  useEffect(() => {
    if (visible) onMenuChange({ url, actions, openMenu, translating })
  }, [actions, onMenuChange, openMenu, translating, url, visible])

  const translatingLabel = t('正在翻译…', 'Translating…')
  const urlLabel = translating ? `${title}, ${translatingLabel}` : title
  const urlPill = (pressed: boolean) => <Animated.View style={[chromeSurfaceStyle(p), styles.urlPill,
    chromeAnimation && { transform: [{ scale: chromeAnimation.urlScale }] }]}>
    <ChromeMaterial dark={p.dark} />
    {translating && <TranslationSpinner />}
    <Text numberOfLines={1} ellipsizeMode={translating ? 'tail' : 'middle'} style={[styles.host, { color: p.foreground }, pressed && styles.pressed]}>
      {translating ? translatingLabel : title}
    </Text>
    <View style={[styles.moreGlyph, pressed && styles.pressed]}>
      <ReedGlyph name="more" size={16} color={p.foreground} />
    </View>
  </Animated.View>

  const webpage = <WebView key={webViewVersion} ref={browser} source={{ uri: source }} sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
    mediaPlaybackRequiresUserAction
    allowsBackForwardNavigationGestures={Platform.OS === 'ios' && pageInteractive}
    contentInset={obscuredHeight === undefined ? undefined : { bottom: obscuredHeight }}
    style={styles.fill}
    originWhitelist={['*']}
    onLayout={({ nativeEvent }) => { pageHeight.current = nativeEvent.layout.height }}
    onScroll={measurePage ? ({ nativeEvent: { contentOffset, layoutMeasurement, contentSize } }) => {
      if (contentSize.height > 0) onViewPortion?.((contentOffset.y + layoutMeasurement.height - (obscuredHeight ?? 0)) / contentSize.height)
    } : undefined}
    onMessage={(event) => {
      const { data } = event.nativeEvent
      if (!data.startsWith('reed-viewport:')) {
        if (Platform.OS !== 'ios') onTranslationMessage(event)
        return
      }
      if (!measurePage || data.length > 128 || !pageHeight.current) return
      try {
        const [offset, viewport] = JSON.parse(data.slice('reed-viewport:'.length))
        if (Number.isFinite(offset) && Number.isFinite(viewport)) {
          onViewPortion?.(offset + viewport * (1 - (obscuredHeight ?? 0) / pageHeight.current))
        }
      } catch { /* Ignore unrelated messages from external pages. */ }
    }}
    onShouldStartLoadWithRequest={({ url: candidate }) => !!webUrl(candidate)}
    onOpenWindow={({ nativeEvent: { targetUrl } }) => {
      if (acceptsInput) openPage(targetUrl)
    }}
    onNavigationStateChange={({ url: candidate, canGoBack, canGoForward }) => {
      setHistory((last) => last.back === canGoBack && last.forward === canGoForward ? last : { back: canGoBack, forward: canGoForward })
      const next = webUrl(candidate)
      if (next && (!loading.current || browserDocumentUrl(next) === loadingDocument.current)) updateNavigation(next)
    }}
    onLoadStart={({ nativeEvent }) => {
      const next = webUrl(nativeEvent.url)
      if (!next) return
      const document = browserDocumentUrl(next)
      if (next !== navigation.current && document === browserDocumentUrl(navigation.current)) return
      if (loading.current && document === loadingDocument.current) return
      resetTranslation()
      if (loading.current && nativeEvent.navigationType === 'other') {
        // A redirect continues the same visible progress sequence.
        loadingDocument.current = document
      } else startLoad(document)
    }}
    onLoadProgress={({ nativeEvent: { url: candidate, progress } }) => {
      const next = webUrl(candidate)
      if (loading.current && next && browserDocumentUrl(next) === loadingDocument.current) {
        dispatchLoad({ type: 'progress', progress })
      }
    }}
    onLoad={({ nativeEvent }) => {
      const next = webUrl(nativeEvent.url)
      if (!next) return
      const document = browserDocumentUrl(next)
      // WebKit can report the terminal URL of a redirect without another start event.
      if (document !== loadingDocument.current && (!loading.current || nativeEvent.loading)) return
      loadingDocument.current = document
      loading.current = false
      updateNavigation(next)
      browser.current?.injectJavaScript(websiteCanvas)
      dispatchLoad({ type: 'finish' })
    }}
    onError={(event) => {
      event.preventDefault()
      const { code, domain, url: candidate } = event.nativeEvent
      if (!loading.current || code === -999 || (domain === 'WebKitErrorDomain' && code === 102)) return
      const next = webUrl(candidate)
      // A failed provisional request can still report the last successfully committed URL.
      if (event.nativeEvent.loading && next && browserDocumentUrl(next) !== loadingDocument.current) return
      const timedOut = code === -1001 || (Platform.OS === 'android' && code === -8)
      failLoad(timedOut ? 'timeout' : 'network')
    }}
    onContentProcessDidTerminate={() => { resetTranslation(); failLoad('process') }}
    onRenderProcessGone={() => { resetTranslation(); failLoad('process') }}
    {...!supportsNativePageDrag && tracksPageDrag && {
      onTouchStart: startPageTouch, onTouchMove: movePageTouch,
      onTouchEnd: ({ nativeEvent }: GestureResponderEvent) => finishPageTouch('end', nativeEvent.timestamp),
      onTouchCancel: () => finishPageTouch('cancel'),
    }} />

  return <View style={[StyleSheet.absoluteFill, { paddingTop: top, backgroundColor: p.background }, !visible && styles.invisible]}
    accessibilityElementsHidden={!pageInteractive} importantForAccessibility={pageInteractive ? 'auto' : 'no-hide-descendants'}
    pointerEvents={pageInteractive ? 'auto' : 'none'}>
    <View style={styles.fill}>
      {visible && load.phase === 'failed' && <View style={[styles.loadFailure, { backgroundColor: p.raised, borderBottomColor: p.border }]}>
        <Text accessibilityRole="alert" style={[styles.loadMessage, { color: p.secondary }]}>
          {load.reason === 'timeout' ? t('连接超时，请检查您的网络或者代理', 'Connection timed out. Check your network or proxy.')
            : load.reason === 'process' ? t('网页已停止运行', 'The webpage stopped responding')
              : t('网页加载失败，请检查您的网络或者代理', 'Could not load the webpage. Check your network or proxy.')}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t('重试加载网页', 'Retry loading webpage')} onPress={reload}
          style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
          <Text style={{ color: p.link, fontSize: 14 }}>{t('重试', 'Try again')}</Text>
        </Pressable>
      </View>}
      {NativeBrowserTranslationView
        ? <NativeBrowserTranslationView ref={translationView} interfaceLanguage={locale} style={styles.fill}
          {...supportsNativePageFocus && { focusAllowed }}
          {...supportsNativePageDrag && { tracksPageDrag, onPageDrag: (event) => onPageDrag(event.nativeEvent) }}>
          {webpage}
        </NativeBrowserTranslationView>
        : webpage}
      {visible && <View pointerEvents="none" style={styles.loadProgress}
        accessible={load.phase === 'loading'} accessibilityRole="progressbar"
        accessibilityLabel={load.phase === 'loading' ? t('正在加载网页', 'Loading webpage') : undefined}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: p.link,
          opacity: progressOpacity, transform: [{ scaleX: progressScale }], transformOrigin: 'left center',
        }]} />
      </View>}
      {acceptsInput && feedback && <BrowserFeedback key={feedback.id} message={feedback.message} />}
    </View>
    {visible && (!minimized || (!interactive && !!chromeAnimation)) && <>
    {NativeChromeMaterial && <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.chromeBackdrop, sheetTranslation === undefined ? { top: sheetTop - 112 } : {
        top: -112, transform: [{ translateY: sheetTranslation }], opacity: chromeAnimation?.opacity,
      }]}>
      <NativeChromeMaterial variant={p.dark ? 'darkBackdrop' : 'lightBackdrop'} style={StyleSheet.absoluteFill} />
    </Animated.View>}
    <Animated.View pointerEvents={chromeInteractive ? 'box-none' : 'none'}
      accessibilityElementsHidden={!chromeInteractive} importantForAccessibility={chromeInteractive ? 'auto' : 'no-hide-descendants'}
      style={[styles.chrome, sheetTranslation === undefined ? { top: sheetTop - 54 } : {
        top: -54, transform: [{ translateY: sheetTranslation }], opacity: chromeAnimation?.opacity,
      }]}>
      <View style={[styles.side, styles.leading]} pointerEvents="box-none">
        <ChromeButton glyph="close" label={t('返回文章详情', 'Return to article details')} onPress={onClose} scale={chromeAnimation?.buttonScale} />
      </View>
      <NativeMenuButton label={urlLabel} testID="native-browser-menu" actions={actions}
        style={styles.pillTarget} fallback={<Pressable accessibilityRole="button" accessibilityLabel={urlLabel}
          accessibilityState={{ expanded: menu, busy: translating }} onPress={openMenu} style={styles.pillTarget}>
          {({ pressed }) => urlPill(pressed)}
        </Pressable>}>
        {urlPill(false)}
      </NativeMenuButton>
      <View style={styles.side} pointerEvents="box-none">
        <ChromeButton glyph="reload" label={t('重新加载网页', 'Reload webpage')} onPress={reload} scale={chromeAnimation?.buttonScale} />
      </View>
    </Animated.View></>}
    {(!hasNativeMenu || selectingLanguage) && <Modal visible={(menu || selectingLanguage) && acceptsInput} animationType="none" transparent
      onRequestClose={closeMenu}>
      <Pressable style={StyleSheet.absoluteFill} accessibilityLabel={t('关闭网页菜单', 'Close webpage menu')} onPress={closeMenu} />
      <View accessibilityViewIsModal style={[styles.menu, { top: Math.max(top, sheetTop - 195 - historyMenuHeight), backgroundColor: p.background },
        selectingLanguage && { top: Math.max(top, sheetTop - 345), maxHeight: 340 }]}>
        {selectingLanguage ? <ScrollView keyboardShouldPersistTaps="handled">
          {languageActions.map(({ glyph, label, run, disabled, selected }, index) => <MenuItem key={label} glyph={glyph} label={label}
            onPress={run} disabled={disabled} selected={selected} last={index === languageActions.length - 1} />)}
        </ScrollView> : actions.map(({ glyph, label, run, disabled }, index) => <MenuItem key={label} glyph={glyph} label={label}
          onPress={run} disabled={disabled} last={index === actions.length - 1} />)}
      </View>
    </Modal>}
  </View>
}

const browserMenuGlyphs = {
  translate: { glyph: 'globe', symbol: 'globe' },
  languages: { glyph: 'languages', symbol: 'character.bubble' },
  restore: { glyph: 'undo', symbol: 'arrow.uturn.backward' },
  historyBack: { glyph: 'back', symbol: 'chevron.left' },
  historyForward: { glyph: 'forward', symbol: 'chevron.right' },
  browser: { glyph: 'for-you', symbol: 'safari' },
  copy: { glyph: 'copy', symbol: 'doc.on.doc' },
} as const satisfies Record<string, { glyph: ReedGlyphName; symbol: string }>

type BrowserMenuAction = NativeMenuAction & { glyph: keyof typeof browserMenuGlyphs }

export type BrowserMenuControls = {
  url: string
  actions: readonly NativeMenuAction[]
  openMenu: () => void
  translating: boolean
}

function browserAction(glyph: BrowserMenuAction['glyph'], label: string, run: () => void,
  options?: Pick<NativeMenuAction, 'id' | 'disabled' | 'selected' | 'children'>): BrowserMenuAction {
  return { ...options, glyph, label, run, symbol: browserMenuGlyphs[glyph].symbol }
}

export function ImmersiveBrowserMenu({ controls }: { controls: BrowserMenuControls }) {
  const p = usePalette()
  const { t } = useI18n()
  const translatingLabel = t('正在翻译…', 'Translating…')
  const label = t('网页菜单', 'Webpage menu')
  const menuLabel = controls.translating ? `${label}, ${translatingLabel}` : label
  const content = <View style={[styles.immersiveMenu, controls.translating && { backgroundColor: p.raised }]}>
    <GlassControlSurface radius={17} />
    {controls.translating && <>
      <TranslationSpinner />
      <Text numberOfLines={1} style={[styles.host, { color: p.foreground }]}>{translatingLabel}</Text>
    </>}
    <View style={styles.immersiveMenuGlyph}><ReedGlyph name="more" size={24} color={p.foreground} /></View>
  </View>
  return <NativeMenuButton label={menuLabel} testID="native-immersive-browser-menu" actions={controls.actions}
    style={styles.immersiveMenuTarget} fallback={<Pressable accessibilityRole="button" accessibilityLabel={menuLabel}
      accessibilityState={{ busy: controls.translating }} testID="native-immersive-browser-menu" onPress={controls.openMenu}
      style={({ pressed }) => [styles.immersiveMenuTarget, pressed && styles.pressed]}>{content}</Pressable>}>
    {content}
  </NativeMenuButton>
}

function TranslationSpinner() {
  const p = usePalette()
  return <View style={styles.translationSpinner} accessible={false} accessibilityElementsHidden>
    <ActivityIndicator size="small" color={p.secondary} style={{ transform: [{ scale: 0.68 }] }} />
  </View>
}

function ChromeButton({ glyph, label, onPress, scale }: {
  glyph: 'close' | 'reload'; label: string; onPress: () => void; scale?: Animated.AnimatedInterpolation<number>
}) {
  const p = usePalette()
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.circleTarget}>
    {({ pressed }) => <Animated.View style={[chromeSurfaceStyle(p), styles.circle, scale && { transform: [{ scale }] }]}>
      <ChromeMaterial dark={p.dark} />
      <View style={pressed && styles.pressed}>
        <ReedGlyph name={glyph} size={21} color={p.foreground} />
      </View>
    </Animated.View>}
  </Pressable>
}

function chromeSurfaceStyle(p: ReturnType<typeof usePalette>) {
  return NativeChromeMaterial ? undefined : [styles.surface, { backgroundColor: p.raised, borderColor: p.border }]
}

function ChromeMaterial({ dark }: { dark: boolean }) {
  const glass = useNativeGlass()
  if (glass) return <GlassControlSurface radius={19} />
  return NativeChromeMaterial && <NativeChromeMaterial variant={dark ? 'darkControl' : 'lightControl'} pointerEvents="none"
    accessibilityElementsHidden style={StyleSheet.absoluteFill} />
}

function MenuItem({ glyph, label, onPress, disabled, last, selected }: {
  glyph: BrowserMenuAction['glyph']
  label: string; onPress: () => void; disabled?: boolean; last?: boolean; selected?: boolean
}) {
  const p = usePalette()
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [
      styles.menuItem,
      !last && { borderBottomColor: p.border, borderBottomWidth: StyleSheet.hairlineWidth },
      pressed && { backgroundColor: p.raised },
      disabled && styles.disabled,
    ]}>
    <Text style={styles.menuText}>{label}</Text>
    <ReedGlyph name={selected ? 'check' : browserMenuGlyphs[glyph].glyph} size={20}
      color={selected ? p.green : p.foreground} />
  </Pressable>
}

function BrowserFeedback({ message: text }: { message: string }) {
  const opacity = useRef(new Animated.Value(0)).current
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    let active = true
    let animation: Animated.CompositeAnimation | undefined
    void AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduced) => {
      if (!active) return
      const duration = reduced ? 0 : 300
      AccessibilityInfo.announceForAccessibility(text)
      animation = Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration, useNativeDriver: true }),
        Animated.delay(2000),
        Animated.timing(opacity, { toValue: 0, duration, useNativeDriver: true }),
      ])
      animation.start(({ finished }) => {
        if (active && finished) setVisible(false)
      })
    })
    return () => {
      active = false
      animation?.stop()
    }
  }, [opacity, text])

  if (!visible) return null

  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.toastPosition}>
    <Animated.View style={[styles.toast, { opacity }]}><Text style={styles.toastText}>{text}</Text></Animated.View>
  </View>
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  invisible: { opacity: 0 },
  loadProgress: { position: 'absolute', left: 0, right: 0, top: 0, height: 2 },
  loadFailure: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  loadMessage: { flex: 1, fontSize: 13, paddingVertical: 8 },
  retry: { minHeight: 44, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  translationSpinner: { width: 14, height: 16, alignItems: 'center', justifyContent: 'center' },
  immersiveMenuTarget: { minWidth: 44, maxWidth: '56%', flexShrink: 1, height: 42, alignItems: 'center', justifyContent: 'center' },
  immersiveMenu: { flexDirection: 'row', maxWidth: '100%', alignItems: 'center', paddingHorizontal: 6, height: 30, borderRadius: 15 },
  immersiveMenuGlyph: { width: 32, alignItems: 'center', justifyContent: 'center' },
  chromeBackdrop: { position: 'absolute', height: 132, left: 0, right: 0 },
  chrome: { position: 'absolute', left: 5, right: 5, height: 44,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  side: { width: 90, flexDirection: 'row', gap: 2, justifyContent: 'flex-end' },
  leading: { justifyContent: 'flex-start' },
  circleTarget: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pillTarget: { height: 44, maxWidth: 220, flexShrink: 1, justifyContent: 'center' },
  surface: {
    backgroundColor: '#fffffff2', borderRadius: 19, borderCurve: 'continuous',
    borderWidth: 0.5, borderColor: '#ffffff42',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.22, shadowRadius: 28 },
      default: { boxShadow: '0px 12px 28px #00000038' },
    }),
  },
  darkSurface: { backgroundColor: '#242424f5', borderColor: '#ffffff29', borderRadius: 19, borderCurve: 'continuous', borderWidth: 0.5,
    boxShadow: '0px 12px 28px #00000060' },
  circle: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  urlPill: { height: 38, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 14, paddingRight: 10 },
  moreGlyph: { width: 14, height: 14, justifyContent: 'center', alignItems: 'center', marginTop: 1,
    transform: [{ rotate: '90deg' }] },
  host: { color: '#000', flexShrink: 1, textAlign: 'center', fontSize: 13, fontWeight: '600' },
  pressed: { opacity: 0.55 },
  disabled: { opacity: 0.35 },
  menu: { position: 'absolute', width: 220, borderRadius: 12, alignSelf: 'center', overflow: 'hidden',
    boxShadow: '0px 4px 20px #0004' },
  menuItem: { paddingHorizontal: 16, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  menuText: { fontSize: 17, flex: 1 },
  toastPosition: { position: 'absolute', top: 8, left: 0, right: 0, alignItems: 'center' },
  toast: { paddingVertical: 7, paddingHorizontal: 12, maxWidth: '84%', borderRadius: 16, backgroundColor: '#000d' },
  toastText: { fontSize: 13, color: '#fff', textAlign: 'center' },
})
