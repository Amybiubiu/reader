import { Asset } from 'expo-asset'
import { Directory, File, Paths } from 'expo-file-system'
import { Image, Platform } from 'react-native'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { escapeArticleHtml } from '../lib/article-body'
import { webUrl } from '../lib/api'
import { offlineSeedAssets } from './offline-seed-assets'

const media = new Directory(Paths.document, 'offline-reading-media')
const maxFileBytes = 6 * 1024 * 1024
const maxDiskBytes = 100 * 1024 * 1024
const listeners = new Set<() => void>()
const downloads = new Map<string, Promise<boolean>>()
let bytesUsed: number | undefined

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function localFile(url: string) {
  // Use two hashes so long CDN query strings can still share a bounded filename.
  let first = 2166136261
  let second = 5381
  for (let index = 0; index < url.length; index++) {
    const code = url.charCodeAt(index)
    first = Math.imul(first ^ code, 16777619)
    second = (Math.imul(second, 33) ^ code) >>> 0
  }
  return new File(media, (first >>> 0).toString(16) + '-' + second.toString(16))
}

function assetId(url: string) {
  return Object.hasOwn(offlineSeedAssets, url) ? offlineSeedAssets[url] : undefined
}

export function offlineImageUri(uri: string | null | undefined) {
  if (!uri) return undefined
  const id = assetId(uri)
  if (id !== undefined) return Image.resolveAssetSource(id)?.uri || uri
  if (!/^https?:/.test(uri)) return uri
  const file = localFile(uri)
  return file.exists ? file.uri : uri
}

let revision = 0

export function useOfflineMediaRevision() {
  return useSyncExternalStore(subscribe, () => revision, () => 0)
}

export function useOfflineImage(uri: string | null | undefined) {
  return useSyncExternalStore(subscribe, () => offlineImageUri(uri), () => uri || undefined)
}

function inlineType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg'
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'png'
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'gif'
  if (bytes[0] === 0x52 && bytes[8] === 0x57) return 'webp'
  if (bytes[4] === 0x66 && bytes[8] === 0x61) return 'avif'
}

export function useOfflineArticleHtml(html: string, images: readonly string[]) {
  const [local, setLocal] = useState<{ html: string; original: string }>()
  useEffect(() => {
    if (!html || !images.length) return
    let live = true
    void Promise.all(images.map(async (url) => {
      try {
        const id = assetId(url)
        const asset = id === undefined ? undefined : Asset.fromModule(id)
        // Android can embed images as drawable resources. The WebView needs a readable file.
        const resource = Platform.OS === 'android' && asset?.localUri && !asset.localUri.includes(':')
          ? Asset.fromURI(asset.localUri) : asset
        const uri = resource ? (await resource.downloadAsync()).localUri : offlineImageUri(url)
        if (!uri?.startsWith('file:')) return
        const file = new File(uri)
        const handle = file.open()
        let type
        try { type = inlineType(handle.readBytes(16)) }
        finally { handle.close() }
        if (type) return [url, 'data:image/' + type + ';base64,' + await file.base64()] as const
      } catch {}
    })).then((result) => {
      if (!live) return
      let replaced = html
      for (const entry of result) if (entry) {
        replaced = replaced.replaceAll('src="' + escapeArticleHtml(entry[0]) + '"',
          'src="' + entry[1] + '" data-offline-src="' + escapeArticleHtml(entry[0]) + '"')
      }
      setLocal({ html: replaced, original: html })
    })
    return () => { live = false }
  }, [html, images])
  // Mount the reading document once, with its final image sources already chosen.
  return !html || !images.length ? html : local?.original === html ? local.html : undefined
}

async function download(url: string, file: File) {
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), 8000)
  try {
    const response = await fetch(url, { signal: timeout.signal })
    if (!response.ok || Number(response.headers.get('content-length')) > maxFileBytes) return false
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length > maxFileBytes || !inlineType(bytes)) return false
    media.create({ idempotent: true, intermediates: true })
    bytesUsed ??= media.list().reduce((total, entry) => total + (entry instanceof File ? entry.size : 0), 0)
    if (bytesUsed + bytes.length > maxDiskBytes) return false
    const temporary = new File(media, file.name + '.part')
    try {
      temporary.create({ overwrite: true })
      temporary.write(bytes)
      temporary.move(file)
      bytesUsed += bytes.length
    } finally {
      const leftover = new File(media, file.name + '.part')
      if (leftover.exists) leftover.delete()
    }
    revision++
    listeners.forEach((listener) => listener())
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function cacheOfflineImages(images: readonly (string | null | undefined)[], signal?: AbortSignal) {
  const urls = [...new Set(images.map((value) => webUrl(value ?? undefined)).filter((url): url is string => !!url))]
  let complete = true
  for (const url of urls) {
    if (signal?.aborted) return false
    if (assetId(url) !== undefined) continue
    const file = localFile(url)
    if (file.exists) continue
    let task = downloads.get(url)
    if (!task) {
      task = download(url, file).finally(() => downloads.delete(url))
      downloads.set(url, task)
    }
    if (!await task) complete = false
  }
  return complete && !signal?.aborted
}
