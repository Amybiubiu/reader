import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import type { Animated, FlatList, NativeScrollEvent, NativeSyntheticEvent } from 'react-native'
import type { ProfileListItem } from './ProfileActivityList'
import type { BookmarkMode } from './ProfileBookmarks'
import type { ProfileTab } from './useProfileActivity'

type TabId = ProfileTab['id']
type ScrollKey = TabId | 'folders'
type Scene = {
  list?: FlatList<ProfileListItem> | null
  contentHeight?: number
  offset: number
  pending?: number
}

function scrollKey(tab: TabId, mode: BookmarkMode): ScrollKey {
  return tab === 'saved' && mode === 'folders' ? 'folders' : tab
}

export function useProfileScrollOffsets({ tabs, tab, bookmarkMode, pinOffset, viewportHeight, coverScroll, onHeaderOffset }: {
  tabs: readonly ProfileTab[]
  tab: ProfileTab
  bookmarkMode: BookmarkMode
  pinOffset?: number
  viewportHeight: number
  coverScroll: Animated.Value
  onHeaderOffset: (y: number) => void
}) {
  const currentY = useRef(0)
  const activeTab = useRef(tab.id)
  const scenes = useRef<Record<TabId, Scene>>({
    vocabulary: { offset: 0 }, liked: { offset: 0 }, posts: { offset: 0 }, saved: { offset: 0 }, comments: { offset: 0 },
  })
  const savedOffsets = useRef<Partial<Record<ScrollKey, number>>>({})
  const pendingMode = useRef<number | undefined>(undefined)

  const offsetFor = useCallback((target: TabId, sourceY: number, mode = bookmarkMode) => {
    const y = Math.max(0, sourceY)
    if (pinOffset == null || y < pinOffset - 0.5) return y
    return pinOffset + (savedOffsets.current[scrollKey(target, mode)] ?? 0)
  }, [bookmarkMode, pinOffset])

  const place = useCallback((target: TabId, offset: number, retry = false) => {
    const scene = scenes.current[target]
    const maximum = scene.contentHeight == null || !viewportHeight
      ? undefined : Math.max(0, scene.contentHeight - viewportHeight)
    const next = maximum == null ? offset : Math.min(maximum, offset)
    scene.pending = !scene.list || maximum == null || next < offset - 1 ? offset : undefined
    if (scene.list && (retry || Math.abs(scene.offset - next) > 0.5)) {
      scene.offset = next
      scene.list.scrollToOffset({ offset: next, animated: false })
    }
    return next
  }, [viewportHeight])

  const alignNeighbors = useCallback((y = currentY.current) => {
    if (pinOffset == null || !viewportHeight) return
    const index = tabs.findIndex(({ id }) => id === activeTab.current)
    for (const other of [tabs[index - 1], tabs[index + 1]]) {
      if (other) place(other.id, offsetFor(other.id, y))
    }
  }, [offsetFor, pinOffset, place, tabs, viewportHeight])

  const record = useCallback((value: number) => {
    const y = Math.max(0, value)
    const id = activeTab.current
    currentY.current = y
    scenes.current[id].offset = y
    if (pinOffset != null && y >= pinOffset - 0.5) {
      savedOffsets.current[scrollKey(id, bookmarkMode)] = Math.max(0, y - pinOffset)
    }
  }, [bookmarkMode, pinOffset])

  const setHeader = useCallback((y: number) => {
    onHeaderOffset(y)
    if (Math.abs(currentY.current - y) <= 0.5) return
    currentY.current = y
    coverScroll.setValue(y)
  }, [coverScroll, onHeaderOffset])

  useLayoutEffect(() => { onHeaderOffset(currentY.current) }, [onHeaderOffset])

  const activate = useCallback((target: ProfileTab) => {
    const id = target.id
    if (id === activeTab.current) return
    activeTab.current = id
    setHeader(place(id, offsetFor(id, currentY.current)))
  }, [offsetFor, place, setHeader])

  const changeMode = useCallback((mode: BookmarkMode) => {
    pendingMode.current = offsetFor('saved', currentY.current, mode)
  }, [offsetFor])

  useLayoutEffect(() => {
    if (pendingMode.current == null) return
    const offset = pendingMode.current
    pendingMode.current = undefined
    setHeader(place('saved', offset))
  }, [bookmarkMode, place, setHeader])

  useLayoutEffect(() => {
    activate(tab)
    alignNeighbors()
  }, [activate, alignNeighbors, tab])

  const settle = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scenes.current[activeTab.current].pending = undefined
    const y = event.nativeEvent.contentOffset.y
    record(y)
    alignNeighbors(y)
  }, [alignNeighbors, record])

  const bindings = useMemo(() => tabs.map(({ id }) => ({
    listRef: (list: FlatList<ProfileListItem> | null) => {
      scenes.current[id].list = list
    },
    onContentSizeChange: (_: number, height: number) => {
      const scene = scenes.current[id]
      scene.contentHeight = height
      if (scene.pending == null) return
      const y = place(id, scene.pending, true)
      if (id === activeTab.current) setHeader(y)
    },
  })), [place, setHeader, tabs])

  return { activate, alignNeighbors, bindings, changeMode, record, settle }
}
