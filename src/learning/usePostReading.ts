import { useEffect, useState } from 'react'
import type { Article } from '../lib/api'
import { offlineFeed } from './offline-library'
import { articles } from './articles'
import { postReadingId, type PostFeed } from './post-reading'
import type { ReadingLocation, ReadingProgress, ReadingStore } from './reading-types'
import { isOfflineReadingSupported, openReadingStore } from './store'

const postFeeds: readonly PostFeed[] = ['today', 'discover', 'latest', 'hot']
const beforeBody = -1
const afterBody = -2

type Neighbor = Pick<Article, 'articleId' | 'title'>
type PostReadingData = { articleId: number; store: ReadingStore; progress: ReadingProgress | null; feed?: PostFeed; previous?: Neighbor; next?: Neighbor }

async function findPostNeighbors(store: ReadingStore, articleId: number, viewerId?: number, feed?: PostFeed, fromCache?: boolean) {
  for (const name of feed ? [feed] : postFeeds) {
    const online = store.getFeed(name, viewerId)?.items ?? []
    const cached = name === 'today' || name === 'discover' ? await offlineFeed(name, viewerId) : []
    for (const items of fromCache ? [cached, online.filter(({ articleId }) => !!store.getPost(articleId, viewerId))] : [online, cached]) {
      const index = items.findIndex((item) => item.articleId === articleId)
      if (index >= 0) return { feed: name, previous: items[index - 1], next: items[index + 1] }
    }
  }
}

export function usePostReadingData(articleId: number | undefined, title: string | undefined, viewerId: number | undefined, feed?: PostFeed, fromCache?: boolean) {
  const [result, setResult] = useState<{
    scope: string; data?: PostReadingData; failed?: boolean
  }>()
  const scope = JSON.stringify([articleId, viewerId, feed])
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!isOfflineReadingSupported || articleId == null) return
    let active = true
    void openReadingStore().then(async (store) => {
      if (!active) return
      if (title !== undefined) store.registerPost({ articleId, title })
      const progress = store.getProgress(postReadingId(articleId))
      setResult((previous) => ({
        scope, data: previous?.scope === scope && previous.data ? previous.data : { store, articleId, progress },
      }))
      const neighbors = await findPostNeighbors(store, articleId, viewerId, feed, fromCache)
      if (!active) return
      setResult((previous) => previous?.scope === scope && previous.data ? {
        scope, data: { store, articleId, progress: previous.data.progress, ...neighbors },
      } : previous)
    }).catch(() => {
      if (active) setResult((previous) => ({ scope, data: previous?.scope === scope ? previous.data : undefined, failed: true }))
    })
    return () => { active = false }
  }, [articleId, feed, fromCache, retry, scope, title, viewerId])
  return {
    data: result?.scope === scope ? result?.data : undefined,
    failed: result?.scope === scope && result?.failed === true,
    reload: () => setRetry((count) => count + 1),
  }
}

type PostReadingLayout = {
  bodyTop: number
  bodyHeight: number
  viewportHeight: number
  headerInset: number
  footerInset: number
  contentHeight: number
  key: string
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max))
const maximum = (layout: PostReadingLayout) => Math.max(0, layout.contentHeight - layout.viewportHeight)
const bodyStart = (layout: PostReadingLayout) => Math.max(0, layout.bodyTop - layout.headerInset)
const bodyEnd = (layout: PostReadingLayout) => bodyStart(layout) + layout.bodyHeight

export function readingScrollOffset(offset: number, layout: PostReadingLayout) {
  return clamp(offset, maximum(layout))
}

export function postReadingPosition(offset: number, layout: PostReadingLayout) {
  const offsetY = readingScrollOffset(offset, layout)
  const start = bodyStart(layout)
  const end = bodyEnd(layout)
  const paragraph = offsetY < start ? beforeBody : offsetY > end ? afterBody : 0
  const fraction = paragraph === beforeBody ? offsetY / Math.max(start, 1)
    : paragraph === afterBody ? (offsetY - end) / Math.max(maximum(layout) - end, 1)
      : (offsetY - start) / Math.max(layout.bodyHeight, 1)
  const position = { offsetY, paragraph, fraction: clamp(fraction, 1), layoutKey: layout.key }
  const visibleBottom = offsetY + layout.viewportHeight - layout.footerInset
  return { position, progress: clamp((visibleBottom - layout.bodyTop) / Math.max(layout.bodyHeight, 1), 1) }
}

export function resumePostReading(position: ReadingLocation | undefined, layout: PostReadingLayout, articleId: number) {
  if (!position || position.offsetY === 0) return 0
  const start = bodyStart(layout)
  const end = bodyEnd(layout)
  if (position.layoutKey === layout.key) return readingScrollOffset(position.offsetY, layout)
  if (!position.layoutKey.startsWith('post:')) {
    const paragraphs = articles[-articleId - 1]?.paragraphs.length ?? 1
    return readingScrollOffset(start + layout.bodyHeight * (position.paragraph + position.fraction) / paragraphs, layout)
  }
  const offset = position.paragraph === beforeBody ? start * position.fraction
    : position.paragraph === afterBody ? end + Math.max(0, maximum(layout) - end) * position.fraction
      : start + layout.bodyHeight * position.fraction
  return readingScrollOffset(offset, layout)
}
