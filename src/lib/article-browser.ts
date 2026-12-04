import { origin } from './api'

const reedHost = new URL(origin).hostname

export function browserDocumentUrl(url: string) {
  const document = new URL(url)
  document.hash = ''
  return document.href
}

export function preloadableArticleUrl(value: string | null | undefined) {
  if (!value) return null
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (url.username || url.password || host === reedHost || host.endsWith(`.${reedHost}`)) return null
    if (!/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/.test(host) || /^\d+(?:\.\d+)+$/.test(host)
      || /\.(?:localhost|local|internal|test)$/.test(host)) return null
    return url.toString()
  } catch {
    return null
  }
}

type Failure = 'network' | 'timeout' | 'process'

export type ArticleBrowserLoad =
  | { phase: 'loading'; progress: number }
  | { phase: 'ready' }
  | { phase: 'failed'; reason: Failure }

type LoadEvent =
  | { type: 'start' }
  | { type: 'progress'; progress: number }
  | { type: 'finish' }
  | { type: 'fail'; reason: Failure }

export const initialBrowserLoad = { phase: 'loading', progress: 0.03 } satisfies ArticleBrowserLoad

export function articleBrowserLoad(state: ArticleBrowserLoad, event: LoadEvent): ArticleBrowserLoad {
  switch (event.type) {
    case 'start': return initialBrowserLoad
    case 'progress': {
      if (state.phase !== 'loading' || !Number.isFinite(event.progress) || event.progress <= state.progress) return state
      const progress = Math.min(0.94, event.progress)
      return progress > state.progress ? { phase: 'loading', progress } : state
    }
    case 'finish': return state.phase === 'loading' ? { phase: 'ready' } : state
    case 'fail': return { phase: 'failed', reason: event.reason }
  }
}
