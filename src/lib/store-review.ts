import AsyncStorage from '@react-native-async-storage/async-storage'
import { requireOptionalNativeModule } from 'expo-modules-core'
import { AppState, Platform } from 'react-native'

const key = 'reed.storeReview.v1'
const cooldown = 30 * 24 * 60 * 60 * 1000
const followThreshold = 15
type Progress = { requestedAt: number; liked: boolean; follows: number[] }
let progress: Progress | undefined
let pending = Promise.resolve()
let timer: ReturnType<typeof setTimeout> | undefined

// One installation-wide record, shared by the feed, reader and follow buttons.
function update(change: (state: Progress) => Promise<void> | void) {
  pending = pending.then(async () => {
    if (!progress) {
      const raw = await AsyncStorage.getItem(key)
      let saved: Partial<Progress> | null = null
      try { if (raw) saved = JSON.parse(raw) } catch {}
      progress = {
        requestedAt: Number(saved?.requestedAt) || 0,
        liked: saved?.liked === true,
        follows: Array.isArray(saved?.follows) ? [...new Set(saved.follows.filter(Number.isSafeInteger))] : [],
      }
    }
    await change(progress)
    await AsyncStorage.setItem(key, JSON.stringify(progress))
  }).catch(() => {
    // A review request must never interrupt the original action.
  })
}

async function requestReview(state: Progress) {
  timer = undefined
  if (AppState.currentState !== 'active' || !requireOptionalNativeModule('ExpoStoreReview')) return
  const review = await import('expo-store-review')
  if (!await review.isAvailableAsync() || AppState.currentState !== 'active') return
  await review.requestReview()
  state.requestedAt = Date.now()
  state.liked = false
  state.follows = []
}

export function recordReviewAction(action: 'like' | 'follow', id: number) {
  if (Platform.OS !== 'ios' || !Number.isSafeInteger(id) || id <= 0) return
  update((state) => {
    if (action === 'like') state.liked = true
    else if (state.follows.length < followThreshold && !state.follows.includes(id)) state.follows.push(id)
    if (!state.liked && state.follows.length < followThreshold) return
    if (timer || (state.requestedAt && Date.now() - state.requestedAt < cooldown)) return
    timer = setTimeout(() => update(requestReview), 2000)
  })
}
