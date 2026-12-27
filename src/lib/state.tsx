import { setArticleActionForeground, setArticleActionViewer } from '../learning/article-actions'
import { warmToday } from '../learning/offline-library'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router } from 'expo-router'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { AppState, Platform, useColorScheme, useWindowDimensions } from 'react-native'
import { api, assertSuccess, clearSession, getCurrentUser, readCachedSessionUser, signInWithCode, type User } from './api'
import { setProfileViewer } from './profile-resource'

type FontSize = 'small' | 'medium' | 'large'
const fontKey = 'article_font_size_level'
const SystemTextScale = createContext(1)
const Session = createContext<{
  user: User | null
  ready: boolean
  refresh: () => Promise<User | null>
  signIn: (phone: string, code: string) => Promise<void>
  signOut: (accountDeleted?: boolean) => Promise<void>
  requireUser: () => boolean
  fontSize: FontSize
  setFontSize: (value: FontSize) => void
} | null>(null)

export function SessionProvider({ children }: PropsWithChildren) {
  const { fontScale } = useWindowDimensions()
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [fontSize, setFontState] = useState<FontSize>('small')
  const sessionRevision = useRef(0)
  const refresh = useCallback(async () => {
    const revision = sessionRevision.current
    try {
      const current = await getCurrentUser()
      if (revision === sessionRevision.current) {
        setProfileViewer(current?.userId)
        setArticleActionViewer(current?.userId)
        setUser(current)
      }
      return current
    } finally {
      if (revision === sessionRevision.current) setReady(true)
    }
  }, [])
  useEffect(() => {
    let active = true
    const revision = sessionRevision.current
    const hydrated = readCachedSessionUser().then((cached) => {
      if (!active || revision !== sessionRevision.current) return
      if (cached) {
        setProfileViewer(cached.userId)
        setArticleActionViewer(cached.userId)
        setUser(cached)
        setReady(true)
      }
    })
    const refreshWhenReady = () => {
      void hydrated.then(() => { if (active) return refresh() }).catch(() => {})
    }
    refreshWhenReady()
    void warmToday()
    setArticleActionForeground(AppState.currentState === 'active')
    const refreshOfflineToday = setInterval(() => {
      if (AppState.currentState === 'active') void warmToday()
    }, 2 * 60_000)
    const foreground = AppState.addEventListener('change', (state) => {
      setArticleActionForeground(state === 'active')
      if (state === 'active') {
        refreshWhenReady()
        void warmToday()
      }
    })
    void AsyncStorage.getItem(fontKey).then((saved) => {
      if (saved === 'medium' || saved === 'large') setFontState(saved)
    }).catch(() => {})
    return () => { active = false; clearInterval(refreshOfflineToday); foreground.remove() }
  }, [refresh])

  return <SystemTextScale.Provider value={fontScale}><Session.Provider value={{
    user, ready, refresh, fontSize,
    signIn: async (phone, code) => {
      const current = await signInWithCode(phone, code)
      sessionRevision.current++
      setProfileViewer(current.userId)
      setArticleActionViewer(current.userId)
      setUser(current)
      setReady(true)
    },
    signOut: async (accountDeleted) => {
      if (!accountDeleted) assertSuccess(await api('/auth/logout'))
      await clearSession()
      sessionRevision.current++
      setProfileViewer()
      setArticleActionViewer()
      setUser(null)
      setReady(true)
    },
    requireUser: () => {
      if (user) return true
      router.push('/login')
      return false
    },
    setFontSize: (value) => {
      setFontState(value)
      void AsyncStorage.setItem(fontKey, value).catch(() => {})
    },
  }}>{children}</Session.Provider></SystemTextScale.Provider>
}

export function useSession() {
  return useContext(Session)!
}

export function useAllowTextScaling() {
  const scale = useContext(SystemTextScale)
  return Platform.OS !== 'ios' || scale >= 1
}

export const lightPalette = {
  dark: false,
  background: '#ffffff',
  foreground: '#111111',
  secondary: '#666666',
  tertiary: '#777777',
  raised: '#f7f7f7',
  border: '#eeeeee',
  green: '#497749',
  danger: '#d14343',
  link: '#005ecc',
}

export type Palette = typeof lightPalette & { grouped?: string }

export const darkPalette: Palette = {
  dark: true,
  background: '#151715',
  foreground: '#f2f3ee',
  secondary: '#c5c9c2',
  tertiary: '#b0b5ac',
  raised: '#252925',
  border: '#363b35',
  green: '#98c390',
  danger: '#ff8383',
  link: '#9dc4fa',
}

const PaletteContext = createContext<Palette | null>(null)

export function PaletteProvider({ palette, children }: PropsWithChildren<{ palette: Palette }>) {
  return <PaletteContext.Provider value={palette}>{children}</PaletteContext.Provider>
}

export function useSystemPalette(): Palette {
  return useColorScheme() === 'dark' ? darkPalette : lightPalette
}

export function usePalette(): Palette {
  const palette = useContext(PaletteContext)
  const system = useSystemPalette()
  return palette ?? system
}
