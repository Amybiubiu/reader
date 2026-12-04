import { router } from 'expo-router'
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { AppState } from 'react-native'

const TabReadiness = createContext<(tab: 'today') => void>(() => {})

export function DeferredTabPreload({ children }: PropsWithChildren) {
  const [firstReady, setFirstReady] = useState<number>()
  const [appState, setAppState] = useState(AppState.currentState)
  const [startedAt] = useState(Date.now)
  const [report] = useState(() => () => setFirstReady((time) => time ?? Date.now()))
  const requested = useRef(false)

  useEffect(() => {
    const listener = AppState.addEventListener('change', setAppState)
    return () => listener.remove()
  }, [])

  useEffect(() => {
    if (!firstReady || firstReady - startedAt > 5000 || appState !== 'active' || requested.current) return
    let idle: number | undefined
    function warmProfile() {
      if (AppState.currentState !== 'active') return
      requested.current = true
      router.prefetch('/my')
    }
    const timer = setTimeout(() => {
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(warmProfile)
      else warmProfile()
    }, 1000)

    return () => {
      clearTimeout(timer)
      if (idle !== undefined) cancelIdleCallback(idle)
    }
  }, [appState, firstReady, startedAt])

  return <TabReadiness.Provider value={report}>{children}</TabReadiness.Provider>
}

export function useReportTabReady() {
  return useContext(TabReadiness)
}
