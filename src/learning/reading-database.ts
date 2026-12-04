import type { SQLiteDatabase } from 'expo-sqlite'
import type { Article, Detail } from '../lib/api'
import { offlineTodayDetails, offlineTodayItems } from './offline-seed'
import { normalizeVocabularyWord, postReadingId, type FeedSnapshot } from './post-reading'
import type { ReadingCompletion, ReadingProgress, ReadingStore, VocabularyWord } from './reading-types'
import { learningSchema, offlinePostSchema, readingCheckinSchema } from './schema'

const localReader = 'device-reader'
const schemaVersion = 3
const seedViewer = 'bundled'

const viewerKey = (viewerId?: number) => viewerId == null ? 'guest' : `user:${viewerId}`
const registerArticleSql = `
  INSERT INTO learning_articles (id, sort_order, title, category, level, description, paragraphs, glossary)
  VALUES (?, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM learning_articles), ?, 'daily', 'B1', '', '[]', '{}')
  ON CONFLICT(id) DO UPDATE SET title = excluded.title WHERE excluded.title <> ''
`
const postCacheSql = `
  INSERT INTO reading_post_cache (viewer, article_id, payload)
  VALUES (?, ?, ?) ON CONFLICT(viewer, article_id) DO UPDATE SET payload = excluded.payload
`
const feedCacheSql = `
  INSERT INTO reading_feed_cache (viewer, feed, payload)
  VALUES (?, ?, ?) ON CONFLICT(viewer, feed) DO UPDATE SET payload = excluded.payload
`

type ReadingDatabase = Pick<SQLiteDatabase, 'execAsync' | 'getFirstAsync' | 'runAsync' |
  'execSync' | 'getAllSync' | 'getFirstSync' | 'runSync' | 'withTransactionAsync'>
type ProgressRow = Omit<ReadingProgress, 'location' | 'finished'> & ReadingProgress['location'] & { finished: 0 | 1 }
type CachedPayload = { payload: string | null }
type WordRow = Omit<VocabularyWord, 'sourceOffsetY' | 'edition'> & {
  sourceOffsetY: number | null
  edition: VocabularyWord['edition'] | null
}
type CheckpointEvent = { revision: number; elapsedMs: number; finished?: boolean }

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
    if (!version?.user_version) {
      await db.execAsync(learningSchema)
      // The device reader is a local foreign-key owner and has no login credentials.
      await db.runAsync(`
        INSERT INTO learning_users (id, username, salt, password_digest)
        VALUES (?, ?, '', 'disabled') ON CONFLICT(id) DO NOTHING
      `, localReader, '@device-reader')
    }
    if ((version?.user_version ?? 0) < 2) {
      await db.execAsync(offlinePostSchema)
      await db.runAsync(feedCacheSql, seedViewer, 'today', JSON.stringify({
        items: offlineTodayItems,
        filteringPending: false,
      } satisfies FeedSnapshot))
      for (const detail of offlineTodayDetails) {
        const { article } = detail
        await db.runAsync(registerArticleSql, postReadingId(article.articleId), article.title ?? '')
        await db.runAsync(postCacheSql, seedViewer, article.articleId, JSON.stringify(detail))
      }
    }
    await db.execAsync(readingCheckinSchema)
    await db.execAsync(`PRAGMA user_version = ${schemaVersion}`)
  })
}

function readingProgress(row: ProgressRow): ReadingProgress {
  const { offsetY, paragraph, fraction, layoutKey, maxProgress, durationMs, finished, updatedAt } = row
  return { location: { offsetY, paragraph, fraction, layoutKey }, maxProgress, durationMs, finished: finished === 1, updatedAt }
}

function recordReadingDay(db: ReadingDatabase, timestamp: number): ReadingCompletion {
  const date = new Date(timestamp)
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-')
  const added = db.runSync('INSERT INTO reading_checkins (day) VALUES (?) ON CONFLICT(day) DO NOTHING', day)
  if (!added.changes) return { streak: 0 }
  const days = db.getFirstSync<{ streak: number }>(`
    WITH RECURSIVE consecutive(day, streak) AS (
      SELECT ?, 1
      UNION ALL
      SELECT checkin.day, consecutive.streak + 1
      FROM consecutive JOIN reading_checkins checkin ON checkin.day = date(consecutive.day, '-1 day')
    )
    SELECT MAX(streak) AS streak FROM consecutive
  `, day)
  return { streak: days?.streak ?? 1 }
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

  function registerPost(article: Article) {
    if (article.articleId > 0) db.runSync(registerArticleSql, postReadingId(article.articleId), article.title ?? '')
  }

  return {
    getFeed(feed, viewerId) {
      const row = db.getFirstSync<CachedPayload>(`
        SELECT payload FROM reading_feed_cache
        WHERE feed = ? AND viewer IN (?, ?)
        ORDER BY viewer = ? DESC LIMIT 1
      `, feed, viewerKey(viewerId), seedViewer, viewerKey(viewerId))
      return row?.payload == null ? null : JSON.parse(row.payload) as FeedSnapshot
    },
    saveFeed(feed, viewerId, snapshot) {
      db.runSync(feedCacheSql, viewerKey(viewerId), feed, JSON.stringify(snapshot))
    },
    getPost(id, viewerId) {
      if (id > 0) {
        const viewer = viewerKey(viewerId)
        const row = db.getFirstSync<CachedPayload>(`
          SELECT payload FROM reading_post_cache
          WHERE article_id = ? AND viewer IN (?, ?)
          ORDER BY viewer = ? DESC LIMIT 1
        `, id, viewer, seedViewer, viewer)
        return row?.payload == null ? null : JSON.parse(row.payload) as Detail
      }
      const row = db.getFirstSync<{ title: string; paragraphs: string }>(`
        SELECT title, paragraphs FROM learning_articles WHERE id = ?
      `, postReadingId(id))
      if (!row) return null
      const paragraphs = JSON.parse(row.paragraphs) as string[]
      return {
        article: { articleId: id, title: row.title, content: paragraphs.join('\n\n'), contentLang: 'en', source: 'Reed' },
      }
    },
    savePost(detail, viewerId) {
      write(() => {
        registerPost(detail.article)
        db.runSync(postCacheSql, viewerKey(viewerId), detail.article.articleId, JSON.stringify(detail))
      })
    },
    removePost(id, viewerId) {
      // An explicit denial masks the bundled article for this viewer.
      db.runSync(postCacheSql, viewerKey(viewerId), id, null)
    },
    registerPost,
    getProgress(id) {
      const row = db.getFirstSync<ProgressRow>(`
        SELECT ${progressColumns} FROM learning_progress p WHERE p.user_id = ? AND p.article_id = ?
      `, localReader, id)
      return row ? readingProgress(row) : null
    },
    listWords() {
      const rows = db.getAllSync<WordRow>(`
        SELECT w.word, w.meaning, w.article_id AS articleId, w.paragraph, w.character,
          w.source_offset_y AS sourceOffsetY, w.source_edition AS edition,
          w.collected_at AS collectedAt, a.title AS articleTitle
        FROM learning_words w JOIN learning_articles a ON a.id = w.article_id
        WHERE w.user_id = ? ORDER BY w.collected_at DESC, w.word
      `, localReader)
      return rows.map(({ sourceOffsetY, edition, ...entry }) => ({
        ...entry, sourceOffsetY: sourceOffsetY ?? undefined, edition: edition ?? undefined,
      }))
    },
    saveWord(operationId, source) {
      const word = normalizeVocabularyWord(source.word)
      const meaning = source.meaning.trim()
      if (!word) throw new Error('A vocabulary word is required')

      const { articleId, paragraph, character, sourceOffsetY, edition } = source
      const ts = Date.now()
      recordWordOperation(operationId, 'word_saved', articleId, ts, { word, meaning, paragraph, character, sourceOffsetY, edition }, () =>
        db.runSync(`
          INSERT INTO learning_words (user_id, word, meaning, article_id, paragraph, character, collected_at, source_offset_y, source_edition)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, word) DO NOTHING
        `, localReader, word, meaning, articleId, paragraph, character, ts, sourceOffsetY ?? null, edition ?? null).changes)
    },
    deleteWord(operationId, normalizedWord) {
      const word = normalizeVocabularyWord(normalizedWord)
      recordWordOperation(operationId, 'word_deleted', null, Date.now(), { word }, () =>
        db.runSync('DELETE FROM learning_words WHERE user_id = ? AND word = ?', localReader, word).changes)
    },
    saveCheckpoint(checkpoint) {
      const { articleId, sessionId, revision, location, progress, finished, updatedAt } = checkpoint
      const { offsetY, paragraph, fraction, layoutKey } = location
      const eventId = `reading:${JSON.stringify([articleId, sessionId])}`
      let completion: ReadingCompletion | undefined
      write(() => {
        const event = db.getFirstSync<{ params: string }>('SELECT params FROM learning_events WHERE event_id = ?', eventId)
        const previous: CheckpointEvent | undefined = event ? JSON.parse(event.params) : undefined
        if (previous && revision <= previous.revision) return
        const newlyFinished = finished && !previous?.finished && db.getFirstSync<{ finished: number }>(
          'SELECT finished FROM learning_progress WHERE user_id = ? AND article_id = ?', localReader, articleId,
        )?.finished !== 1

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

        if (newlyFinished) completion = recordReadingDay(db, updatedAt)
        // One row per reading session is both the local event queue and the applied revision record.
        db.runSync(`
          INSERT INTO learning_events (event_id, user_id, session_id, name, article_id, ts, params)
          VALUES (?, ?, ?, 'reading_checkpoint', ?, ?, ?)
          ON CONFLICT(event_id) DO UPDATE SET ts = excluded.ts, params = excluded.params
        `, eventId, localReader, sessionId, articleId, updatedAt, JSON.stringify({ revision, elapsedMs, location, progress, finished, completion }))
      })
      return completion
    },
  }
}
