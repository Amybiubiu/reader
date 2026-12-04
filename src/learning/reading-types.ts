import type { Article, Detail } from '../lib/api'
import type { FeedSnapshot, PostFeed } from './post-reading'

export type ReadingLocation = {
  offsetY: number
  paragraph: number
  fraction: number
  layoutKey: string
}

export type ReadingProgress = {
  location: ReadingLocation
  maxProgress: number
  durationMs: number
  finished: boolean
  updatedAt: number
}

export type ReadingCheckpoint = {
  articleId: string
  sessionId: string
  revision: number
  location: ReadingLocation
  progress: number
  elapsedMs: number
  finished: boolean
  updatedAt: number
}

export type ReadingCompletion = { streak: number }

export type NewVocabularyWord = {
  word: string
  meaning: string
  articleId: string
  paragraph: number
  character: number
  sourceOffsetY?: number
  edition?: 'original' | 'translated'
}

export type VocabularyWord = NewVocabularyWord & {
  articleTitle: string
  collectedAt: number
}

export type ReadingStore = {
  getFeed(feed: PostFeed, viewerId?: number): FeedSnapshot | null
  saveFeed(feed: PostFeed, viewerId: number | undefined, snapshot: FeedSnapshot): void
  getPost(id: number, viewerId?: number): Detail | null
  savePost(detail: Detail, viewerId?: number): void
  removePost(id: number, viewerId?: number): void
  registerPost(article: Article): void
  getProgress(id: string): ReadingProgress | null
  listWords(): VocabularyWord[]
  saveWord(operationId: string, word: NewVocabularyWord): void
  deleteWord(operationId: string, normalizedWord: string): void
  saveCheckpoint(checkpoint: ReadingCheckpoint): ReadingCompletion | undefined
}
