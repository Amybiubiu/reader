import { useEffect, useMemo, useRef, useState } from 'react'
import { Image } from 'react-native'
import { readerDocumentFromHtml, type ReaderBlock, type ReaderDocument, type ReaderDocumentOptions } from '../lib/reader-document'

const imageSizeTimeout = 900
const fallbackAspect = 0.66
const sizeCache = new Map<string, { width: number; height: number } | null>()

type Constraints = {
  contentWidth: number
  maxImageHeight: number
}

function displaySize(block: Extract<ReaderBlock, { type: 'image' }>, constraints: Constraints) {
  const width = block.width && block.width > 0 ? block.width : undefined
  const height = block.height && block.height > 0 ? block.height : undefined
  const available = Math.max(1, constraints.contentWidth)
  if (!width || !height) {
    const fitted = Math.min(available, constraints.maxImageHeight > 0 ? constraints.maxImageHeight / fallbackAspect : available)
    return { width: Math.max(1, fitted), height: Math.max(1, fitted * fallbackAspect) }
  }
  const scale = Math.min(1, available / width, constraints.maxImageHeight > 0 ? constraints.maxImageHeight / height : Infinity)
  return { width: Math.max(1, width * scale), height: Math.max(1, height * scale) }
}

function withImageSizes(document: ReaderDocument, sizes: ReadonlyMap<string, { width: number; height: number } | null>,
  constraints: Constraints): ReaderDocument {
  let changed = false
  const blocks = document.blocks.map((block) => {
    if (block.type !== 'image') return block
    const measured = sizes.get(block.src)
    const natural = block.width && block.height ? { width: block.width, height: block.height } : measured
    const next = natural ? { ...block, ...displaySize({ ...block, ...natural }, constraints) } : block
    if (!block.width || !block.height) changed = true
    return next.width === block.width && next.height === block.height ? block : next
  })
  return changed ? { ...document, blocks } : document
}

function missingImageSources(document: ReaderDocument) {
  return [...new Set(document.blocks.flatMap((block) =>
    block.type === 'image' && !(block.width && block.height) ? [block.src] : []))]
}

function imageSize(uri: string) {
  const cached = sizeCache.get(uri)
  if (cached !== undefined) return Promise.resolve(cached)
  return new Promise<{ width: number; height: number } | null>((resolve) => {
    let settled = false
    const finish = (size: { width: number; height: number } | null) => {
      if (settled) return
      settled = true
      sizeCache.set(uri, size)
      resolve(size)
    }
    const timer = setTimeout(() => finish(null), imageSizeTimeout)
    try {
      Image.getSize(uri, (width, height) => {
        clearTimeout(timer)
        finish(width > 0 && height > 0 ? { width, height } : null)
      }, () => {
        clearTimeout(timer)
        finish(null)
      })
    } catch {
      clearTimeout(timer)
      finish(null)
    }
  })
}

/**
 * Builds the semantic document for the native reader and resolves image display sizes before the
 * body is mounted. Waiting here keeps attachment heights stable, so the article never reflows
 * under the reader after the first measurement.
 */
export function useReaderDocument(html: string | undefined, constraints: Constraints,
  options: ReaderDocumentOptions & { enabled: boolean }) {
  const { contentWidth, maxImageHeight } = constraints
  const { enabled, imageSource } = options
  const build = useMemo(() => {
    if (!enabled || !html) return undefined
    return readerDocumentFromHtml(html, { imageSource })
  }, [enabled, html, imageSource])
  const missing = useMemo(() => build?.document ? missingImageSources(build.document) : [],
    [build])
  const sync = useMemo(() => {
    if (!build?.document || missing.length) return undefined
    return withImageSizes(build.document, sizeCache, { contentWidth, maxImageHeight })
  }, [build, contentWidth, maxImageHeight, missing.length])
  const [measured, setMeasured] = useState<{ document: ReaderDocument; source: ReaderDocument }>()
  const request = useRef(0)

  useEffect(() => {
    const document = build?.document
    if (!document || !missing.length) {
      setMeasured(undefined)
      return
    }
    const revision = ++request.current
    let active = true
    void Promise.all(missing.map(async (uri) => [uri, await imageSize(uri)] as const)).then((entries) => {
      if (!active || request.current !== revision) return
      const sizes = new Map(entries)
      setMeasured({ source: document, document: withImageSizes(document, sizes, { contentWidth, maxImageHeight }) })
    })
    return () => { active = false }
  }, [build, contentWidth, maxImageHeight, missing])

  if (!build) return { pending: false as const, empty: false as const }
  // An HTML body the semantic builder cannot express (for example only images) must
  // hand back to the WebView immediately instead of waiting for a measurement timeout.
  if (!build.document) return { pending: false as const, empty: true as const }
  if (!missing.length) {
    const document = sync ?? withImageSizes(build.document, sizeCache, { contentWidth, maxImageHeight })
    return { pending: false as const, empty: false as const, document, json: JSON.stringify(document) }
  }
  if (measured?.source === build.document) {
    return { pending: false as const, empty: false as const, document: measured.document,
      json: JSON.stringify(measured.document) }
  }
  return { pending: true as const, empty: false as const, document: undefined }
}
