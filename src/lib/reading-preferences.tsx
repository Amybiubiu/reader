import AsyncStorage from '@react-native-async-storage/async-storage'
import { isLoaded, loadAsync } from 'expo-font'
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { Platform, type TextStyle } from 'react-native'
import type { Palette } from './state'

const storageKey = 'reed_reading_preferences'
export type WebTranslationDisplay = 'bilingual' | 'translation'
export type ReadingFontStyle = 'serif' | 'sans' | 'sans-light'
const chineseSerifName = 'NotoSerifCJKsc-Regular'
export const chineseReadingSerifAsset = require('../../assets/reed/fonts/ReaderSongtiSC.otf')

export type ReadingPreferences = {
  appearance: 'system' | 'paper'
  fontStyle?: ReadingFontStyle
  sentences: 'paragraph' | 'sentence'
  lines: 'standard' | 'compact' | 'relaxed'
  paragraphs: 'standard' | 'compact' | 'relaxed'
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

export function useReadingSerifFallback(enabled: boolean) {
  const [loaded, setLoaded] = useState<boolean | undefined>(() => isLoaded(chineseSerifName) || undefined)
  useEffect(() => {
    if (!enabled) return
    if (isLoaded(chineseSerifName)) {
      setLoaded(true)
      return
    }
    let active = true
    const timer = setTimeout(() => { if (active) setLoaded(false) }, 1800)
    void loadAsync(chineseSerifName, chineseReadingSerifAsset).then(() => {
      if (active) setLoaded(true)
    }).catch(() => { if (active) setLoaded(false) }).finally(() => clearTimeout(timer))
    return () => { active = false; clearTimeout(timer) }
  }, [enabled])
  return loaded
}

export function readingTextStyle(style: ReadingFontStyle, language?: string, chineseSerifLoaded = isLoaded(chineseSerifName)):
Pick<TextStyle, 'fontFamily' | 'fontWeight'> {
  if (style === 'serif') {
    const chinese = /^(zh|yue)(-|$)/i.test(language ?? '')
    return { fontFamily: chinese && chineseSerifLoaded ? chineseSerifName : Platform.select({ ios: 'Georgia', default: 'serif' }) }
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

export function readingMetrics(preferences: ReadingPreferences, size: number,
  authored?: { bodyLineHeight?: number; paragraphSpacing?: number }) {
  const authoredLine = authored?.bodyLineHeight
  const authoredParagraph = authored?.paragraphSpacing
  const lineHeight = preferences.lines === 'standard'
    ? (typeof authoredLine === 'number' && Number.isFinite(authoredLine) && authoredLine > 0 ? authoredLine : 1.72)
    : preferences.lines === 'compact' ? 1.5 : 1.96
  const paragraphSpacing = preferences.paragraphs === 'standard'
    ? (typeof authoredParagraph === 'number' && Number.isFinite(authoredParagraph) && authoredParagraph >= 0 ? size * authoredParagraph : 20)
    : size * (preferences.paragraphs === 'compact' ? 0.625 : 1.75)
  const margin = preferences.margins === 'narrow' ? 12 : preferences.margins === 'wide' ? 30 : 16
  return { lineHeight: size * lineHeight, paragraphSpacing, margin }
}
