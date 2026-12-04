import type { Article, Detail } from '../lib/api'
import seed from './offline-seed-data.json'
import { detailShardById, loadDetailShard } from './offline-seed-index'
import type { OfflineProfile } from './offline-seed'

type OfflineSeed = { discover: Article[]; today: Article[]; profiles: OfflineProfile[] }
const library = seed as unknown as OfflineSeed

export const offlineFeeds = { today: library.today, discover: library.discover }
export const offlineProfiles = new Map(library.profiles.map((profile) => [profile.userId, profile]))

export function hasOfflineDetail(id: number) {
  return Object.hasOwn(detailShardById, id)
}

export function getOfflineDetail(id: number): Detail | undefined {
  const shard = detailShardById[id]
  return shard === undefined ? undefined : loadDetailShard[shard]?.()[id]
}
