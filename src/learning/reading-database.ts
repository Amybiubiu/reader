import type { SQLiteDatabase } from 'expo-sqlite'
import { articles, type LearningArticle } from './articles'
import type { ReadingProgress, ReadingStore, VocabularyWord } from './reading-types'
import { learningSchema } from './schema'

const localReader = 'device-reader'
const schemaVersion = 1

type ReadingDatabase = Pick<SQLiteDatabase, 'execAsync' | 'getFirstAsync' | 'runAsync' |
  'execSync' | 'getAllSync' | 'getFirstSync' | 'runSync' | 'withTransactionAsync'>
type ArticleSummary = Omit<LearningArticle, 'paragraphs' | 'glossary'>
type ArticleRow = ArticleSummary & { paragraphs: string; glossary: string; sortOrder: number }
type ArticleLink = Pick<LearningArticle, 'id' | 'title'>
type ProgressRow = Omit<ReadingProgress, 'location' | 'finished'> & ReadingProgress['location'] & { finished: 0 | 1 }
type CatalogRow = ArticleSummary & (ProgressRow | Record<keyof ProgressRow, null>)
type CheckpointEvent = { revision: number; elapsedMs: number }

const progressColumns = `
  p.offset_y AS offsetY, p.paragraph, p.fraction, p.layout_key AS layoutKey,
  p.max_progress AS maxProgress, p.duration_ms AS durationMs, p.finished, p.updated_at AS updatedAt
`

export async function initializeReadingDatabase(db: ReadingDatabase) {
  await db.execAsync('PRAGMA busy_timeout = 250; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;')
  const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version')
  if (version?.user_version === schemaVersion) return
  if (version && version.user_version > schemaVersion) throw new Error('Unsupported reading database version')

  await db.withTransactionAsync(async () => {
    await db.execAsync(learningSchema)
    // The device reader is a local foreign-key owner and has no login credentials.
    await db.runAsync(`
      INSERT INTO learning_users (id, username, salt, password_digest)
      VALUES (?, ?, '', 'disabled') ON CONFLICT(id) DO NOTHING
    `, localReader, '@device-reader')
    for (const [sortOrder, article] of articles.entries()) {
      await db.runAsync(`
        INSERT INTO learning_articles (id, sort_order, title, category, level, description, paragraphs, glossary)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
      `, article.id, sortOrder, article.title, article.category, article.level, article.description,
      JSON.stringify(article.paragraphs), JSON.stringify(article.glossary))
    }
    await db.execAsync(`PRAGMA user_version = ${schemaVersion}`)
  })
}

function readingProgress(row: ProgressRow): ReadingProgress {
  const { offsetY, paragraph, fraction, layoutKey, maxProgress, durationMs, finished, updatedAt } = row
  return { location: { offsetY, paragraph, fraction, layoutKey }, maxProgress, durationMs, finished: finished === 1, updatedAt }
}

function normalizeWord(word: string) {
  return word.trim().normalize('NFC').toLowerCase().replace(/’/g, "'")
}

export function createReadingStore(db: ReadingDatabase): ReadingStore {
  function write(task: () => void) {
    // Reserve the writer before looking up an operation so the read and write share a snapshot.
    db.execSync('BEGIN IMMEDIATE')
    try {
      task()
      db.execSync('COMMIT')
    } catch (error) {
      db.execSync('ROLLBACK')
      throw error
    }
  }

  function recordWordOperation(operationId: string, name: string, articleId: string | null,
    ts: number, params: object, change: () => number) {
    const eventId = `word:${operationId}`
    write(() => {
      if (db.getFirstSync('SELECT 1 FROM learning_events WHERE event_id = ?', eventId)) return
      const applied = change() > 0
      db.runSync(`
        INSERT INTO learning_events (event_id, user_id, session_id, name, article_id, ts, params)
        VALUES (?, ?, 'device-vocabulary', ?, ?, ?, ?)
      `, eventId, localReader, name, articleId, ts, JSON.stringify({ ...params, applied }))
    })
  }

  return {
    listArticles() {
      const rows = db.getAllSync<CatalogRow>(`
        SELECT a.id, a.title, a.category, a.level, a.description, ${progressColumns}
        FROM learning_articles a
        LEFT JOIN learning_progress p ON p.article_id = a.id AND p.user_id = ?
        ORDER BY a.sort_order
      `, localReader)
      return rows.map((row) => ({
        id: row.id, title: row.title, category: row.category, level: row.level, description: row.description,
        progress: row.updatedAt === null ? null : readingProgress(row),
      }))
    },
    getArticle(id) {
      const row = db.getFirstSync<ArticleRow>(`
        SELECT id, title, category, level, description, paragraphs, glossary, sort_order AS sortOrder
        FROM learning_articles WHERE id = ?
      `, id)
      if (!row) return null
      const { sortOrder, paragraphs, glossary, ...summary } = row
      const previous = db.getFirstSync<ArticleLink>(`
        SELECT id, title FROM learning_articles WHERE sort_order < ? ORDER BY sort_order DESC LIMIT 1
      `, sortOrder)
      const next = db.getFirstSync<ArticleLink>(`
        SELECT id, title FROM learning_articles WHERE sort_order > ? ORDER BY sort_order LIMIT 1
      `, sortOrder)
      return { article: { ...summary, paragraphs: JSON.parse(paragraphs), glossary: JSON.parse(glossary) }, previous, next }
    },
    getProgress(id) {
      const row = db.getFirstSync<ProgressRow>(`
        SELECT ${progressColumns} FROM learning_progress p WHERE p.user_id = ? AND p.article_id = ?
      `, localReader, id)
      return row ? readingProgress(row) : null
    },
    listWords() {
      return db.getAllSync<VocabularyWord>(`
        SELECT w.word, w.meaning, w.article_id AS articleId, w.paragraph, w.character,
          w.collected_at AS collectedAt, a.title AS articleTitle
        FROM learning_words w JOIN learning_articles a ON a.id = w.article_id
        WHERE w.user_id = ? ORDER BY w.collected_at DESC, w.word
      `, localReader)
    },
    hasWord(word) {
      return db.getFirstSync('SELECT 1 FROM learning_words WHERE user_id = ? AND word = ?', localReader, normalizeWord(word)) !== null
    },
    saveWord(operationId, source) {
      const word = normalizeWord(source.word)
      const meaning = source.meaning.trim()
      if (!word || !meaning) throw new Error('A word and its meaning are required')

      const { articleId, paragraph, character } = source
      const ts = Date.now()
      recordWordOperation(operationId, 'word_saved', articleId, ts, { word, meaning, paragraph, character }, () =>
        db.runSync(`
          INSERT INTO learning_words (user_id, word, meaning, article_id, paragraph, character, collected_at)
          VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, word) DO NOTHING
        `, localReader, word, meaning, articleId, paragraph, character, ts).changes)
    },
    deleteWord(operationId, normalizedWord) {
      const word = normalizeWord(normalizedWord)
      recordWordOperation(operationId, 'word_deleted', null, Date.now(), { word }, () =>
        db.runSync('DELETE FROM learning_words WHERE user_id = ? AND word = ?', localReader, word).changes)
    },
    saveCheckpoint(checkpoint) {
      const { articleId, sessionId, revision, location, progress, finished, updatedAt } = checkpoint
      const { offsetY, paragraph, fraction, layoutKey } = location
      const eventId = `reading:${JSON.stringify([articleId, sessionId])}`
      write(() => {
        const event = db.getFirstSync<{ params: string }>('SELECT params FROM learning_events WHERE event_id = ?', eventId)
        const previous: CheckpointEvent | undefined = event ? JSON.parse(event.params) : undefined
        if (previous && revision <= previous.revision) return

        const previousElapsed = previous?.elapsedMs ?? 0
        const elapsedMs = Math.max(previousElapsed, Math.round(checkpoint.elapsedMs))
        const recent = 'excluded.updated_at >= learning_progress.updated_at'
        db.runSync(`
          INSERT INTO learning_progress (
            user_id, article_id, offset_y, paragraph, fraction, layout_key, max_progress, duration_ms, finished, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id, article_id) DO UPDATE SET
            offset_y = CASE WHEN ${recent} THEN excluded.offset_y ELSE learning_progress.offset_y END,
            paragraph = CASE WHEN ${recent} THEN excluded.paragraph ELSE learning_progress.paragraph END,
            fraction = CASE WHEN ${recent} THEN excluded.fraction ELSE learning_progress.fraction END,
            layout_key = CASE WHEN ${recent} THEN excluded.layout_key ELSE learning_progress.layout_key END,
            max_progress = MAX(learning_progress.max_progress, excluded.max_progress),
            duration_ms = learning_progress.duration_ms + excluded.duration_ms,
            finished = MAX(learning_progress.finished, excluded.finished),
            updated_at = MAX(learning_progress.updated_at, excluded.updated_at)
        `, localReader, articleId, offsetY, paragraph, fraction, layoutKey, finished ? 1 : progress,
        elapsedMs - previousElapsed, finished ? 1 : 0, updatedAt)

        // One row per reading session is both the local event queue and the applied revision record.
        db.runSync(`
          INSERT INTO learning_events (event_id, user_id, session_id, name, article_id, ts, params)
          VALUES (?, ?, ?, 'reading_checkpoint', ?, ?, ?)
          ON CONFLICT(event_id) DO UPDATE SET ts = excluded.ts, params = excluded.params
        `, eventId, localReader, sessionId, articleId, updatedAt, JSON.stringify({ revision, elapsedMs, location, progress, finished }))
      })
    },
  }
}
