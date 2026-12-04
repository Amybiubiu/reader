import { openDatabaseAsync } from 'expo-sqlite'
import { createReadingStore, initializeReadingDatabase } from './reading-database'
import type { ReadingStore } from './reading-types'

export const isOfflineReadingSupported: boolean = true

let opening: Promise<ReadingStore> | undefined

export function openReadingStore() {
  opening ??= openDatabaseAsync('reed-learning.db').then(async (db) => {
    try {
      await initializeReadingDatabase(db)
      return createReadingStore(db)
    } catch (error) {
      await db.closeAsync().catch(() => {})
      throw error
    }
  }).catch((error: unknown) => {
    opening = undefined
    throw error
  })
  return opening
}
