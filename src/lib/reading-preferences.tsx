import AsyncStorage from '@react-native-async-storage/async-storage'
import { isLoaded, loadAsync } from 'expo-font'
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { Platform, type TextStyle } from 'react-native'
import type { useI18n } from './i18n'
import { darkPalette, lightPalette, type Palette } from './state'

const storageKey = 'reed_reading_preferences'
export type WebTranslationDisplay = 'bilingual' | 'translation'
export type ReadingFontStyle = 'serif' | 'sans' | 'sans-light'
type ReadingSpacing = 'compact' | 'standard' | 'relaxed'
const latinSerifName = 'SourceSerif4-Regular'
const latinSerifBoldName = 'SourceSerif4-Bold'
const latinSerifItalicName = 'SourceSerif4-It'
const latinSerifBoldItalicName = 'SourceSerif4-BoldIt'
const chineseSerifName = 'NotoSerifCJKsc-Regular'
const chineseSerifBoldName = 'NotoSerifCJKsc-Bold'
export const latinReadingSerifAsset = require('../../assets/reed/fonts/SourceSerif4-Regular.otf')
export const latinReadingSerifBoldAsset = require('../../assets/reed/fonts/SourceSerif4-Bold.otf')
export const latinReadingSerifItalicAsset = require('../../assets/reed/fonts/SourceSerif4-It.otf')
export const latinReadingSerifBoldItalicAsset = require('../../assets/reed/fonts/SourceSerif4-BoldIt.otf')
export const chineseReadingSerifAsset = require('../../assets/reed/fonts/ReaderSongtiSC.otf')
export const chineseReadingSerifBoldAsset = require('../../assets/reed/fonts/ReaderSongtiSC-Bold.otf')

export type ReadingPreferences = {
  appearance: 'system' | 'light' | 'dark' | 'paper'
  fontStyle?: ReadingFontStyle
  sentences: 'paragraph' | 'sentence'
  lines: ReadingSpacing
  paragraphs: ReadingSpacing
  margins: 'standard' | 'narrow' | 'wide'
  translationDisplay: WebTranslationDisplay
}

const defaults: ReadingPreferences = {
  appearance: 'system', sentences: 'paragraph', lines: 'standard', paragraphs: 'standard', margins: 'standard',
  translationDisplay: 'bilingual',
}

function storedPreferences(raw: string | null): ReadingPreferences {
  if (!raw) return defaults
  const stored = JSON.parse(raw) as Partial<ReadingPreferences> | null
  return {
    appearance: stored?.appearance === 'light' || stored?.appearance === 'dark' || stored?.appearance === 'paper'
      ? stored.appearance : 'system',
    fontStyle: stored?.fontStyle === 'serif' || stored?.fontStyle === 'sans' || stored?.fontStyle === 'sans-light'
      ? stored.fontStyle : undefined,
    sentences: stored?.sentences === 'sentence' ? 'sentence' : 'paragraph',
    lines: stored?.lines === 'compact' || stored?.lines === 'relaxed' ? stored.lines : 'standard',
    paragraphs: stored?.paragraphs === 'compact' || stored?.paragraphs === 'relaxed' ? stored.paragraphs : 'standard',
    margins: stored?.margins === 'narrow' || stored?.margins === 'wide' ? stored.margins : 'standard',
    translationDisplay: stored?.translationDisplay === 'translation' ? 'translation' : 'bilingual',
  }
}

const ReadingPreferencesContext = createContext<{
  preferences: ReadingPreferences
  ready: boolean
  setPreference: <K extends keyof ReadingPreferences>(key: K, value: ReadingPreferences[K]) => void
} | null>(null)

export function ReadingPreferencesProvider({ children }: PropsWithChildren) {
  const [preferences, setPreferences] = useState(defaults)
  const [ready, setReady] = useState(false)
  const current = useRef(defaults)
  const writes = useRef(Promise.resolve())

  useEffect(() => {
    let mounted = true
    void AsyncStorage.getItem(storageKey).then(storedPreferences).then((saved) => {
      if (!mounted) return
      current.current = saved
      setPreferences(saved)
    }).catch(() => {}).finally(() => { if (mounted) setReady(true) })
    return () => { mounted = false }
  }, [])

  return <ReadingPreferencesContext.Provider value={{ preferences, ready, setPreference: (key, value) => {
    if (current.current[key] === value) return
    const next = { ...current.current, [key]: value }
    current.current = next
    setPreferences(next)
    writes.current = writes.current.then(() => AsyncStorage.setItem(storageKey, JSON.stringify(next))).catch(() => {})
  } }}>{children}</ReadingPreferencesContext.Provider>
}

export function useReadingPreferences() {
  return useContext(ReadingPreferencesContext)!
}

export function readingFontStyle(preferences: ReadingPreferences, authored?: 'system' | 'serif'): ReadingFontStyle {
  return preferences.fontStyle ?? (authored === 'serif' ? 'serif' : 'sans')
}

const serifFaces = [
  { name: latinSerifName, asset: latinReadingSerifAsset },
  { name: latinSerifBoldName, asset: latinReadingSerifBoldAsset },
  { name: latinSerifItalicName, asset: latinReadingSerifItalicAsset },
  { name: latinSerifBoldItalicName, asset: latinReadingSerifBoldItalicAsset },
  { name: chineseSerifName, asset: chineseReadingSerifAsset },
  { name: chineseSerifBoldName, asset: chineseReadingSerifBoldAsset },
]
const faceLoads = new Map<string, Promise<boolean>>()

// One registration per face for the whole process, shared by the preload and every screen that
// asks for the serif. A second loadAsync would copy the multi-megabyte CJK file again.
function loadFace(name: string, asset: number): Promise<boolean> {
  let load = faceLoads.get(name)
  if (!load) {
    // A failed registration is dropped so the next screen can retry it; only successes are shared.
    load = isLoaded(name) ? Promise.resolve(true) : loadAsync(name, asset).then(() => true, () => {
      faceLoads.delete(name)
      return false
    })
    faceLoads.set(name, load)
  }
  return load
}

// The article page should paint its first frame in the face it keeps. When the serif registers a
// moment after the zoom starts, the title and body visibly swap under the reader, so the app
// warms every cut in the background before the first article can be opened.
export function preloadReadingSerifFonts() {
  return Promise.all(serifFaces.map(({ name, asset }) => loadFace(name, asset)))
}

function useReadingFont(name: string, asset: number, enabled: boolean) {
  const [loaded, setLoaded] = useState<boolean | undefined>(() => isLoaded(name) || undefined)
  useEffect(() => {
    if (!enabled) return
    if (isLoaded(name)) {
      setLoaded(true)
      return
    }
    let active = true
    // The bundled CJK faces are a few megabytes, so give registration more room than the
    // Latin-only case before falling back for the first paint.
    const timer = setTimeout(() => { if (active) setLoaded(false) }, 4000)
    void loadFace(name, asset).then((ok) => {
      if (active) setLoaded(ok)
    }).finally(() => clearTimeout(timer))
    return () => { active = false; clearTimeout(timer) }
  }, [asset, enabled, name])
  return enabled ? loaded : false
}

function combined(...states: (boolean | undefined)[]): boolean | undefined {
  if (states.some((state) => state === false)) return false
  return states.every((state) => state === true) ? true : undefined
}

// The reader loads every cut it can use before the first article, so a heading never starts
// with a synthetic weight and then reflows into the real face. The cuts are bundled assets;
// a missing one fails loudly here instead of silently mixing weights.
export function useReadingSerifFonts(enabled: boolean, hasHan = false) {
  const latinRegular = useReadingFont(latinSerifName, latinReadingSerifAsset, enabled)
  const latinBold = useReadingFont(latinSerifBoldName, latinReadingSerifBoldAsset, enabled)
  const latinItalic = useReadingFont(latinSerifItalicName, latinReadingSerifItalicAsset, enabled)
  const latinBoldItalic = useReadingFont(latinSerifBoldItalicName, latinReadingSerifBoldItalicAsset, enabled)
  const chineseRegular = useReadingFont(chineseSerifName, chineseReadingSerifAsset, enabled && hasHan)
  const chineseBold = useReadingFont(chineseSerifBoldName, chineseReadingSerifBoldAsset, enabled && hasHan)
  return {
    latin: combined(latinRegular, latinBold, latinItalic, latinBoldItalic),
    chinese: combined(chineseRegular, chineseBold),
  }
}

export type ReadingSerifFonts = ReturnType<typeof useReadingSerifFonts>

export function readingTextStyle(style: ReadingFontStyle, language: string | undefined, fonts: ReadingSerifFonts):
Pick<TextStyle, 'fontFamily' | 'fontWeight'> {
  if (style === 'serif') {
    const chinese = /^(zh|yue)(-|$)/i.test(language ?? '')
    if (chinese && fonts.chinese) return { fontFamily: chineseSerifName }
    return { fontFamily: fonts.latin ? latinSerifName : Platform.select({ ios: 'Georgia', default: 'serif' }) }
  }
  return { fontWeight: style === 'sans-light' ? '300' : '400' }
}

// Titles pick their serif by the characters they actually contain, so a Chinese title never waits
// on an English article's font decision (or falls back to Heiti) when the summary language changes.
// They ask for the bold cut directly; a weight on the regular face would only be synthesized.
export function readingTitleStyle(style: ReadingFontStyle, language: string | undefined, hasHan: boolean,
  fonts: ReadingSerifFonts): Pick<TextStyle, 'fontFamily' | 'fontWeight'> {
  if (style !== 'serif') return {}
  if (hasHan && Platform.OS === 'ios') {
    // iOS 26 no longer ships Songti, so a system Songti name would silently fall back to Heiti.
    if (fonts.chinese) return { fontFamily: chineseSerifBoldName, fontWeight: '400' }
    const traditional = /-(hk|mo|tw|hant)(-|$)/i.test(language ?? '')
    return { fontFamily: traditional ? 'Songti TC' : 'Songti SC', fontWeight: '600' }
  }
  if (fonts.latin) return { fontFamily: latinSerifBoldName, fontWeight: '400' }
  return Platform.OS === 'ios'
    ? { fontFamily: 'Georgia-Bold', fontWeight: '400' }
    : { fontFamily: 'serif', fontWeight: '600' }
}

const paleYellow: Palette = {
  dark: false, grouped: '#f4ebcc',
  background: '#faf3d8', foreground: '#2a261d', secondary: '#62563d', tertiary: '#6b6048',
  raised: '#eee4c4', border: '#ddd0aa', green: '#416b3b', danger: '#a53935', link: '#2c5f95',
}

export function appearancePalette(appearance: ReadingPreferences['appearance'], system: Palette) {
  if (appearance === 'paper') return paleYellow
  if (appearance === 'light') return lightPalette
  if (appearance === 'dark') return darkPalette
  return system
}

export const readingSizes = { small: 16, medium: 18, large: 21 } as const

export function readingSpacingOptions(t: ReturnType<typeof useI18n>['t']) {
  return [
    { value: 'compact', label: t('紧凑', 'Compact') },
    { value: 'standard', label: t('正常', 'Normal') },
    { value: 'relaxed', label: t('宽松', 'Relaxed') },
  ] as const
}

const lineHeightRatios = { compact: 1.5, standard: 1.72, relaxed: 1.96 } satisfies Record<ReadingSpacing, number>
const paragraphSpacingRatios = { compact: 0.625, standard: 20 / readingSizes.medium, relaxed: 1.75 }

export function readingMetrics(preferences: ReadingPreferences, size: number,
  authored?: { bodyLineHeight?: number; paragraphSpacing?: number }) {
  const authoredLine = authored?.bodyLineHeight
  const authoredParagraph = authored?.paragraphSpacing
  const lineRatio = lineHeightRatios[preferences.lines]
  const lineHeight = typeof authoredLine === 'number' && Number.isFinite(authoredLine) && authoredLine > 0
    ? authoredLine * (lineRatio / lineHeightRatios.standard) : lineRatio
  const authoredGap = typeof authoredParagraph === 'number' && Number.isFinite(authoredParagraph) && authoredParagraph >= 0
    ? size * authoredParagraph : undefined
  const paragraphRatio = paragraphSpacingRatios[preferences.paragraphs]
  const paragraphSpacing = preferences.paragraphs === 'standard'
    ? authoredGap ?? 20
    : authoredGap == null ? size * paragraphRatio
      : preferences.paragraphs === 'relaxed' ? authoredGap + size * (paragraphRatio - paragraphSpacingRatios.standard)
        : authoredGap * (paragraphRatio / paragraphSpacingRatios.standard)
  const margin = preferences.margins === 'narrow' ? 12 : preferences.margins === 'wide' ? 30 : 16
  return { lineHeight: size * lineHeight, paragraphSpacing, margin }
}
