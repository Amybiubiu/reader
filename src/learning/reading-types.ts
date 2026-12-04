import type { LearningArticle } from './articles'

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

export type ReadingCatalogItem = Omit<LearningArticle, 'paragraphs' | 'glossary'> & {
  progress: ReadingProgress | null
}

export type ReadingArticleDetail = {
  article: LearningArticle
  previous: Pick<LearningArticle, 'id' | 'title'> | null
  next: Pick<LearningArticle, 'id' | 'title'> | null
}

export type NewVocabularyWord = {
  word: string
  meaning: string
  articleId: string
  paragraph: number
  character: number
}

export type VocabularyWord = NewVocabularyWord & {
  articleTitle: string
  collectedAt: number
}

export type ReadingStore = {
  listArticles(): ReadingCatalogItem[]
  getArticle(id: string): ReadingArticleDetail | null
  getProgress(id: string): ReadingProgress | null
  listWords(): VocabularyWord[]
  hasWord(word: string): boolean
  saveWord(operationId: string, word: NewVocabularyWord): void
  deleteWord(operationId: string, normalizedWord: string): void
  saveCheckpoint(checkpoint: ReadingCheckpoint): void
}
