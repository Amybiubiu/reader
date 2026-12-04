import type { ReadingStore } from './reading-types'

// The browser build does not load the native SQLite module.
export const isOfflineReadingSupported: boolean = false

export function openReadingStore(): Promise<ReadingStore> {
  return Promise.reject(new Error('Offline reading requires the mobile app'))
}
