export function offlineImageUri(uri: string | null | undefined): string | undefined {
  return uri || undefined
}

export const useOfflineImage = offlineImageUri

export function useOfflineMediaRevision() { return 0 }

export function useOfflineArticleHtml(html: string, _images: readonly string[]): string {
  return html
}

export async function cacheOfflineImages(_images: readonly (string | null | undefined)[], _signal?: AbortSignal): Promise<boolean> {
  return false
}
