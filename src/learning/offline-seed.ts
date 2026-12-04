import type { Article, Detail } from '../lib/api'
import seed from './offline-seed-data.json'

// Public entries from /article/today and their matching /article/:id payloads, captured on 2026-12-04.
export const offlineTodayItems: Article[] = seed.items
export const offlineTodayDetails: Detail[] = seed.details
