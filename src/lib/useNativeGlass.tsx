import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect'
import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react'
import { AccessibilityInfo, Platform } from 'react-native'

const NativeGlassContext = createContext(false)

export function NativeGlassProvider({ children }: PropsWithChildren) {
  const [available, setAvailable] = useState(false)

  useEffect(() => {
    if (Platform.OS !== 'ios' || !isLiquidGlassAvailable() || !isGlassEffectAPIAvailable()) return
    let active = true
    const update = (reduced: boolean) => { if (active) setAvailable(!reduced) }
    const subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', update)
    void AccessibilityInfo.isReduceTransparencyEnabled().then(update).catch(() => {})
    return () => { active = false; subscription.remove() }
  }, [])

  return <NativeGlassContext.Provider value={available}>{children}</NativeGlassContext.Provider>
}

export function WithoutNativeGlass({ children }: PropsWithChildren) {
  return <NativeGlassContext.Provider value={false}>{children}</NativeGlassContext.Provider>
}

export function useNativeGlass() {
  return useContext(NativeGlassContext)
}
