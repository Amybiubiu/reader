import AsyncStorage from '@react-native-async-storage/async-storage'
import { useLocales } from 'expo-localization'
import { createContext, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react'

export type AppLocale = 'zh-CN' | 'en'
export type LanguagePreference = AppLocale | 'system'

const preferenceKey = 'app_language'

export function translate<Chinese extends string, English extends string>(
  locale: AppLocale, chinese: Chinese, english: English,
): Chinese | English {
  return locale === 'en' ? english : chinese
}

type DeviceLocale = { languageCode: string | null; languageTag: string }

function supportedLanguage({ languageCode }: DeviceLocale): AppLocale | undefined {
  if (languageCode === 'zh') return 'zh-CN'
  if (languageCode === 'en') return 'en'
}

type I18n = {
  locale: AppLocale
  preference: LanguagePreference
  setPreference: (preference: LanguagePreference) => void
  ready: boolean
  t: <Chinese extends string, English extends string>(chinese: Chinese, english: English) => Chinese | English
  formatDate: (value: Date | number, options?: Intl.DateTimeFormatOptions) => string
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string
}

const I18nContext = createContext<I18n | null>(null)

export function AppLocaleProvider({ children }: PropsWithChildren) {
  const deviceLocales = useLocales()
  const [preference, setLanguage] = useState<LanguagePreference>('system')
  const [ready, setReady] = useState(false)
  const manuallyChanged = useRef(false)

  useEffect(() => {
    let active = true
    void AsyncStorage.getItem(preferenceKey).then((stored) => {
      if (active && !manuallyChanged.current && (stored === 'en' || stored === 'zh-CN')) setLanguage(stored)
    }).catch(() => {}).finally(() => { if (active) setReady(true) })
    return () => { active = false }
  }, [])

  const systemLocale = deviceLocales.find(supportedLanguage)
  const locale = preference === 'system' ? (systemLocale && supportedLanguage(systemLocale)) ?? 'en' : preference
  const formatLocale = locale === 'en'
    ? deviceLocales.find(({ languageCode }) => languageCode === 'en')?.languageTag ?? 'en'
    : 'zh-CN'
  const value = useMemo<I18n>(() => ({
    locale,
    preference,
    ready,
    setPreference: (next) => {
      manuallyChanged.current = true
      setLanguage(next)
      void AsyncStorage.setItem(preferenceKey, next).catch(() => {})
    },
    t: (chinese, english) => translate(locale, chinese, english),
    formatDate: (value, options = { dateStyle: 'medium' }) => Number.isFinite(value instanceof Date ? value.getTime() : value)
      ? new Intl.DateTimeFormat(formatLocale, options).format(value) : '',
    formatNumber: (value, options) => new Intl.NumberFormat(formatLocale, options).format(value),
  }), [locale, preference, ready, formatLocale])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside AppLocaleProvider')
  return value
}
