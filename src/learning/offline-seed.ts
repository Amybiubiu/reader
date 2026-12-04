import type { Article, Detail, User } from '../lib/api'

export type OfflineProfile = User & {
  bgImage?: string
  rss?: string[]
  urlKey?: string
  descriptionZh?: string
  initialRating?: number
  rating?: number
  ratingVisible?: boolean
  submitList?: Article[]
}

// Web reads the online feeds and does not load the mobile content bundle.
export const offlineFeeds = { today: [] as Article[], discover: [] as Article[] }
export const offlineProfiles = new Map<number, OfflineProfile>()
export function hasOfflineDetail(_id: number): boolean { return false }
export function getOfflineDetail(_id: number): Detail | undefined { return undefined }
