import { Image } from 'expo-image'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ApiError, api, webUrl, type User } from './api'
import { offlineProfile, isReadingDenial, withReadingTimeout } from '../learning/offline-library'
import { isOfflineReadingSupported, openReadingStore } from '../learning/store'

export type ProfileDetails = User & { bgImage?: string }
type SavedFields = Partial<Pick<ProfileDetails, 'username' | 'description' | 'avatar' | 'bgImage'>>
type SavedField = keyof SavedFields
type PendingField = { value: string; previous?: string; warming?: string }
type PendingFields = Partial<Record<SavedField, PendingField>>
type Snapshot = { value?: ProfileDetails; loading: boolean; error: unknown; localAvatar: boolean; localCover: boolean }

const fields = ['username', 'description', 'avatar', 'bgImage'] as const
const retryDelays = [450, 1200, 3000]
const initial: Snapshot = { loading: true, error: null, localAvatar: false, localCover: false }
const subscribers = new Set<() => void>()
let viewerId: number | undefined
let serverValue: ProfileDetails | undefined
let snapshot = initial
let pending: PendingFields = {}
let request: { controller: AbortController; result: Promise<void> } | undefined
let retryTimer: ReturnType<typeof setTimeout> | undefined
let retries = 0

function subscribe(listener: () => void) {
  subscribers.add(listener)
  return () => { subscribers.delete(listener) }
}

function publish(loading: boolean, error: unknown = null) {
  const value = serverValue && { ...serverValue }
  if (value) {
    for (const field of fields) {
      const change = pending[field]
      if (change) value[field] = change.value
    }
  }
  snapshot = { value, loading, error, localAvatar: !!pending.avatar, localCover: !!pending.bgImage }
  subscribers.forEach((listener) => listener())
}

function cancelRetry() {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = undefined
}

function retryUnresolved(id?: number) {
  if (!id || id !== viewerId || request || retryTimer || retries >= retryDelays.length) return
  if (!fields.some((field) => pending[field] && !pending[field].warming)) return
  retryTimer = setTimeout(() => {
    retryTimer = undefined
    void reloadOwn(id)
  }, retryDelays[retries++])
}

export function setProfileViewer(id?: number) {
  if (viewerId === id) return
  viewerId = id
  request?.controller.abort()
  request = undefined
  cancelRetry()
  serverValue = undefined
  pending = {}
  retries = 0
  publish(!!id)
}

function reconcile(result: ProfileDetails) {
  for (const field of fields) {
    const change = pending[field]
    if (!change) continue
    if (field === 'username' || field === 'description') {
      if ((result[field] ?? '').trim() === change.value) delete pending[field]
      continue
    }
    const remote = result[field]
    const url = webUrl(remote)
    // An unchanged URL does not tell us whether its cached bytes include the new upload.
    if (!url || url === webUrl(change.previous) || change.warming === url) continue
    change.warming = url
    // Keep displaying the selected image until the new remote file can actually be loaded.
    void Image.prefetch(url, 'memory-disk').catch(() => false).then((ready) => {
      if (pending[field] !== change || change.warming !== url) return
      change.warming = undefined
      if (ready && serverValue?.[field] === remote) {
        delete pending[field]
        publish(snapshot.loading, snapshot.error)
      }
      retryUnresolved(result.userId)
    })
  }
}

function reloadOwn(id?: number): Promise<void> {
  if (!id || id !== viewerId) return Promise.resolve()
  if (request) return request.result
  cancelRetry()
  const controller = new AbortController()
  const isCurrent = () => viewerId === id && !controller.signal.aborted
  const result = api<ProfileDetails>('/profile?userId=' + id, { signal: controller.signal }).then((profile) => {
    if (!isCurrent()) return
    if (profile?.userId !== id) throw new ApiError(404, '用户不存在')
    serverValue = profile
    reconcile(profile)
    publish(false)
  }).catch((error: unknown) => {
    if (!isCurrent()) return
    if (error instanceof ApiError && [401, 404, 410].includes(error.status)) {
      serverValue = undefined
      pending = {}
    }
    publish(false, error)
  }).finally(() => {
    if (!isCurrent()) return
    request = undefined
    retryUnresolved(id)
  })
  request = { controller, result }
  publish(true)
  return result
}

export function applySavedProfile(id: number, saved: SavedFields) {
  if (viewerId !== id || !serverValue) return
  request?.controller.abort()
  request = undefined
  for (const field of fields) {
    const value = saved[field]
    if (value !== undefined) pending[field] = { value, previous: serverValue[field] }
  }
  retries = 0
  void reloadOwn(id)
}

function usePublicProfile<T extends ProfileDetails>(id: number | undefined, viewerId?: number) {
  const [state, setState] = useState<{ id: number; viewerId?: number; value?: T; fromCache?: boolean; error?: unknown }>()
  const request = useRef<AbortController | null>(null)
  const reload = useCallback(async () => {
    if (!id) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    const cachedProfile = offlineProfile(id, viewerId).catch(() => undefined)
    let serverIsAuthoritative = false
    void cachedProfile.then((cached) => {
      if (!cached || signal.aborted || serverIsAuthoritative) return
      setState((previous) => previous?.id === id && previous.viewerId === viewerId && previous.value
        ? previous : { id, viewerId, value: cached as unknown as T, fromCache: true })
    })
    try {
      const value = await withReadingTimeout(signal, (signal) => api<T>('/profile', { params: { userId: id }, signal }))
      if (signal.aborted) return
      if (value?.userId !== id) throw new ApiError(404, '用户不存在')
      serverIsAuthoritative = true
      setState({ id, viewerId, value })
    } catch (error) {
      if (signal.aborted) return
      if (isReadingDenial(error)) {
        serverIsAuthoritative = true
        setState({ id, viewerId, error })
        if (isOfflineReadingSupported) {
          void openReadingStore().then((db) => {
            if (!signal.aborted) db.saveOfflineResource('profile:' + id, null, viewerId)
          }).catch(() => {})
        }
        return
      }
      const cached = await cachedProfile
      if (!cached && !signal.aborted) setState({ id, viewerId, error })
    }
  }, [id, viewerId])
  useEffect(() => {
    void reload()
    return () => request.current?.abort()
  }, [reload])
  const setValue = useCallback((value: T) => {
    if (id) setState((previous) => ({ ...previous, id, viewerId, value }))
  }, [id, viewerId])
  const current = state?.id === id && state?.viewerId === viewerId ? state : undefined
  return { ...current, loading: !!id && !current, reload, setValue }
}

export function useProfileResource<T extends ProfileDetails>(id: number | undefined, own: boolean, accountId?: number) {
  const other = usePublicProfile<T>(own ? undefined : id, accountId)
  const setOther = other.setValue
  const getSnapshot = useCallback(() => own && id === viewerId ? snapshot : initial, [id, own])
  const current = useSyncExternalStore(subscribe, getSnapshot, () => initial)
  const reload = useCallback(() => reloadOwn(id), [id])
  useEffect(() => {
    if (own && id === viewerId && !serverValue) void reload()
  }, [id, own, reload])
  const setValue = useCallback((value: T) => {
    if (!own) { setOther(value); return }
    if (id !== viewerId || !serverValue) return
    // Non-media changes such as a rating cannot replace the server's saved image URLs with local paths.
    const next = { ...value }
    for (const field of fields) {
      if (pending[field]) Object.assign(next, { [field]: serverValue[field] })
    }
    serverValue = next
    publish(snapshot.loading, snapshot.error)
  }, [id, own, setOther])
  return own ? { ...current, value: current.value as T | undefined, reload, setValue, fromCache: false }
    : { ...other, setValue, localAvatar: false, localCover: false }
}
