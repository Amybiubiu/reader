import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { Image } from 'expo-image'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { isVocabularySelection, savedVocabularyHighlight, vocabularyContextPadding, vocabularySelectionLimit, type PostWordHit } from '../learning/post-reading'
import { offlineImageUri } from '../learning/offline-media'
import { escapeArticleHtml, readerUrl } from '../lib/article-body'
import { articleWordWebScript } from '../lib/article-word-web-script'
import { useI18n } from '../lib/i18n'
import { chineseReadingSerifAsset, latinReadingSerifAsset, readingTextStyle, type ReadingFontStyle,
  type ReadingSerifFonts } from '../lib/reading-preferences'
import { useReduceMotion } from './AnchoredMenu'
import { ArticleBodySkeleton } from './ArticleDetailState'
import { NativeArticleSelectionMenu, NativeArticleText, canRenderNativeArticleText, supportsArticleWebSelectionMenu,
  supportsNativeRichText } from './NativeArticleText'
import { useReaderDocument } from './useReaderDocument'
import { Text } from './ui'
import type { ZoomImageFrame } from './ZoomImageViewer'

const likeAnimation = require('../../assets/reed/animations/article-like.webp')
const likeDuration = 1210
const nativeMeasurementTimeout = 1800
const webMeasurementTimeout = 6000
const noSavedWords: readonly string[] = []
const hanFontRanges = 'U+2E80-2FFF,U+3000-303F,U+3400-9FFF,U+F900-FAFF,U+FF01-FF60,U+FFE0-FFE6,U+20000-323AF'

const webFontData = new Map<number, string>()
const webFontLoads = new Map<number, Promise<string>>()

function loadWebFont(assetId: number) {
  const current = webFontLoads.get(assetId)
  if (current) return current
  const loading = Asset.fromModule(assetId).downloadAsync()
    .then((asset) => asset.localUri ? new File(asset.localUri).base64() : '')
    .catch(() => '')
    .then((data) => {
      webFontData.set(assetId, data)
      return data
    })
  webFontLoads.set(assetId, loading)
  return loading
}

function useWebFont(assetId: number, enabled: boolean) {
  const [data, setData] = useState(() => webFontData.get(assetId))
  useEffect(() => {
    if (!enabled) return
    const cached = webFontData.get(assetId)
    if (cached !== undefined) {
      setData(cached)
      return
    }
    let active = true
    const timer = setTimeout(() => { if (active) setData('') }, webMeasurementTimeout)
    void loadWebFont(assetId).then((font) => { if (active) setData(font) }).finally(() => clearTimeout(timer))
    return () => { active = false; clearTimeout(timer) }
  }, [assetId, enabled])
  return enabled ? data : ''
}

function cssColor(value: string, fallback: string) {
  return /^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(value) || /^rgba?\([\d.%\s,]+\)$/.test(value) ? value : fallback
}

function webTypography(fontStyle: ReadingFontStyle, language: string | undefined, hanFont: string, latinFont: string) {
  const serif = fontStyle === 'serif'
  const light = fontStyle === 'sans-light'
  const region = /-(hk|mo)(-|$)/i.test(language ?? '') ? 'HK' : /-(hant|tw)(-|$)/i.test(language ?? '') ? 'TC' : 'SC'
  const face = (sources: string, weight: string) => `@font-face{font-family:ReaderHan;src:${sources};unicode-range:${hanFontRanges};font-weight:${weight};font-display:swap;}`
  let han = ''
  if (serif) {
    // iOS 26 no longer ships Songti, and WebKit cannot see fonts the reader downloaded from
    // Settings, so the bundled serif is the only dependable source. Asking for a system Songti
    // here would quietly fall back to Heiti and break the serif design.
    if (hanFont) han = face(`url(data:font/otf;base64,${hanFont}) format('opentype')`, '400')
  } else if (Platform.OS === 'ios') {
    han = face(`local('PingFang${region}-Light')`, '300') + face(`local('PingFang${region}-Regular')`, '400')
      + face(`local('PingFang${region}-Medium')`, '500') + face(`local('PingFang${region}-Semibold')`, '600 900')
  }
  const latin = latinFont ? `@font-face{font-family:ReaderLatin;src:url(data:font/otf;base64,${latinFont}) format('opentype');font-display:swap;}` : ''
  const family = serif ? `${latin ? 'ReaderLatin,' : ''}Georgia,'Times New Roman',serif`
    : "-apple-system,system-ui,BlinkMacSystemFont,sans-serif"
  return `${han}${latin}main{font-family:${han ? 'ReaderHan,' : ''}${family};font-weight:${light ? 300 : 400};}`
    + (light ? '@media (prefers-contrast:more){main{font-weight:400;}}' : '')
}

export type WebVocabularySelection = { hit: PostWordHit; clear: () => void }

export function ArticleReaderBody({ text, richHtml, fallback, placeholder, language, color, background, pageColor, elevatedColor, borderColor, secondaryColor, contentWidth, maxImageHeight, size, lineHeight, paragraphSpacing,
  readerFontStyle, serifFonts, containsHan, onHeight, onLink, onImage, onDoubleTap, onVocabularyAction, onWebSelectionChange, savedWords = noSavedWords, wordAnchor, onWordAnchorOffset }: {
  text?: string
  richHtml?: string
  fallback?: ReactNode
  placeholder?: ReactNode
  language?: string
  color: string
  background: string
  pageColor: string
  elevatedColor: string
  borderColor: string
  secondaryColor: string
  contentWidth: number
  maxImageHeight: number
  size: number
  lineHeight: number
  paragraphSpacing: number
  readerFontStyle: ReadingFontStyle
  serifFonts: ReadingSerifFonts
  containsHan: boolean
  onHeight: (height: number) => void
  onLink?: (url: string) => void
  onImage?: (url: string, frame?: ZoomImageFrame) => void
  onDoubleTap: () => boolean
  onVocabularyAction?: (hit: PostWordHit) => void
  onWebSelectionChange?: (selection: WebVocabularySelection | undefined) => void
  savedWords?: readonly string[]
  wordAnchor?: Pick<PostWordHit, 'word' | 'character'>
  onWordAnchorOffset?: (offsetY: number) => void
}) {
  const { t } = useI18n()
  const viewImage = t('查看图片', 'View image')
  const lookupEnabled = !!onVocabularyAction
  const systemVocabularyMenu = lookupEnabled && supportsArticleWebSelectionMenu
  const vocabularyActionTitle = t('查询', 'Look Up')
  const webview = useRef<WebView>(null)
  const webviewContainer = useRef<View>(null)
  const nativeText = !richHtml && canRenderNativeArticleText(readerFontStyle, lookupEnabled || !!wordAnchor) ? text : undefined
  const nativeEligible = !nativeText && !!richHtml && supportsNativeRichText
    && canRenderNativeArticleText(readerFontStyle, lookupEnabled || !!wordAnchor)
  const imageSource = useCallback((src: string, original?: string) => offlineImageUri(original ?? src) ?? src, [])
  const rich = useReaderDocument(richHtml, { contentWidth, maxImageHeight },
    { enabled: nativeEligible, imageSource })
  const [nativeRichFailed, setNativeRichFailed] = useState(false)
  const unsupportedRich = nativeEligible && rich.empty
  const nativeRichJson = nativeEligible && !unsupportedRich && !nativeRichFailed && !rich.pending ? rich.json : undefined
  const waitingForRichDocument = nativeEligible && !unsupportedRich && !nativeRichFailed && rich.pending
  const webEnabled = !!richHtml && !nativeText && (!nativeEligible || unsupportedRich || nativeRichFailed)
  const serif = readerFontStyle === 'serif'
  const waitingForNativeFont = !!nativeText && serif && (serifFonts.latin === undefined || serifFonts.chinese === undefined)
  const needsWebSerif = webEnabled && serif
  const hanFont = useWebFont(chineseReadingSerifAsset, needsWebSerif && containsHan)
  const latinFont = useWebFont(latinReadingSerifAsset, needsWebSerif)
  const waitingForWebFont = webEnabled && (hanFont === undefined || latinFont === undefined)
  const [height, setHeight] = useState<number>()
  const [failed, setFailed] = useState(false)
  const [reaction, setReaction] = useState<{ x: number; y: number }>()
  const reducedMotion = useReduceMotion()
  useEffect(() => {
    setNativeRichFailed(false)
    setFailed(false)
    setHeight(undefined)
  }, [richHtml, text])
  useEffect(() => {
    if (nativeRichFailed) setHeight(undefined)
  }, [nativeRichFailed])
  useEffect(() => {
    if (reducedMotion) return
    void Asset.loadAsync(likeAnimation).catch(() => {})
  }, [reducedMotion])
  useEffect(() => {
    if (!reaction) return
    const timer = setTimeout(() => setReaction(undefined), likeDuration)
    return () => clearTimeout(timer)
  }, [reaction])
  const typography = useMemo(() => hanFont === undefined || latinFont === undefined ? undefined
    : webTypography(readerFontStyle, language, hanFont, latinFont), [hanFont, language, latinFont, readerFontStyle])
  const applyTypography = useCallback(() => {
    if (typography) webview.current?.injectJavaScript(`window.setReaderTypography?.(${JSON.stringify(typography)});true;`)
  }, [typography])
  const applySpacing = useCallback(() => {
    webview.current?.injectJavaScript(`window.setReaderSpacing?.(${JSON.stringify([lineHeight, paragraphSpacing])});true;`)
  }, [lineHeight, paragraphSpacing])

  const anchorWord = wordAnchor?.word
  const anchorCharacter = wordAnchor?.character
  const applyWordAnchor = useCallback(() => {
    const anchor = anchorWord && anchorCharacter !== undefined ? { word: anchorWord, character: anchorCharacter } : null
    webview.current?.injectJavaScript(`window.setReaderWordAnchor?.(${JSON.stringify(anchor)});true;`)
  }, [anchorCharacter, anchorWord])
  const applySavedWords = useCallback(() => {
    webview.current?.injectJavaScript(`window.setReaderSavedWords?.(${JSON.stringify(savedWords)});true;`)
  }, [savedWords])

  const clearWebSelection = useCallback(() => {
    webview.current?.injectJavaScript('window.getSelection()?.removeAllRanges();true;')
  }, [])
  useEffect(() => () => onWebSelectionChange?.(undefined), [onWebSelectionChange])

  const paragraphs = useMemo(() => text?.replace(/\r\n?/g, '\n').trim().split(/\n{2,}/) ?? [], [text])
  const document = useMemo(() => {
    if (nativeText || !webEnabled) return null
    const body = richHtml ?? paragraphs.map((paragraph) =>
      '<p>' + escapeArticleHtml(paragraph).replace(/\n/g, '<br>') + '</p>').join('')
    const lang = /^[a-z]{2,3}(?:-[a-z0-9]+)*$/i.test(language || '') ? language : 'zh-CN'
    const ink = cssColor(color, '#333')
    const page = cssColor(pageColor, '#fff')
    const elevated = cssColor(elevatedColor, '#f7f7f7')
    const border = cssColor(borderColor, '#ddd')
    const secondary = cssColor(secondaryColor, '#777')
    const captionSize = size * (13 / 16)
    return { html: `<!doctype html><html lang="${lang}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=contain">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; font-src data:; style-src 'nonce-reed-reader'; script-src 'nonce-reed-reader';">
<style nonce="reed-reader">
  html,body{margin:0;padding:0;overflow:hidden;background:transparent;}
  main{display:flow-root;font-size:${size}px;line-height:var(--reader-line-height,1.72);line-break:strict;text-autospace:normal;
    overflow-wrap:anywhere;word-break:normal;-webkit-text-size-adjust:100%;color:${ink};}
  main:lang(en){hyphens:auto;}
  main{touch-action:manipulation;}
  mark.reed-saved-word{color:inherit;border-radius:4px;background-color:${savedVocabularyHighlight};
    -webkit-box-decoration-break:clone;box-decoration-break:clone;${lookupEnabled ? 'cursor:pointer;' : ''}}
  p{margin:0 0 var(--reader-paragraph-spacing,20px);hanging-punctuation:allow-end last;}
  main > :last-child,blockquote > :last-child,li > :last-child,figure > :last-child{margin-bottom:0;}
  main > :first-child{margin-top:0;}
  a{color:inherit;text-decoration:underline;text-underline-offset:.13em;}
  strong,b{font-weight:600;}
  h1,h2,h3,h4,h5,h6{margin:1.45em 0 .6em;font-weight:600;line-height:1.4;text-wrap:pretty;}
  h1,h2{font-size:1.1875em;margin:28px 0 12px;}
  h3,h4,h5,h6{font-size:1.0625em;font-weight:500;line-height:1.45;margin:22px 0 10px;}
  blockquote{position:relative;margin:16px 0;padding:0 14px;border-radius:0 8px 8px 0;
    background:${page};color:color-mix(in srgb,${ink} 88%,${page});}
  blockquote::before{content:'';position:absolute;left:0;top:4px;bottom:4px;width:2px;
    background:color-mix(in srgb,currentColor 20%,transparent);}
  ol,ul{margin:0 0 1.2em;padding-left:1.4em;}
  ul{list-style:disc outside;}
  ul>li::marker{font-size:.72em;}
  ul ul{list-style-type:circle;}
  li+li,li>ol,li>ul{margin-top:.35em;}
  code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:400;}
  code{font-size:.92em;}
  pre{margin:0 0 var(--reader-paragraph-spacing,20px);padding:10px 12px;background:${elevated};
    border-radius:8px;line-height:1.58;white-space:pre-wrap;overflow-wrap:anywhere;}
  pre code{white-space:inherit;}
  .article-table-block{margin:16px 0;}
  .article-table-title{margin-bottom:6px;font-size:${captionSize}px;line-height:1.5;color:${secondary};}
  .article-table{width:100%;overflow-x:auto;overscroll-behavior-x:contain;}
  .article-table::-webkit-scrollbar{display:none;}
  .article-table-block{position:relative;}
  .article-table-block[data-more-left] .article-table,
  .article-table-block[data-more-right] .article-table{mask-image:linear-gradient(to right,var(--start-edge,black),black 10px,black calc(100% - 10px),var(--end-edge,black));}
  .article-table-block[data-more-left] .article-table{--start-edge:transparent;}
  .article-table-block[data-more-right] .article-table{--end-edge:transparent;}
  table{width:max-content;min-width:100%;font-size:${captionSize}px;line-height:1.5;border-collapse:collapse;}
  th,td{max-width:60vw;vertical-align:top;padding:8px 12px;border:1px solid ${border};text-align:start;}
  th{background:${elevated};font-weight:600;white-space:nowrap;}
  figure{margin:12px 0;}
  img{display:block;max-width:100%;height:auto;max-height:${maxImageHeight}px;object-fit:contain;margin-inline:auto;border-radius:8px;}
  caption,figcaption{font-size:${captionSize}px;line-height:1.5;text-align:center;color:${secondary};font-weight:400;}
  figcaption{margin-top:6px;}
  hr{border:0;border-top:1px solid ${border};margin:1.3em 0;}
</style>
<style nonce="reed-reader" id="reed-typography"></style>
<main>${body}</main>
<script nonce="reed-reader">
  const main = document.querySelector('main');
  const send = (kind, value) => window.ReactNativeWebView?.postMessage(JSON.stringify({kind,value}));
  const lookupEnabled = ${lookupEnabled};
  const systemVocabularyMenu = ${systemVocabularyMenu};
  let canReport = false;
  const vocabularySelectionLimit = ${vocabularySelectionLimit};
  const vocabularyContextPadding = ${vocabularyContextPadding};
  ${articleWordWebScript}
  const reportHeight = () => {
    if (!canReport) return;
    send('height', Math.max(main.scrollHeight, main.getBoundingClientRect().height));
    reportWordAnchor();
  };
  new ResizeObserver(reportHeight).observe(main);
  addEventListener('load',reportHeight);
  let fontVersion = 0;
  window.setReaderTypography = (css) => {
    const style = document.getElementById('reed-typography');
    if (css === style.textContent) return;
    const version = ++fontVersion;
    canReport = false;
    style.textContent = css;
    main.getBoundingClientRect();
    document.fonts.ready.then(() => {
      if (version !== fontVersion) return;
      canReport = true;
      reportHeight();
    });
  };
  window.setReaderSpacing = ([lineHeight, paragraphSpacing]) => {
    main.style.setProperty('--reader-line-height',lineHeight+'px');
    main.style.setProperty('--reader-paragraph-spacing',paragraphSpacing+'px');
  };
  send('typographyReady',null);
  main.querySelectorAll('.article-table').forEach((table) => {
    const updateEdges = () => {
      table.parentElement.toggleAttribute('data-more-left', table.scrollLeft > 1);
      table.parentElement.toggleAttribute('data-more-right', table.scrollLeft + table.clientWidth < table.scrollWidth - 1);
    };
    table.addEventListener('scroll', updateEdges, {passive:true});
    const observer = new ResizeObserver(updateEdges);
    observer.observe(table);
    observer.observe(table.firstElementChild);
  });
  let touch, firstTap;
  const nonReactionText = '.article-table,pre,code';
  const ignore = (event) => !event.isPrimary || event.button !== 0
    || event.target.closest('a,img,button,[role="button"]');
  const resetTap = () => { touch = undefined; firstTap = undefined; };
  main.addEventListener('pointerdown',(event) => {
    if (ignore(event) || (event.target.closest(nonReactionText) &&
      !(lookupEnabled && event.target.closest('mark.reed-saved-word')))) { resetTap(); return; }
    touch = { id:event.pointerId, x:event.clientX, y:event.clientY, at:performance.now() };
  },{passive:true});
  main.addEventListener('pointermove',(event) => {
    if (touch?.id === event.pointerId && Math.hypot(event.clientX-touch.x,event.clientY-touch.y)>10) resetTap();
  },{passive:true});
  main.addEventListener('pointercancel',resetTap,{passive:true});
  main.addEventListener('pointerup',(event) => {
    const start = touch;
    touch = undefined;
    const at = performance.now();
    if (ignore(event) || start?.id !== event.pointerId || at-start.at > 250
      || Math.hypot(event.clientX-start.x,event.clientY-start.y)>10 || getSelection()?.isCollapsed===false) {
      resetTap();
      return;
    }
    if ((lookupEnabled && lookupSavedMark(event.target)) || event.target.closest(nonReactionText)) {
      resetTap();
      return;
    }
    const point = { x:event.clientX, y:event.clientY, at };
    if (firstTap && at-firstTap.at<=350 && Math.hypot(point.x-firstTap.x,point.y-firstTap.y)<=28) {
      firstTap = undefined;
      send('doubleTap',point);
    } else firstTap = point;
  },{passive:true});
  main.addEventListener('click',(event) => {
    if (getSelection()?.isCollapsed === false) return;
    const image = event.target.closest('img');
    const link = event.target.closest('a[href]');
    if (!image && !link) return;
    event.preventDefault();
    if (image) {
      const rect = image.getBoundingClientRect();
      send('image',{url:image.dataset.offlineSrc || image.src,rect:{x:rect.x,y:rect.y,width:rect.width,height:rect.height}});
    }
    else send('link',link.href);
  });
  main.querySelectorAll('img').forEach((image) => {
    image.setAttribute('role','button');
    image.setAttribute('tabindex','0');
    image.setAttribute('aria-label',${JSON.stringify(viewImage)}+(image.alt ? ' '+image.alt : ''));
    image.addEventListener('keydown',(event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); image.click(); }
    });
  });
</script></html>` }
  }, [nativeText, webEnabled, paragraphs, richHtml, language, size, color, pageColor, elevatedColor, borderColor, secondaryColor, maxImageHeight, viewImage,
    lookupEnabled, systemVocabularyMenu])
  useEffect(() => {
    if (document) applyTypography()
  }, [applyTypography, document])
  useEffect(() => {
    if (document) applySpacing()
  }, [applySpacing, document])
  useEffect(() => {
    if (document) applyWordAnchor()
  }, [applyWordAnchor, document])
  useEffect(() => {
    if (document) applySavedWords()
  }, [applySavedWords, document])

  const ready = height != null && !failed
  const nativeMeasuring = !!nativeText || !!nativeRichJson
  useEffect(() => {
    if (ready || failed || waitingForNativeFont || waitingForWebFont || waitingForRichDocument) return
    const timer = setTimeout(() => {
      if (nativeRichJson) setNativeRichFailed(true)
      else setFailed(true)
    }, nativeMeasuring ? nativeMeasurementTimeout : webMeasurementTimeout)
    return () => clearTimeout(timer)
  }, [failed, nativeMeasuring, nativeRichJson, nativeText, ready, waitingForNativeFont, waitingForRichDocument,
    waitingForWebFont])
  const reactAt = (point: { x: number; y: number }) => {
    if (onDoubleTap() && !reducedMotion) setReaction(point)
  }
  const ReaderView = lookupEnabled && NativeArticleSelectionMenu ? NativeArticleSelectionMenu : View
  return <ReaderView style={{ backgroundColor: background }}
    onLayout={failed ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}>
    {!ready && !failed && (placeholder ?? <ArticleBodySkeleton />)}
    {failed && (fallback ?? paragraphs.map((paragraph, index) => <Text key={index} selectable allowFontScaling={false} lineBreakStrategyIOS="standard"
      style={{ ...readingTextStyle(readerFontStyle, language, serifFonts), color, fontSize: size, lineHeight, marginTop: index ? paragraphSpacing : 0 }}>{paragraph}</Text>))}
    {!!nativeText && !failed && (!waitingForNativeFont || ready) && <View pointerEvents={ready ? 'auto' : 'none'} style={ready ? undefined : styles.measuring}
      accessibilityElementsHidden={!ready} importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}
      onLayout={ready ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}>
      <NativeArticleText text={nativeText} color={color} background={background} size={size} lineHeight={lineHeight}
        paragraphSpacing={paragraphSpacing} language={language} fontStyle={waitingForNativeFont ? 'sans' : readerFontStyle}
        latinSerifLoaded={serifFonts.latin === true} chineseSerifLoaded={serifFonts.chinese === true}
        savedWords={savedWords} wordAnchor={wordAnchor}
        addVocabularyTitle={lookupEnabled ? vocabularyActionTitle : undefined}
        onVocabularyAction={onVocabularyAction} onWordAnchorOffset={onWordAnchorOffset}
        onDoubleTap={reactAt} onHeight={(next) => {
          setHeight(next)
        }} />
    </View>}
    {!!nativeRichJson && !nativeRichFailed && <View pointerEvents={ready ? 'auto' : 'none'}
      accessibilityElementsHidden={!ready} importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}
      onLayout={ready ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}>
      <NativeArticleText richText={nativeRichJson} color={color} background={background} pageColor={pageColor}
        elevatedColor={elevatedColor} borderColor={borderColor} secondaryColor={secondaryColor}
        contentWidth={contentWidth} maxImageHeight={maxImageHeight}
        size={size} lineHeight={lineHeight} paragraphSpacing={paragraphSpacing} language={language}
        fontStyle={readerFontStyle} latinSerifLoaded={serifFonts.latin === true}
        chineseSerifLoaded={serifFonts.chinese === true} savedWords={savedWords} wordAnchor={wordAnchor}
        addVocabularyTitle={lookupEnabled ? vocabularyActionTitle : undefined}
        onVocabularyAction={onVocabularyAction} onWordAnchorOffset={onWordAnchorOffset}
        onLink={onLink} onImage={onImage} onDoubleTap={reactAt} onHeight={(next) => setHeight(next)}
        onRichTextError={() => setNativeRichFailed(true)} />
    </View>}
    {document && !failed && <View ref={webviewContainer} pointerEvents={ready ? 'auto' : 'none'}
      accessibilityElementsHidden={!ready} importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}
      style={ready ? { height } : styles.measuring}
      onLayout={ready ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}>
      <WebView ref={webview} style={[styles.webView, { backgroundColor: background }]} source={document} scrollEnabled={false}
        menuItems={systemVocabularyMenu ? [{ key: 'reed-vocabulary-lookup', label: vocabularyActionTitle }] : undefined}
        showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}
        onError={() => setFailed(true)} onContentProcessDidTerminate={() => setFailed(true)}
        originWhitelist={['about:blank']} onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
        contentInsetAdjustmentBehavior="never" javaScriptEnabled onMessage={(event) => {
          try {
            const { kind, value } = JSON.parse(event.nativeEvent.data)
            if (kind === 'typographyReady') {
              applySpacing()
              applyTypography()
              applyWordAnchor()
              applySavedWords()
            } else if (kind === 'height' && typeof value === 'number' && Number.isFinite(value) && value > 1) {
              setHeight(Math.ceil(value))
            } else if (kind === 'wordAnchorOffset' && Number.isFinite(value) && value >= 0) {
              onWordAnchorOffset?.(value)
            } else if (kind === 'vocabularySelection' || kind === 'vocabularyLookup') {
              const hit = typeof value?.word === 'string' && isVocabularySelection(value.word)
                && Number.isSafeInteger(value.character) && value.character >= 0
                && Number.isFinite(value.offsetY) && value.offsetY >= 0 ? value as PostWordHit : undefined
              const context = hit?.context
              if (context && (typeof context.text !== 'string' || context.text.length > vocabularySelectionLimit + 2 * vocabularyContextPadding
                || !Number.isSafeInteger(context.character) || context.character < 0 || context.character > hit.character)) return
              if (kind === 'vocabularyLookup') {
                if (hit) onVocabularyAction?.(hit)
              } else if (!systemVocabularyMenu) {
                onWebSelectionChange?.(hit && { hit, clear: clearWebSelection })
              }
            } else if (kind === 'doubleTap' && value && Number.isFinite(value.x) && Number.isFinite(value.y)
              && value.x >= 0 && value.y >= 0 && value.y <= (height ?? 0)) {
              reactAt({ x: value.x, y: value.y })
            } else if (kind === 'image' || kind === 'link') {
              const source = kind === 'image' && value && typeof value === 'object' ? value.url : value
              const url = readerUrl(source)
              if (url && kind === 'image' && value && typeof value === 'object' && value.rect
                && Number.isFinite(value.rect.x) && Number.isFinite(value.rect.y)
                && Number.isFinite(value.rect.width) && value.rect.width > 0
                && Number.isFinite(value.rect.height) && value.rect.height > 0) {
                webviewContainer.current?.measureInWindow((x, y, _width, _height) => onImage?.(url, {
                  x: x + value.rect.x, y: y + value.rect.y, width: value.rect.width, height: value.rect.height,
                }))
              } else if (url) (kind === 'image' ? onImage : onLink)?.(url)
            }
          } catch {}
        }} />
    </View>}
    {reaction && !reducedMotion && <View pointerEvents="none" accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants" style={[styles.reaction, { left: reaction.x - 75, top: reaction.y - 69 }]}>
      <Image source={likeAnimation} autoplay contentFit="fill" style={StyleSheet.absoluteFill} />
    </View>}
  </ReaderView>
}

const styles = StyleSheet.create({
  webView: { flex: 1 },
  reaction: { position: 'absolute', width: 150, height: 138, zIndex: 1 },
  measuring: { position: 'absolute', left: 0, right: 0, top: 0, height: 1, opacity: 0 },
})
