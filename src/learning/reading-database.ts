import type { SQLiteDatabase } from 'expo-sqlite'
import { DomUtils, parseDocument } from 'htmlparser2'
import type { Article, Detail } from '../lib/api'
import { getOfflineDetail } from './offline-seed'
import { articleIdForReadingId, normalizeVocabularyWord, postReadingId, type FeedSnapshot } from './post-reading'
import type { ReadingCheckpointResult, ReadingCompletion, ReadingProgress, ReadingStore, VocabularySentence, VocabularyTerm, VocabularyWord } from './reading-types'
import { hasMetDailyReadingGoal, readingDay, type DailyReadingProgress } from './reading-goal'
import { getReadingResetRevision, notifyReadingReset } from './reading-reset'
import { learningSchema, offlinePostSchema, readingCheckinSchema, readingDailyGoalSchema, vocabularySelectionSchema, offlineLibrarySchema } from './schema'
import { vocabularyContexts, vocabularySentenceId, vocabularyTerm } from './vocabulary-context'

const localReader = 'device-reader'
const schemaVersion = 6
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

    }
    if ((version?.user_version ?? 0) < 3) await db.execAsync(readingCheckinSchema)
    if ((version?.user_version ?? 0) < 4) {
      await db.execAsync(vocabularySelectionSchema)
      migrateWordNotebook(db)
    }
    if ((version?.user_version ?? 0) < 5) await db.execAsync(readingDailyGoalSchema)
    await db.execAsync(offlineLibrarySchema)
    await db.execAsync(`PRAGMA user_version = ${schemaVersion}`)
  })
}

function migrateWordNotebook(db: ReadingDatabase) {
  const rows = db.getAllSync<{
    word: string; meaning: string; articleId: string; character: number; offsetY: number | null;
    edition: VocabularySentence['edition'] | null; collectedAt: number
  }>(`SELECT word, meaning, article_id AS articleId, character, source_offset_y AS offsetY,
    source_edition AS edition, collected_at AS collectedAt FROM learning_words WHERE user_id = ?`, localReader)
  for (const row of rows) {
    const apiId = articleIdForReadingId(row.articleId)
    const cached = apiId != null && apiId > 0
      ? db.getFirstSync<CachedPayload>(`SELECT payload FROM reading_post_cache WHERE article_id = ? AND payload IS NOT NULL
        ORDER BY viewer = 'bundled' DESC LIMIT 1`, apiId)?.payload : undefined
    const article: Article | undefined = cached ? (JSON.parse(cached) as Detail).article : undefined
    const edition = row.edition ?? 'original'
    const source = edition === 'translated' ? article?.translatedContentZh
      : article?.htmlContent || article?.content
    const text = source ? DomUtils.textContent(parseDocument(source)) : ''
    const at = text.slice(row.character, row.character + row.word.length)
    const character = normalizeVocabularyWord(at) === row.word ? row.character : text.toLowerCase().indexOf(row.word)
    const hit = character >= 0
      ? { word: text.slice(character, character + row.word.length), character, offsetY: row.offsetY ?? 0, context: { text, character: 0 } }
      : { word: row.word, character: row.character, offsetY: row.offsetY ?? 0 }
    const [sentence] = vocabularyContexts(hit)
    const term = vocabularyTerm(hit, sentence)
    const id = vocabularySentenceId(row.articleId, edition, sentence)
    const previous = db.getFirstSync<{ terms: string }>('SELECT terms FROM reading_vocabulary_sentences WHERE id = ?', id)
    const terms: VocabularyTerm[] = previous ? JSON.parse(previous.terms) : []
    if (term && !terms.some(({ start, text }) => start === term.start && text === term.text)) terms.push({ ...term, meaning: row.meaning })
    db.runSync(`
      INSERT INTO reading_vocabulary_sentences (id, user_id, article_id, edition, sentence, character, offset_y, terms, collected_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET terms = excluded.terms,
        collected_at = MAX(reading_vocabulary_sentences.collected_at, excluded.collected_at)
    `, id, localReader, row.articleId, edition, sentence.text, sentence.character, row.offsetY, JSON.stringify(terms), row.collectedAt)
  }
}

function readingProgress(row: ProgressRow): ReadingProgress {
  const { offsetY, paragraph, fraction, layoutKey, maxProgress, durationMs, finished, updatedAt } = row
  return { location: { offsetY, paragraph, fraction, layoutKey }, maxProgress, durationMs, finished: finished === 1, updatedAt }
}

function dailyReadingProgress(db: ReadingDatabase, day: string): DailyReadingProgress {
  const totals = db.getFirstSync<{ articles: number; words: number; checkedIn: number }>(`
    SELECT COALESCE(SUM(finished), 0) AS articles, COALESCE(SUM(words), 0) AS words,
      EXISTS(SELECT 1 FROM reading_checkins WHERE day = ? AND goal_achieved = 1) AS checkedIn
    FROM reading_daily_articles WHERE day = ?
  `, day, day)
  const progress = { articles: totals?.articles ?? 0, words: totals?.words ?? 0 }
  return { ...progress, checkedIn: totals?.checkedIn === 1 && hasMetDailyReadingGoal(progress) }
}

function recordReadingDay(db: ReadingDatabase, day: string): ReadingCompletion {
  db.runSync(`
    INSERT INTO reading_checkins (day, goal_achieved) VALUES (?, 1)
    ON CONFLICT(day) DO UPDATE SET goal_achieved = 1 WHERE goal_achieved = 0
  `, day)
  const days = db.getFirstSync<{ streak: number }>(`
    WITH RECURSIVE consecutive(day, streak) AS (
      SELECT ?, 1
      UNION ALL
      SELECT checkin.day, consecutive.streak + 1
      FROM consecutive JOIN reading_checkins checkin ON checkin.day = date(consecutive.day, '-1 day')
      WHERE checkin.goal_achieved = 1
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
        const row = db.getFirstSync<CachedPayload & { viewer: string }>(`
          SELECT viewer, payload FROM reading_post_cache
          WHERE article_id = ? AND viewer IN (?, 'public', ?)
          ORDER BY CASE viewer WHEN ? THEN 0 WHEN 'public' THEN 1 ELSE 2 END LIMIT 1
        `, id, viewer, seedViewer, viewer)
        if (row && row.viewer !== seedViewer) return row.payload == null ? null : JSON.parse(row.payload) as Detail
        return getOfflineDetail(id) ?? (row?.payload == null ? null : JSON.parse(row.payload) as Detail)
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
    getOfflinePostStates(ids, viewerId) {
      const rows = db.getAllSync<{
        articleId: number; readable: number; liked: number | null; disliked: number | null
        bookmarked: number | null; likeCnt: number | null
      }>(`
        SELECT article_id AS articleId,
          CASE WHEN payload IS NULL THEN 0 ELSE
            lower(replace(json_extract(payload, '$.article.contentLang'), '_', '-')) GLOB 'en-*'
              OR lower(json_extract(payload, '$.article.contentLang')) = 'en'
          END AND COALESCE(json_extract(payload, '$.article.mod'), '') NOT IN ('pending', 'rejected', 'degraded')
            AND (length(trim(COALESCE(json_extract(payload, '$.article.content'), ''))) > 0
              OR length(trim(COALESCE(json_extract(payload, '$.article.htmlContent'), ''))) > 0) AS readable,
          json_extract(payload, '$.article.liked') AS liked,
          json_extract(payload, '$.article.disliked') AS disliked,
          json_extract(payload, '$.article.bookmarked') AS bookmarked,
          json_extract(payload, '$.article.likeCnt') AS likeCnt
        FROM reading_post_cache
        WHERE viewer = ? AND article_id IN (SELECT value FROM json_each(?))
      `, viewerKey(viewerId), JSON.stringify(ids))
      return new Map(rows.map(({ articleId, readable, liked, disliked, bookmarked, likeCnt }) => [articleId, {
        readable: !!readable, liked: liked == null ? undefined : !!liked, disliked: disliked == null ? undefined : !!disliked,
        bookmarked: bookmarked == null ? undefined : !!bookmarked, likeCnt: likeCnt ?? undefined,
      }]))
    },
    getUnavailableOfflineSources(viewerId) {
      const rows = db.getAllSync<{ key: string }>(`
        SELECT key FROM reading_offline_resource WHERE viewer = ?
        AND ((key GLOB 'blocked:*' AND payload = 'true') OR (key GLOB 'profile:*' AND payload IS NULL))
      `, viewerKey(viewerId))
      return new Set(rows.map(({ key }) => Number(key.slice(key.indexOf(':') + 1))))
    },
    savePost(detail, viewerId) {
      write(() => {
        registerPost(detail.article)
        db.runSync(postCacheSql, viewerKey(viewerId), detail.article.articleId, JSON.stringify(detail))
      })
    },
    savePublicPost(detail) {
      write(() => {
        registerPost(detail.article)
        db.runSync(postCacheSql, 'public', detail.article.articleId, JSON.stringify(detail))
      })
    },
    removePost(id, viewerId) {
      // An explicit denial masks the bundled article for this viewer.
      db.runSync(postCacheSql, viewerKey(viewerId), id, null)
    },
    readOfflineResource<T>(key: string, viewerId?: number) {
      const row = db.getFirstSync<CachedPayload>('SELECT payload FROM reading_offline_resource WHERE viewer = ? AND key = ?',
        viewerKey(viewerId), key)
      return row ? (row.payload === null ? null : JSON.parse(row.payload) as T) : undefined
    },
    saveOfflineResource(key, value, viewerId) {
      db.runSync(`INSERT INTO reading_offline_resource (viewer, key, payload) VALUES (?, ?, ?)
        ON CONFLICT(viewer, key) DO UPDATE SET payload = excluded.payload`,
      viewerKey(viewerId), key, value === null ? null : JSON.stringify(value))
    },
    getArticleActions(viewerId) {
      return db.getAllSync<{ payload: string }>('SELECT payload FROM reading_article_action WHERE viewer = ?', viewerKey(viewerId))
        .map(({ payload }) => JSON.parse(payload))
    },
    saveArticleAction(viewerId, action) {
      db.runSync(`INSERT INTO reading_article_action (viewer, article_id, kind, payload) VALUES (?, ?, ?, ?)
        ON CONFLICT(viewer, article_id, kind) DO UPDATE SET payload = excluded.payload`,
      viewerKey(viewerId), action.article.articleId, action.kind, JSON.stringify(action))
    },
    removeArticleAction(viewerId, articleId, kind) {
      db.runSync('DELETE FROM reading_article_action WHERE viewer = ? AND article_id = ? AND kind = ?',
        viewerKey(viewerId), articleId, kind)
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
    listVocabularySentences() {
      return db.getAllSync<Omit<VocabularySentence, 'terms' | 'offsetY'> & { terms: string; offsetY: number | null }>(`
        SELECT v.id, v.article_id AS articleId, a.title AS articleTitle, v.sentence AS text, v.character,
          v.edition, v.offset_y AS offsetY, v.terms, v.collected_at AS collectedAt
        FROM reading_vocabulary_sentences v JOIN learning_articles a ON a.id = v.article_id
        WHERE v.user_id = ? ORDER BY v.collected_at DESC, v.id
      `, localReader).map(({ terms, offsetY, ...sentence }) => ({
        ...sentence, terms: JSON.parse(terms) as VocabularyTerm[], offsetY: offsetY ?? undefined,
      }))
    },
    saveVocabularySentences(operationId, sentences) {
      const now = Date.now()
      recordWordOperation(operationId, 'vocabulary_sentences_saved', sentences[0]?.articleId ?? null, now, { sentences }, () =>
        sentences.reduce((changes, { id, articleId, text, character, offsetY, edition, term }) => {
          const previous = db.getFirstSync<{ terms: string }>('SELECT terms FROM reading_vocabulary_sentences WHERE id = ?', id)
          const terms: VocabularyTerm[] = previous ? JSON.parse(previous.terms) : []
          if (previous && !terms.length && term && term.kind !== 'passage') {
            terms.push({ text, start: 0, meaning: '', kind: 'passage' })
          }
          if (term && !terms.some((entry) => entry.kind === term.kind && entry.start === term.start && entry.text === term.text)) {
            terms.push(term)
          }
          return changes + db.runSync(`
            INSERT INTO reading_vocabulary_sentences (id, user_id, article_id, edition, sentence, character, offset_y, terms, collected_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET terms = excluded.terms WHERE terms <> excluded.terms
          `, id, localReader, articleId, edition, text, character, offsetY ?? null, JSON.stringify(terms), now).changes
        }, 0))
    },
    deleteVocabularyTerms(operationId, selections) {
      recordWordOperation(operationId, 'vocabulary_terms_deleted', null, Date.now(), { selections }, () =>
        selections.reduce((changes, { id, term }) => {
          const previous = db.getFirstSync<{ terms: string; sentence: string }>(
            'SELECT terms, sentence FROM reading_vocabulary_sentences WHERE user_id = ? AND id = ?', localReader, id)
          if (!previous) return changes
          const terms = JSON.parse(previous.terms) as VocabularyTerm[]
          const kept = terms.filter((entry) => entry.kind !== term.kind || entry.start !== term.start || entry.text !== term.text)
          const legacyPassage = !terms.length && term.kind === 'passage' && term.start === 0 && term.text === previous.sentence
          if (!legacyPassage && terms.length === kept.length) return changes
          return changes + (kept.length
            ? db.runSync('UPDATE reading_vocabulary_sentences SET terms = ? WHERE user_id = ? AND id = ?', JSON.stringify(kept), localReader, id)
            : db.runSync('DELETE FROM reading_vocabulary_sentences WHERE user_id = ? AND id = ?', localReader, id)).changes
        }, 0))
    },
    deleteVocabularySentences(operationId, ids) {
      recordWordOperation(operationId, 'vocabulary_sentences_deleted', null, Date.now(), { ids }, () =>
        ids.reduce((changes, id) => changes + db.runSync(
          'DELETE FROM reading_vocabulary_sentences WHERE user_id = ? AND id = ?', localReader, id).changes, 0))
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
    getDailyReadingProgress() {
      return dailyReadingProgress(db, readingDay())
    },
    clearReadingProgress() {
      write(() => {
        db.runSync('DELETE FROM learning_progress WHERE user_id = ?', localReader)
        db.runSync("DELETE FROM learning_events WHERE user_id = ? AND name = 'reading_checkpoint'", localReader)
        db.execSync('DELETE FROM reading_daily_articles; DELETE FROM reading_checkins;')
      })
      notifyReadingReset()
    },
    saveCheckpoint(checkpoint) {
      // A reader still mounted behind Settings may try to flush its former position on unmount.
      if (checkpoint.resetRevision !== getReadingResetRevision()) return
      const { articleId, sessionId, revision, location, progress, finished, updatedAt, daily } = checkpoint
      const { offsetY, paragraph, fraction, layoutKey } = location
      const eventId = `reading:${JSON.stringify([articleId, sessionId])}`
      let result: ReadingCheckpointResult | undefined
      write(() => {
        const event = db.getFirstSync<{ params: string }>('SELECT params FROM learning_events WHERE event_id = ?', eventId)
        const previous: CheckpointEvent | undefined = event ? JSON.parse(event.params) : undefined
        if (previous && revision <= previous.revision) return
        const articleFinished = finished && !previous?.finished && !db.getFirstSync(
          'SELECT 1 FROM learning_progress WHERE user_id = ? AND article_id = ? AND finished = 1', localReader, articleId,
        )
        if (articleFinished) result = { articleFinished: true }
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

        if (daily && (daily.finished || daily.toWord > daily.fromWord)) {
          const { day, fromWord, toWord, finished: finishedForDay } = daily
          const previousDaily = dailyReadingProgress(db, day)
          const saved = db.runSync(`
            INSERT INTO reading_daily_articles (day, article_id, words, furthest_word, finished)
            VALUES (?, ?, MAX(0, ? - ?), ?, ?)
            ON CONFLICT(day, article_id) DO UPDATE SET
              words = reading_daily_articles.words + MAX(0, excluded.furthest_word - MAX(reading_daily_articles.furthest_word, ?)),
              furthest_word = MAX(reading_daily_articles.furthest_word, excluded.furthest_word),
              finished = MAX(reading_daily_articles.finished, excluded.finished)
            WHERE excluded.furthest_word > reading_daily_articles.furthest_word OR excluded.finished > reading_daily_articles.finished
          `, day, articleId, toWord, fromWord, toWord, finishedForDay ? 1 : 0, fromWord)
          if (saved.changes) {
            const totals = dailyReadingProgress(db, day)
            const completion = !previousDaily.checkedIn && hasMetDailyReadingGoal(totals)
              ? recordReadingDay(db, day) : undefined
            result = { ...result, daily: completion ? { ...totals, checkedIn: true } : totals, completion }
          }
        }
        // One row per reading session is both the local event queue and the applied revision record.
        db.runSync(`
          INSERT INTO learning_events (event_id, user_id, session_id, name, article_id, ts, params)
          VALUES (?, ?, ?, 'reading_checkpoint', ?, ?, ?)
          ON CONFLICT(event_id) DO UPDATE SET ts = excluded.ts, params = excluded.params
        `, eventId, localReader, sessionId, articleId, updatedAt, JSON.stringify({ revision, elapsedMs, location, progress, finished }))
      })
      return result
    },
  }
}
