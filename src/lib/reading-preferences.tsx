import AsyncStorage from '@react-native-async-storage/async-storage'
import { isLoaded, loadAsync } from 'expo-font'
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { Platform, type TextStyle } from 'react-native'
import type { useI18n } from './i18n'
import type { Palette } from './state'

const storageKey = 'reed_reading_preferences'
export type WebTranslationDisplay = 'bilingual' | 'translation'
export type ReadingFontStyle = 'serif' | 'sans' | 'sans-light'
type ReadingSpacing = 'compact' | 'standard' | 'relaxed'
const latinSerifName = 'SourceSerif4-Regular'
const chineseSerifName = 'NotoSerifCJKsc-Regular'
export const latinReadingSerifAsset = require('../../assets/reed/fonts/SourceSerif4-Regular.otf')
export const chineseReadingSerifAsset = require('../../assets/reed/fonts/ReaderSongtiSC.otf')

export type ReadingPreferences = {
  appearance: 'system' | 'paper'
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
    appearance: stored?.appearance === 'paper' ? 'paper' : 'system',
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

function useReadingFont(name: string, asset: number, enabled: boolean) {
  const [loaded, setLoaded] = useState<boolean | undefined>(() => isLoaded(name) || undefined)
  useEffect(() => {
    if (!enabled) return
    if (isLoaded(name)) {
      setLoaded(true)
      return
    }
    let active = true
    const timer = setTimeout(() => { if (active) setLoaded(false) }, 1800)
    void loadAsync(name, asset).then(() => {
      if (active) setLoaded(true)
    }).catch(() => { if (active) setLoaded(false) }).finally(() => clearTimeout(timer))
    return () => { active = false; clearTimeout(timer) }
  }, [asset, enabled, name])
  return enabled ? loaded : false
}

export function useReadingSerifFonts(enabled: boolean, hasHan = false) {
  const latin = useReadingFont(latinSerifName, latinReadingSerifAsset, enabled)
  const chinese = useReadingFont(chineseSerifName, chineseReadingSerifAsset, enabled && hasHan)
  return { latin, chinese }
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

const paleYellow: Palette = {
  dark: false, grouped: '#f4ebcc',
  background: '#faf3d8', foreground: '#2a261d', secondary: '#62563d', tertiary: '#6b6048',
  raised: '#eee4c4', border: '#ddd0aa', green: '#416b3b', danger: '#a53935', link: '#2c5f95',
}

export function appearancePalette(appearance: ReadingPreferences['appearance'], system: Palette) {
  return appearance === 'paper' ? paleYellow : system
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
