import type { Article, Detail } from '../lib/api'
import type { FeedSnapshot, PostFeed } from './post-reading'
import type { DailyReadingProgress } from './reading-goal'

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
  resetRevision: number
  location: ReadingLocation
  progress: number
  elapsedMs: number
  daily?: { day: string; fromWord: number; toWord: number; finished: boolean }
  finished: boolean
  updatedAt: number
}

export type ReadingCompletion = { streak: number }
export type ReadingCelebration = { kind: 'article' } | { kind: 'daily'; streak?: number }
export type ReadingCheckpointResult = {
  articleFinished?: boolean
  daily?: DailyReadingProgress
  completion?: ReadingCompletion
}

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

export type VocabularyTerm = { text: string; start: number; meaning: string; kind?: 'passage' }
export type NewVocabularySentence = {
  id: string
  articleId: string
  text: string
  character: number
  offsetY?: number
  edition: 'original' | 'translated'
  term?: VocabularyTerm
}
export type VocabularySentence = Omit<NewVocabularySentence, 'term'> & {
  articleTitle: string
  collectedAt: number
  terms: VocabularyTerm[]
}

export type OfflineArticleAction = {
  article: Article
  recommId?: string
  pending: boolean
  updatedAt: number
} & ({ kind: 'vote'; value: 'like' | 'dislike' | 'none' } | { kind: 'bookmark'; value: boolean })

export type OfflinePostState = Pick<Article, 'liked' | 'disliked' | 'bookmarked' | 'likeCnt'> & {
  readable: boolean
}

export type ReadingStore = {
  getFeed(feed: PostFeed, viewerId?: number): FeedSnapshot | null
  saveFeed(feed: PostFeed, viewerId: number | undefined, snapshot: FeedSnapshot): void
  getPost(id: number, viewerId?: number): Detail | null
  getOfflinePostStates(ids: readonly number[], viewerId?: number): Map<number, OfflinePostState>
  getUnavailableOfflineSources(viewerId?: number): Set<number>
  savePost(detail: Detail, viewerId?: number): void
  savePublicPost(detail: Detail): void
  removePost(id: number, viewerId?: number): void
  readOfflineResource<T>(key: string, viewerId?: number): T | null | undefined
  saveOfflineResource(key: string, value: unknown, viewerId?: number): void
  getArticleActions(viewerId: number): OfflineArticleAction[]
  saveArticleAction(viewerId: number, action: OfflineArticleAction): void
  removeArticleAction(viewerId: number, articleId: number, kind: OfflineArticleAction['kind']): void
  registerPost(article: Article): void
  getProgress(id: string): ReadingProgress | null
  listWords(): VocabularyWord[]
  listVocabularySentences(): VocabularySentence[]
  saveVocabularySentences(operationId: string, sentences: readonly NewVocabularySentence[]): void
  deleteVocabularyTerms(operationId: string, selections: readonly { id: string; term: VocabularyTerm }[]): void
  deleteVocabularySentences(operationId: string, ids: readonly string[]): void
  saveWord(operationId: string, word: NewVocabularyWord): void
  deleteWord(operationId: string, normalizedWord: string): void
  getDailyReadingProgress(): DailyReadingProgress
  clearReadingProgress(): void
  saveCheckpoint(checkpoint: ReadingCheckpoint): ReadingCheckpointResult | undefined
}
