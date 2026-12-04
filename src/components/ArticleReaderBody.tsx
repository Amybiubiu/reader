import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { Image } from 'expo-image'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { normalizeVocabularyWord, type PostWordHit } from '../learning/post-reading'
import { escapeArticleHtml, readerUrl } from '../lib/article-body'
import { articleWordWebScript } from '../lib/article-word-web-script'
import { useI18n } from '../lib/i18n'
import { chineseReadingSerifAsset, readingTextStyle, useReadingSerifFallback, type ReadingFontStyle } from '../lib/reading-preferences'
import { useReduceMotion } from './AnchoredMenu'
import { ArticleBodySkeleton } from './ArticleDetailState'
import { NativeArticleText, canRenderNativeArticleText } from './NativeArticleText'
import { Text } from './ui'

const likeAnimation = require('../../assets/reed/animations/article-like.webp')
const likeDuration = 1210
const nativeMeasurementTimeout = 1800
const webMeasurementTimeout = 6000
const noSavedWords: readonly string[] = []
const hanFontRanges = 'U+2E80-2FFF,U+3000-303F,U+3400-9FFF,U+F900-FAFF,U+FF01-FF60,U+FFE0-FFE6,U+20000-323AF'

type WebWordSelection = PostWordHit & { lineBottom: number }

let songtiData: string | undefined
let songtiLoading: Promise<string> | undefined

function loadSongti() {
  songtiLoading ??= Asset.fromModule(chineseReadingSerifAsset).downloadAsync()
    .then((asset) => asset.localUri ? new File(asset.localUri).base64() : '')
    .then((data) => { songtiData = data; return data })
    .catch(() => { songtiData = ''; return '' })
  return songtiLoading
}

function cssColor(value: string, fallback: string) {
  return /^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(value) || /^rgba?\([\d.%\s,]+\)$/.test(value) ? value : fallback
}

function webTypography(fontStyle: ReadingFontStyle, language: string | undefined, font: string | undefined) {
  const serif = fontStyle === 'serif'
  const light = fontStyle === 'sans-light'
  const region = /-(hk|mo)(-|$)/i.test(language ?? '') ? 'HK' : /-(hant|tw)(-|$)/i.test(language ?? '') ? 'TC' : 'SC'
  const face = (sources: string, weight: string) => `@font-face{font-family:ReaderHan;src:${sources};unicode-range:${hanFontRanges};font-weight:${weight};font-display:swap;}`
  let han = ''
  if (serif) {
    const songti = region === 'SC' ? 'SC' : 'TC'
    const fallback = font ? `,url(data:font/otf;base64,${font}) format('opentype')` : ''
    han = face(`local('STSongti-${songti}-Regular'),local('Songti ${songti}')${fallback}`, '400')
  } else if (Platform.OS === 'ios') {
    han = face(`local('PingFang${region}-Light')`, '300') + face(`local('PingFang${region}-Regular')`, '400')
      + face(`local('PingFang${region}-Medium')`, '500') + face(`local('PingFang${region}-Semibold')`, '600 900')
  }
  const family = serif ? "-apple-system-ui-serif,ui-serif,Georgia,'Times New Roman',serif"
    : "-apple-system,system-ui,BlinkMacSystemFont,sans-serif"
  return `${han}main{font-family:${han ? 'ReaderHan,' : ''}${family};font-weight:${light ? 300 : 400};}`
    + (light ? '@media (prefers-contrast:more){main{font-weight:400;}}' : '')
}

export function ArticleReaderBody({ text, richHtml, fallback, language, color, background, pageColor, elevatedColor, borderColor, secondaryColor, maxImageHeight, size, lineHeight, paragraphSpacing,
  readerFontStyle, onHeight, onLink, onImage, onDoubleTap, onLookupWord, savedWords = noSavedWords, wordAnchor, onWordAnchorOffset }: {
  text?: string
  richHtml?: string
  fallback?: ReactNode
  language?: string
  color: string
  background: string
  pageColor: string
  elevatedColor: string
  borderColor: string
  secondaryColor: string
  maxImageHeight: number
  size: number
  lineHeight: number
  paragraphSpacing: number
  readerFontStyle: ReadingFontStyle
  onHeight: (height: number) => void
  onLink?: (url: string) => void
  onImage?: (url: string) => void
  onDoubleTap: () => boolean
  onLookupWord?: (hit: PostWordHit) => void
  savedWords?: readonly string[]
  wordAnchor?: Pick<PostWordHit, 'word' | 'character'>
  onWordAnchorOffset?: (offsetY: number) => void
}) {
  const { t } = useI18n()
  const viewImage = t('查看图片', 'View image')
  const lookupTitle = t('查词', 'Look Up Word')
  const manageTitle = t('查看释义', 'View Definition')
  const lookupEnabled = !!onLookupWord
  const webview = useRef<WebView>(null)
  const nativeText = !richHtml && canRenderNativeArticleText(readerFontStyle, lookupEnabled || !!wordAnchor) ? text : undefined
  const containsHan = useMemo(() => /\p{Script=Han}/u.test(text ?? richHtml ?? ''), [richHtml, text])
  const needsNativeFont = !!nativeText && readerFontStyle === 'serif' && containsHan
  const nativeFont = useReadingSerifFallback(needsNativeFont)
  const waitingForNativeFont = needsNativeFont && nativeFont === undefined
  const needsWebFont = !nativeText && readerFontStyle === 'serif' && containsHan
  const [height, setHeight] = useState<number>()
  const [failed, setFailed] = useState(false)
  const [reaction, setReaction] = useState<{ x: number; y: number }>()
  const [selection, setSelection] = useState<WebWordSelection>()
  const selectionTitle = selection && savedWords.includes(normalizeVocabularyWord(selection.word)) ? manageTitle : lookupTitle
  const reducedMotion = useReduceMotion()
  useEffect(() => {
    if (reducedMotion) return
    void Asset.loadAsync(likeAnimation).catch(() => {})
  }, [reducedMotion])
  useEffect(() => {
    if (!reaction) return
    const timer = setTimeout(() => setReaction(undefined), likeDuration)
    return () => clearTimeout(timer)
  }, [reaction])
  const [font, setFont] = useState(songtiData)
  useEffect(() => {
    if (!needsWebFont) return
    if (songtiData !== undefined) {
      setFont(songtiData)
      return
    }
    let active = true
    const timer = setTimeout(() => { if (active) setFont('') }, webMeasurementTimeout)
    void loadSongti().then((data) => { if (active) setFont(data) }).finally(() => clearTimeout(timer))
    return () => { active = false; clearTimeout(timer) }
  }, [needsWebFont])
  const typography = useMemo(() => needsWebFont && font === undefined ? undefined : webTypography(readerFontStyle, language, font),
    [font, language, needsWebFont, readerFontStyle])
  const applyTypography = useCallback(() => {
    if (typography) webview.current?.injectJavaScript(`window.setReaderTypography?.(${JSON.stringify(typography)});true;`)
  }, [typography])
  const anchorWord = wordAnchor?.word
  const anchorCharacter = wordAnchor?.character
  const applyWordAnchor = useCallback(() => {
    const anchor = anchorWord && anchorCharacter !== undefined ? { word: anchorWord, character: anchorCharacter } : null
    webview.current?.injectJavaScript(`window.setReaderWordAnchor?.(${JSON.stringify(anchor)});true;`)
  }, [anchorCharacter, anchorWord])
  const applySavedWords = useCallback(() => {
    webview.current?.injectJavaScript(`window.setReaderSavedWords?.(${JSON.stringify(savedWords)});true;`)
  }, [savedWords])

  const paragraphs = useMemo(() => text?.replace(/\r\n?/g, '\n').trim().split(/\n{2,}/) ?? [], [text])
  const document = useMemo(() => {
    if (nativeText) return null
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
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http:; font-src data:; style-src 'nonce-reed-reader'; script-src 'nonce-reed-reader';">
<style nonce="reed-reader">
  html,body{margin:0;padding:0;overflow:hidden;background:transparent;}
  main{display:flow-root;font-size:${size}px;line-height:${lineHeight}px;line-break:strict;text-autospace:normal;
    overflow-wrap:anywhere;word-break:normal;-webkit-text-size-adjust:100%;color:${ink};}
  main:lang(en){hyphens:auto;}
  main{touch-action:manipulation;}
  ::highlight(reed-source-word){background-color:rgba(240,186,58,0.32);}
  ::highlight(reed-saved-word){background-color:rgba(240,186,58,0.36);}
  mark.reed-saved-word{background-color:rgba(240,186,58,0.36);color:inherit;}
  p{margin:0 0 ${paragraphSpacing}px;hanging-punctuation:allow-end last;}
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
  pre{margin:0 0 ${paragraphSpacing}px;padding:10px 12px;background:${elevated};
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
  let canReport = false;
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
  const ignore = (event) => !event.isPrimary || event.button !== 0
    || event.target.closest('a,img,button,[role="button"],.article-table,pre,code');
  const resetTap = () => { touch = undefined; firstTap = undefined; };
  main.addEventListener('pointerdown',(event) => {
    if (ignore(event)) { resetTap(); return; }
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
    const point = { x:event.clientX, y:event.clientY, at };
    if (firstTap && at-firstTap.at<=350 && Math.hypot(point.x-firstTap.x,point.y-firstTap.y)<=28) {
      firstTap = undefined;
      send('doubleTap',point);
    } else firstTap = point;
  },{passive:true});
  main.addEventListener('click',(event) => {
    const image = event.target.closest('img');
    const link = event.target.closest('a[href]');
    if (!image && !link) return;
    event.preventDefault();
    if (image) send('image',image.src);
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
  }, [nativeText, paragraphs, richHtml, language, size, lineHeight, color, pageColor, elevatedColor, borderColor, secondaryColor, maxImageHeight, paragraphSpacing, viewImage, lookupEnabled])
  useEffect(() => {
    if (document) applyTypography()
  }, [applyTypography, document])
  useEffect(() => {
    if (document) applyWordAnchor()
  }, [applyWordAnchor, document])
  useEffect(() => {
    if (document) applySavedWords()
  }, [applySavedWords, document])
  useEffect(() => { setSelection(undefined) }, [document])

  const ready = height != null && !failed
  useEffect(() => {
    if (ready || failed || waitingForNativeFont || (needsWebFont && font === undefined)) return
    const timer = setTimeout(() => setFailed(true), nativeText ? nativeMeasurementTimeout : webMeasurementTimeout)
    return () => clearTimeout(timer)
  }, [failed, font, nativeText, needsWebFont, ready, waitingForNativeFont])
  const reactAt = (point: { x: number; y: number }) => {
    if (onDoubleTap() && !reducedMotion) setReaction(point)
  }
  return <View style={{ backgroundColor: background }}
    onLayout={failed ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}>
    {!ready && !failed && <ArticleBodySkeleton />}
    {failed && (fallback ?? paragraphs.map((paragraph, index) => <Text key={index} selectable allowFontScaling={false} lineBreakStrategyIOS="standard"
      style={{ ...readingTextStyle(readerFontStyle, language, nativeFont), color, fontSize: size, lineHeight, marginTop: index ? paragraphSpacing : 0 }}>{paragraph}</Text>))}
    {!!nativeText && !failed && (!waitingForNativeFont || ready) && <View pointerEvents={ready ? 'auto' : 'none'} style={ready ? undefined : styles.measuring}
      accessibilityElementsHidden={!ready} importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}
      onLayout={ready ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}>
      <NativeArticleText text={nativeText} color={color} background={background} size={size} lineHeight={lineHeight}
        paragraphSpacing={paragraphSpacing} language={language} fontStyle={waitingForNativeFont ? 'sans' : readerFontStyle}
        chineseSerifLoaded={nativeFont === true}
        lookupTitle={lookupEnabled ? lookupTitle : undefined} manageWordTitle={manageTitle}
        savedWords={savedWords} wordAnchor={wordAnchor}
        onLookupWord={onLookupWord} onWordAnchorOffset={onWordAnchorOffset}
        onDoubleTap={reactAt} onHeight={(next) => {
          setHeight(next)
        }} />
    </View>}
    {document && !failed && <View pointerEvents={ready ? 'auto' : 'none'}
      accessibilityElementsHidden={!ready} importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}
      style={ready ? { height } : styles.measuring}
      onLayout={ready ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}>
      <WebView ref={webview} style={[styles.webView, { backgroundColor: background }]} source={document} scrollEnabled={false}
        showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}
        onError={() => setFailed(true)} onContentProcessDidTerminate={() => setFailed(true)}
        originWhitelist={['about:blank']} onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
        contentInsetAdjustmentBehavior="never" javaScriptEnabled onMessage={(event) => {
          try {
            const { kind, value } = JSON.parse(event.nativeEvent.data)
            if (kind === 'typographyReady') {
              applyTypography()
              applyWordAnchor()
              applySavedWords()
            } else if (kind === 'height' && typeof value === 'number' && Number.isFinite(value) && value > 1) {
              setHeight(Math.ceil(value))
            } else if (kind === 'wordAnchorOffset' && Number.isFinite(value) && value >= 0) {
              onWordAnchorOffset?.(value)
            } else if ((kind === 'wordSelection' || kind === 'lookupSavedWord') && onLookupWord) {
              const hit = value && typeof value.word === 'string' && value.word.length > 0 && value.word.length <= 80
                && Number.isSafeInteger(value.character) && value.character >= 0
                && Number.isFinite(value.offsetY) && value.offsetY >= 0
                && Number.isFinite(value.lineBottom) && value.lineBottom >= value.offsetY
                ? value : undefined
              if (kind === 'lookupSavedWord' && hit) {
                setSelection(undefined)
                onLookupWord(hit)
              } else setSelection(hit)
            } else if (kind === 'doubleTap' && value && Number.isFinite(value.x) && Number.isFinite(value.y)
              && value.x >= 0 && value.y >= 0 && value.y <= (height ?? 0)) {
              reactAt({ x: value.x, y: value.y })
            } else if (kind === 'image' || kind === 'link') {
              const url = readerUrl(value)
              if (url) (kind === 'image' ? onImage : onLink)?.(url)
            }
          } catch {}
        }} />
      {ready && height != null && selection && onLookupWord && <Pressable
        testID="article-lookup-word" accessibilityRole="button"
        accessibilityLabel={`${selectionTitle} ${selection.word}`}
        onPress={() => {
          const { word, character, offsetY } = selection
          setSelection(undefined)
          webview.current?.injectJavaScript('window.getSelection()?.removeAllRanges();true;')
          onLookupWord({ word, character, offsetY })
        }}
        style={({ pressed }) => [styles.lookup, {
          top: Math.max(0, Math.min(height - 44, selection.lineBottom + 6)),
          backgroundColor: elevatedColor, borderColor, opacity: pressed ? 0.75 : 1,
        }]}>
        <Text style={{ color, fontSize: 14, fontWeight: '600' }}>{selectionTitle}</Text>
      </Pressable>}
    </View>}
    {reaction && !reducedMotion && <View pointerEvents="none" accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants" style={[styles.reaction, { left: reaction.x - 75, top: reaction.y - 69 }]}>
      <Image source={likeAnimation} autoplay contentFit="fill" style={StyleSheet.absoluteFill} />
    </View>}
  </View>
}

const styles = StyleSheet.create({
  webView: { flex: 1 },
  reaction: { position: 'absolute', width: 150, height: 138, zIndex: 1 },
  measuring: { position: 'absolute', left: 0, right: 0, top: 0, height: 1, opacity: 0 },
  lookup: { position: 'absolute', right: 4, minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 12,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
})
