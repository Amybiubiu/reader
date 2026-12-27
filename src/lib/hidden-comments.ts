import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { Comment } from './api'

const empty = new Set<number>()
const hidden = new Map<number, ReadonlySet<number>>()
const listeners = new Set<() => void>()
const storageKey = (viewerId: number) => `reed.hiddenComments.${viewerId}`

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function publish(viewerId: number, ids: ReadonlySet<number>) {
  hidden.set(viewerId, ids)
  listeners.forEach((listener) => listener())
}

async function load(viewerId: number) {
  if (hidden.has(viewerId)) return
  try {
    const ids = JSON.parse(await AsyncStorage.getItem(storageKey(viewerId)) ?? '[]')
    if (!hidden.has(viewerId) && Array.isArray(ids)) publish(viewerId, new Set(ids.filter(Number.isSafeInteger)))
  } catch {
    // A storage failure should not block the discussion.
  }
}

export async function hideComment(viewerId: number, commentId: number) {
  if (!Number.isSafeInteger(commentId) || commentId <= 0) return
  await load(viewerId)
  const ids = new Set(hidden.get(viewerId)).add(commentId)
  publish(viewerId, ids)
  await AsyncStorage.setItem(storageKey(viewerId), JSON.stringify([...ids])).catch(() => {})
}

export function useVisibleComments(comments: Comment[], viewerId?: number) {
  const ids = useSyncExternalStore(subscribe, () => viewerId ? hidden.get(viewerId) ?? empty : empty, () => empty)
  useEffect(() => { if (viewerId) void load(viewerId) }, [viewerId])
  return useMemo(() => comments.flatMap((comment) => {
    if (ids.has(comment.commentId)) return []
    const replies = comment.replyList?.filter((reply) => !ids.has(reply.commentId))
    if (comment.replyToArticle === false && !replies?.length) return []
    return replies?.length === comment.replyList?.length ? comment : { ...comment, replyList: replies }
  }), [comments, ids])
}
