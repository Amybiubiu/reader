export const learningSchema = `
CREATE TABLE IF NOT EXISTS learning_users (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT UNIQUE NOT NULL,
  salt TEXT NOT NULL,
  password_digest TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS learning_sessions (
  token_digest TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES learning_users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS learning_articles (
  id TEXT PRIMARY KEY NOT NULL,
  sort_order INTEGER NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('technology', 'business', 'culture', 'daily')),
  level TEXT NOT NULL CHECK (level IN ('A2', 'B1', 'B2')),
  description TEXT NOT NULL,
  paragraphs TEXT NOT NULL,
  glossary TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS learning_progress (
  user_id TEXT NOT NULL REFERENCES learning_users(id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES learning_articles(id),
  offset_y REAL NOT NULL,
  paragraph INTEGER NOT NULL,
  fraction REAL NOT NULL CHECK (fraction >= 0 AND fraction <= 1),
  layout_key TEXT NOT NULL,
  max_progress REAL NOT NULL CHECK (max_progress >= 0 AND max_progress <= 1),
  duration_ms INTEGER NOT NULL,
  finished INTEGER NOT NULL CHECK (finished IN (0, 1)),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, article_id)
);
CREATE TABLE IF NOT EXISTS learning_words (
  user_id TEXT NOT NULL REFERENCES learning_users(id) ON DELETE CASCADE,
  word TEXT NOT NULL,
  meaning TEXT NOT NULL,
  article_id TEXT NOT NULL REFERENCES learning_articles(id),
  paragraph INTEGER NOT NULL,
  character INTEGER NOT NULL,
  collected_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, word)
);
CREATE TABLE IF NOT EXISTS learning_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES learning_users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  name TEXT NOT NULL,
  article_id TEXT REFERENCES learning_articles(id),
  ts INTEGER NOT NULL,
  params TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS learning_articles_filter ON learning_articles (category, level, sort_order);
CREATE INDEX IF NOT EXISTS learning_progress_recent ON learning_progress (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS learning_words_recent ON learning_words (user_id, collected_at DESC);
CREATE INDEX IF NOT EXISTS learning_events_pending ON learning_events (user_id, next_attempt_at, ts) WHERE sent_at IS NULL;
`

export const offlinePostSchema = `
CREATE TABLE reading_feed_cache (
  viewer TEXT NOT NULL,
  feed TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (viewer, feed)
);
CREATE TABLE reading_post_cache (
  viewer TEXT NOT NULL,
  article_id INTEGER NOT NULL,
  payload TEXT,
  PRIMARY KEY (viewer, article_id)
);
ALTER TABLE learning_words ADD COLUMN source_offset_y REAL;
ALTER TABLE learning_words ADD COLUMN source_edition TEXT CHECK (source_edition IN ('original', 'translated'));
`

export const readingCheckinSchema = `
CREATE TABLE reading_checkins (
  day TEXT PRIMARY KEY NOT NULL
);
`

export const vocabularySelectionSchema = `
CREATE TABLE reading_vocabulary_sentences (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES learning_users(id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES learning_articles(id),
  edition TEXT NOT NULL CHECK (edition IN ('original', 'translated')),
  sentence TEXT NOT NULL,
  character INTEGER NOT NULL,
  offset_y REAL,
  terms TEXT NOT NULL,
  collected_at INTEGER NOT NULL
);
CREATE INDEX reading_vocabulary_sentences_recent ON reading_vocabulary_sentences (user_id, collected_at DESC);
`

export const readingDailyGoalSchema = `
ALTER TABLE reading_checkins ADD COLUMN goal_achieved INTEGER NOT NULL DEFAULT 0 CHECK (goal_achieved IN (0, 1));
CREATE TABLE reading_daily_articles (
  day TEXT NOT NULL,
  article_id TEXT NOT NULL REFERENCES learning_articles(id),
  words INTEGER NOT NULL DEFAULT 0 CHECK (words >= 0),
  furthest_word INTEGER NOT NULL DEFAULT 0 CHECK (furthest_word >= 0),
  finished INTEGER NOT NULL DEFAULT 0 CHECK (finished IN (0, 1)),
  PRIMARY KEY (day, article_id)
);
`

export const offlineLibrarySchema = `
CREATE TABLE reading_offline_resource (
  viewer TEXT NOT NULL,
  key TEXT NOT NULL,
  payload TEXT,
  PRIMARY KEY (viewer, key)
);
CREATE TABLE reading_article_action (
  viewer TEXT NOT NULL,
  article_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (viewer, article_id, kind)
);
`
