import AsyncStorage from '@react-native-async-storage/async-storage'
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core'
import { useEffect, useRef, useState, type Ref, type RefObject } from 'react'
import { Platform, type NativeSyntheticEvent, type ViewProps } from 'react-native'
import type { WebView, WebViewMessageEvent } from 'react-native-webview'
import { ApiError, api, webUrl } from './api'
import { browserDocumentUrl } from './article-browser'
import { translate, useI18n } from './i18n'
import { alignPageTranslation, pageTranslationScript, type TranslationBlock } from './inlinePageTranslation'
import { useReadingPreferences, type WebTranslationDisplay } from './reading-preferences'
import type { ArticlePageDrag } from './useArticleBrowserSheet'

export type BrowserTranslationViewRef = {
  translate: (url: string, targetLanguage: TranslationLanguage) => Promise<void>
  translateWithDisplay?: (url: string, targetLanguage: TranslationLanguage, display: WebTranslationDisplay) => Promise<void>
  restore: (url: string) => Promise<void>
  reset: () => Promise<void>
}

export const browserTranslationLanguages = {
  'zh-CN': ['简体中文', 'Simplified Chinese'], 'zh-TW': ['繁體中文', 'Traditional Chinese'],
  en: ['英语', 'English'], ja: ['日语', 'Japanese'], ko: ['韩语', 'Korean'], fr: ['法语', 'French'],
  de: ['德语', 'German'], es: ['西班牙语', 'Spanish'], pt: ['葡萄牙语', 'Portuguese'],
  it: ['意大利语', 'Italian'], ru: ['俄语', 'Russian'], ar: ['阿拉伯语', 'Arabic'],
} as const
type TranslationLanguage = keyof typeof browserTranslationLanguages
type BrowserLocale = 'en' | 'zh-CN'
const languageKey = 'browser_translation_language'
let languagePreference: Promise<TranslationLanguage | undefined> | undefined

const nativeBrowserTranslation = Platform.OS === 'ios'
  ? requireOptionalNativeModule<{ supportsPageDrag?: boolean; supportsPageFocus?: boolean; supportsTranslationDisplay?: boolean }>('ReedBrowserTranslation')
  : null
export const supportsNativePageDrag = nativeBrowserTranslation?.supportsPageDrag === true
export const supportsNativePageFocus = nativeBrowserTranslation?.supportsPageFocus === true
export const NativeBrowserTranslationView = nativeBrowserTranslation
  ? requireNativeViewManager<ViewProps & { ref: Ref<BrowserTranslationViewRef>; interfaceLanguage: BrowserLocale;
    focusAllowed?: boolean; tracksPageDrag?: boolean; onPageDrag?: (event: NativeSyntheticEvent<ArticlePageDrag>) => void }>('ReedBrowserTranslation')
  : null

export function browserLanguageName(locale: BrowserLocale, language: TranslationLanguage) {
  const [chinese, english] = browserTranslationLanguages[language]
  return translate(locale, chinese, english)
}

type PageRequest = { id: number; url: string; finish: (applied: boolean) => void }

export function useBrowserTranslation(browser: RefObject<WebView | null>, native: RefObject<BrowserTranslationViewRef | null>,
  visible: boolean, showFeedback: (message: string) => void) {
  const { locale, t } = useI18n()
  const { preferences: { translationDisplay } } = useReadingPreferences()
  const defaultLanguage: TranslationLanguage = NativeBrowserTranslationView && locale === 'en' ? 'en' : 'zh-CN'
  const [translation, setTranslation] = useState<{ url: string; language: TranslationLanguage }>()
  const [language, setLanguage] = useState<TranslationLanguage>(defaultLanguage)
  const [translating, setTranslating] = useState(false)
  const pending = useRef<{ controller: AbortController; url: string } | null>(null)
  const nativeReset = useRef<Promise<void> | null>(null)
  const waitingForPage = useRef<PageRequest | null>(null)
  const modifiedPage = useRef<number | null>(null)
  const sequence = useRef(0)
  const currentVisibility = useRef(visible)
  currentVisibility.current = visible

  useEffect(() => () => { pending.current?.controller.abort() }, [])
  useEffect(() => {
    if (!NativeBrowserTranslationView) return
    let active = true
    const remembered = languagePreference ??= AsyncStorage.getItem(languageKey).then((value) =>
      value && Object.hasOwn(browserTranslationLanguages, value) ? value as TranslationLanguage : undefined,
    ).catch(() => undefined)
    void remembered.then((value) => {
      if (active && languagePreference === remembered) setLanguage(value ?? defaultLanguage)
    })
    return () => { active = false }
  }, [defaultLanguage])

  function restoreInlinePage() {
    const id = modifiedPage.current
    if (id === null) return
    modifiedPage.current = null
    try { browser.current?.injectJavaScript(pageTranslationScript(id)) }
    catch { /* A terminated web process has already discarded its document. */ }
  }

  function resetTranslation(arrivingUrl?: string) {
    if (arrivingUrl && pending.current?.url === arrivingUrl) return
    pending.current?.controller.abort()
    pending.current = null
    const reset = native.current?.reset().catch(() => {})
    if (reset) {
      nativeReset.current = reset
      void reset.then(() => {
        if (nativeReset.current === reset) nativeReset.current = null
      })
    }
    restoreInlinePage()
    setTranslating(false)
    setTranslation(undefined)
  }

  function applyInlineTranslation(url: string, blocks: TranslationBlock[], display: WebTranslationDisplay, signal: AbortSignal) {
    const webView = browser.current
    if (!webView || signal.aborted) return Promise.resolve(false)
    const id = ++sequence.current
    modifiedPage.current = id
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => finish(false), 1800)
      const abort = () => finish(false)
      function finish(applied: boolean) {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        if (waitingForPage.current?.id === id) waitingForPage.current = null
        if (!applied && modifiedPage.current === id) restoreInlinePage()
        resolve(applied)
      }
      waitingForPage.current = { id, url, finish }
      signal.addEventListener('abort', abort, { once: true })
      try { webView.injectJavaScript(pageTranslationScript(id, url, blocks, display)) } catch { finish(false) }
    })
  }

  function onTranslationMessage({ nativeEvent }: WebViewMessageEvent) {
    const request = waitingForPage.current
    if (!request || nativeEvent.data.length > 256) return
    const url = webUrl(nativeEvent.url)
    if (!url || browserDocumentUrl(url) !== request.url) return
    try {
      const reply = JSON.parse(nativeEvent.data)
      if (reply?.type === 'reed-page-translation' && reply.id === request.id && typeof reply.applied === 'boolean') {
        request.finish(reply.applied)
      }
    } catch { /* External pages can send unrelated messages. */ }
  }

  function toggleTranslation(url: string) {
    return changeTranslation(url, language, translation?.url === url)
  }

  function translateTo(url: string, target: TranslationLanguage, remember = true) {
    if (pending.current || !currentVisibility.current) return
    if (remember) {
      setLanguage(target)
      languagePreference = Promise.resolve(target)
      void AsyncStorage.setItem(languageKey, target).catch(() => {})
    }
    if (translation?.url === url && translation.language === target) return
    return changeTranslation(url, target, false)
  }

  async function changeTranslation(url: string, target: TranslationLanguage, restoring: boolean) {
    if (pending.current || !currentVisibility.current) return
    const controller = new AbortController()
    const request = { controller, url }
    pending.current = request
    setTranslating(true)
    try {
      if (Platform.OS === 'ios') {
        if (nativeReset.current) {
          await nativeReset.current
          if (controller.signal.aborted) return
        }
        const view = native.current
        if (!view) {
          throw new Error(NativeBrowserTranslationView
            ? t('网页仍在加载，请稍后再试', 'This webpage is still loading. Try again shortly.')
            : t('请更新芦苇后再使用网页翻译', 'Update Reed to translate webpages'))
        }
        if (restoring || translation?.url === url) {
          await view.restore(url)
          if (controller.signal.aborted) return
          setTranslation(undefined)
        }
        if (!restoring) {
          if (nativeBrowserTranslation?.supportsTranslationDisplay && view.translateWithDisplay) {
            await view.translateWithDisplay(url, target, translationDisplay)
          } else await view.translate(url, target)
        }
      } else if (restoring) {
        restoreInlinePage()
      } else {
        const blocks = await fetchInlineTranslation(url, controller.signal, locale)
        if (!controller.signal.aborted && (!blocks || !await applyInlineTranslation(url, blocks, translationDisplay, controller.signal))) {
          throw new Error(t('这个网页暂时无法在原页翻译', 'This webpage cannot be translated in place right now'))
        }
      }
      if (!controller.signal.aborted) setTranslation(restoring ? undefined : { url, language: target })
    } catch (error) {
      if (controller.signal.aborted || !currentVisibility.current) return
      if (error && typeof error === 'object' && 'code' in error) {
        if (error.code === 'E_TRANSLATION_CANCELLED' || error.code === 'E_TRANSLATION_BUSY') return
        const languageName = browserLanguageName(locale, target)
        showFeedback(error.code === 'E_TRANSLATION_ALREADY_TARGET'
          ? t(`这页已经是${languageName}`, `This webpage is already in ${languageName}`)
          : error.code === 'E_TRANSLATION_PAGE_LOADING'
            ? t('网页仍在加载，请稍后再试', 'This webpage is still loading. Try again shortly.')
          : restoring ? t('恢复原文失败，请稍后重试', 'Could not restore the original. Try again later.')
            : t('翻译失败，请稍后重试', 'Translation failed. Try again later.'))
      } else {
        showFeedback(error instanceof Error && !(error instanceof TypeError) ? error.message
          : t('翻译失败，请稍后重试', 'Translation failed. Try again later.'))
      }
    } finally {
      if (pending.current === request) {
        pending.current = null
        setTranslating(false)
      }
    }
  }

  return { translatedUrl: translation?.url, translating, language, toggleTranslation, translateTo, resetTranslation, onTranslationMessage }
}

async function fetchInlineTranslation(url: string, signal: AbortSignal, locale: BrowserLocale) {
  const request = new AbortController()
  const cancel = () => request.abort()
  signal.addEventListener('abort', cancel, { once: true })
  if (signal.aborted) cancel()
  const timer = setTimeout(cancel, 10_000)
  try {
    const options = { params: { url }, signal: request.signal }
    const [original, translation] = await Promise.all([
      api<{ markdown?: string }>('/jina/read', options),
      api<{ translated?: string; data?: { translated?: string } }>('/jina/translate', options),
    ])
    const translated = translation?.translated ?? translation?.data?.translated
    if (typeof original?.markdown === 'string' && typeof translated === 'string') return alignPageTranslation(original.markdown, translated)
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      throw new Error(translate(locale, '登录后即可使用网页翻译', 'Sign in to translate webpages'))
    }
    throw new Error(translate(locale, '翻译失败，请稍后重试', 'Translation failed. Try again later.'))
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    request.abort()
  }
}
