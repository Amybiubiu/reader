import type { Element, Node as DomNode } from 'domhandler'
import { DomUtils, parseDocument } from 'htmlparser2'
import { readerUrl } from './article-body'

// The reader document is deliberately semantic: it describes what the article says, never which
// typeface, size, colour or spacing the reader should use. Native rendering maps it to fonts and
// paragraph styles, which keeps the document reusable for the WebView fallback and future layouts.
export type ReaderRun = {
  text: string
  /** UTF-16 offset into ReaderDocument.text, used for vocabulary anchors and highlights. */
  source: number
  strong?: boolean
  emphasis?: boolean
  code?: boolean
  link?: string
  underline?: boolean
  strike?: boolean
  highlight?: boolean
  superscript?: boolean
  subscript?: boolean
  /** `<small>` — the browser renders it at roughly 0.83em. */
  small?: boolean
  /** `<big>` — the browser renders it at roughly 1.2em. */
  big?: boolean
  /** Furigana-style annotation drawn above the base text. Not part of `ReaderDocument.text`. */
  ruby?: string
}

export type ReaderListItem = {
  level: number
  runs: ReaderRun[]
}

export type ReaderTableCell = {
  runs: ReaderRun[]
  /** `<th>` — the native table draws these semibold on the elevated background. */
  header?: boolean
  /** HTML spans, already clamped by the builder. */
  colSpan?: number
  rowSpan?: number
}

export type ReaderTableRow = {
  cells: ReaderTableCell[]
}

export type ReaderBlock =
  | { type: 'paragraph'; runs: ReaderRun[]; indent?: 'definition' }
  | { type: 'heading'; level: 2 | 3; runs: ReaderRun[] }
  | { type: 'quote'; paragraphs: ReaderRun[][] }
  | { type: 'list'; ordered: boolean; start: number; items: ReaderListItem[] }
  | { type: 'table'; rows: ReaderTableRow[]; caption?: ReaderRun[] }
  | { type: 'code'; text: string; source: number }
  | { type: 'rule' }
  | {
    type: 'image'
    src: string
    originalSrc?: string
    alt?: string
    width?: number
    height?: number
    caption?: ReaderRun[]
  }

export type ReaderDocument = {
  version: 1
  /** Flat text in reading order. Every run points into it with `source`. */
  text: string
  blocks: ReaderBlock[]
}

export type ReaderDocumentOptions = {
  /** Resolve a sanitized image URL to the source the native image loader should read. */
  imageSource?: (src: string, original?: string) => string
}

export type ReaderDocumentResult = {
  document?: ReaderDocument
}

type HtmlNode = DomNode
type HtmlElement = Element
type Style = Pick<ReaderRun, 'strong' | 'emphasis' | 'code' | 'link' | 'underline' | 'strike' | 'highlight'
  | 'superscript' | 'subscript' | 'small' | 'big'>
type DraftRun = Omit<ReaderRun, 'source'>
type DraftItem = { level: number; runs: DraftRun[] }
type DraftCell = { runs: DraftRun[]; header?: boolean; colSpan?: number; rowSpan?: number }
type DraftRow = { cells: DraftCell[] }
type DraftBlock =
  | { type: 'paragraph'; runs: DraftRun[]; indent?: 'definition' }
  | { type: 'heading'; level: 2 | 3; runs: DraftRun[] }
  | { type: 'quote'; paragraphs: DraftRun[][] }
  | { type: 'list'; ordered: boolean; start: number; items: DraftItem[] }
  | { type: 'table'; rows: DraftRow[]; caption?: DraftRun[] }
  | { type: 'code'; text: string }
  | { type: 'rule' }
  | {
    type: 'image'
    src: string
    originalSrc?: string
    alt?: string
    width?: number
    height?: number
    caption?: DraftRun[]
  }

type Context = {
  imageSource?: ReaderDocumentOptions['imageSource']
}

const emptyStyle: Style = {}
const blockTags = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ul', 'ol', 'pre',
  'figure', 'table', 'hr', 'dl', 'dt', 'dd'])
const inlineTags = new Set(['a', 'abbr', 'b', 'br', 'code', 'del', 'em', 'i', 'mark', 'rp', 'rt', 'ruby',
  's', 'span', 'strike', 'strong', 'sub', 'sup', 'u'])
const discardTags = new Set(['script', 'style', 'noscript', 'template', 'svg', 'math', 'iframe', 'video',
  'audio', 'object', 'embed', 'canvas', 'form', 'input', 'button', 'select', 'textarea'])

function isTag(node: HtmlNode): node is HtmlElement {
  return DomUtils.isTag(node)
}

function tagName(node: HtmlElement) {
  return node.name.toLowerCase()
}

function styleFor(tag: string, style: Style, node: HtmlElement): Style {
  switch (tag) {
    case 'a': {
      const href = readerUrl(node.attribs.href)
      return href ? { ...style, link: href } : style
    }
    case 'b':
    case 'strong':
      return { ...style, strong: true }
    case 'em':
    case 'i':
      return { ...style, emphasis: true }
    case 'code':
      return { ...style, code: true }
    case 'u':
      return { ...style, underline: true }
    case 's':
    case 'strike':
    case 'del':
      return { ...style, strike: true }
    case 'mark':
      return { ...style, highlight: true }
    case 'sup':
      return { ...style, superscript: true, subscript: false }
    case 'sub':
      return { ...style, subscript: true, superscript: false }
    case 'small':
      return { ...style, small: true }
    case 'big':
      return { ...style, big: true }
    default:
      return style
  }
}

function normalizeText(value: string) {
  return value.replace(/[\t\n\f\r ]+/g, ' ')
}

function sameStyle(a: Style, b: Style) {
  return a.strong === b.strong && a.emphasis === b.emphasis && a.code === b.code && a.link === b.link
    && a.underline === b.underline && a.strike === b.strike && a.highlight === b.highlight
    && a.superscript === b.superscript && a.subscript === b.subscript
    && a.small === b.small && a.big === b.big
}

class InlineCollector {
  private runs: DraftRun[] = []

  get empty() {
    return !this.runs.length
  }

  appendText(value: string, style: Style, preserve = false) {
    if (!value) return
    let text = preserve ? value : normalizeText(value)
    if (!text) return
    if (!preserve) {
      if (!this.runs.length || /\s$/.test(this.runs[this.runs.length - 1].text)) text = text.replace(/^ +/, '')
      if (!text) return
    }
    this.push(text, style)
  }

  appendBreak(style: Style) {
    this.trimTrailingSpace()
    this.push('\n', style)
  }

  appendRubyRun(run: DraftRun, annotation: string) {
    if (!run.text) return
    this.push(run.text, run, annotation || run.ruby)
  }

  private push(text: string, style: Style, ruby?: string) {
    if (!text) return
    const last = this.runs[this.runs.length - 1]
    if (last && sameStyle(last, style) && last.ruby === ruby) {
      last.text += text
      return
    }
    this.runs.push({ text, ...style, ...(ruby ? { ruby } : {}) })
  }

  private trimTrailingSpace() {
    const last = this.runs[this.runs.length - 1]
    if (!last) return
    last.text = last.text.replace(/[ \t]+$/, '')
    if (!last.text) this.runs.pop()
  }

  finish(): DraftRun[] {
    this.trimTrailingSpace()
    return this.runs
  }
}

/**
 * Base text of a ruby element. Annotation nodes (`rt`, `rp`) never reach the reading text, so
 * anchor offsets and vocabulary lookup only see the characters the reader actually reads.
 */
function collectRubyBase(nodes: readonly HtmlNode[], collector: InlineCollector, style: Style,
  context: Context, preserve: boolean) {
  for (const node of nodes) {
    if (DomUtils.isText(node)) {
      collector.appendText(node.data, style, preserve)
      continue
    }
    if (!isTag(node)) continue
    const tag = tagName(node)
    if (discardTags.has(tag) || tag === 'rt' || tag === 'rp') continue
    if (tag === 'br') {
      collector.appendBreak(style)
      continue
    }
    if (tag === 'img') continue
    if (tag === 'ruby') {
      collectRubyBase(node.children, collector, style, context, preserve)
      continue
    }
    collectRubyBase(node.children, collector, styleFor(tag, style, node), context, preserve)
  }
}

function rubyAnnotation(node: HtmlElement) {
  let text = ''
  function walk(nodes: readonly HtmlNode[]) {
    for (const child of nodes) {
      if (!isTag(child)) continue
      const tag = tagName(child)
      if (tag === 'rt') text += DomUtils.textContent(child)
      else if (tag !== 'rp' && tag !== 'ruby') walk(child.children)
    }
  }
  walk(node.children)
  return normalizeText(text).trim()
}

function collectInline(nodes: readonly HtmlNode[], collector: InlineCollector, style: Style, context: Context,
  preserve = false) {
  for (const node of nodes) {
    if (DomUtils.isText(node)) {
      collector.appendText(node.data, style, preserve)
      continue
    }
    if (!isTag(node)) continue
    const tag = tagName(node)
    if (discardTags.has(tag) || tag === 'rt' || tag === 'rp') continue
    if (tag === 'br') {
      collector.appendBreak(style)
      continue
    }
    if (tag === 'img') continue
    if (tag === 'ruby') {
      const base = new InlineCollector()
      collectRubyBase(node.children, base, style, context, preserve)
      const annotation = rubyAnnotation(node)
      for (const run of base.finish()) collector.appendRubyRun(run, annotation)
      continue
    }
    const next = styleFor(tag, style, node)
    collectInline(node.children, collector, next, context, preserve)
  }
}

function inlineRuns(nodes: readonly HtmlNode[], context: Context, style: Style = emptyStyle, preserve = false) {
  const collector = new InlineCollector()
  collectInline(nodes, collector, style, context, preserve)
  return collector.finish()
}

function numberAttribute(value: string | undefined) {
  if (!value) return undefined
  const match = value.match(/^\s*(\d{1,5})(?:px)?\s*$/i)
  return match ? Number(match[1]) : undefined
}

function imageBlock(node: HtmlElement, caption: readonly HtmlNode[] | undefined, context: Context,
  style: Style = emptyStyle): DraftBlock | undefined {
  const src = node.attribs.src
  if (!src) return undefined
  // Keep the URL the gallery and web reader use; `src` may resolve to a bundled or cached file.
  const original = node.attribs['data-offline-src'] || src
  const resolved = context.imageSource ? context.imageSource(src, original) : src
  if (!resolved) return undefined
  const width = numberAttribute(node.attribs.width)
  const height = numberAttribute(node.attribs.height)
  const alt = node.attribs.alt?.trim() || undefined
  return {
    type: 'image',
    src: resolved,
    ...(original && original !== resolved ? { originalSrc: original } : {}),
    ...(alt ? { alt } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    ...(caption?.length ? { caption: inlineRuns(caption, context, style) } : {}),
  }
}

function figureBlock(node: HtmlElement, context: Context): DraftBlock | undefined {
  let image: HtmlElement | undefined
  let caption: HtmlElement | undefined
  for (const child of node.children) {
    if (!isTag(child)) continue
    const tag = tagName(child)
    if (tag === 'img') image = child
    else if (tag === 'figcaption') caption = child
  }
  if (!image) return undefined
  return imageBlock(image, caption?.children, context)
}

function codeText(node: HtmlElement) {
  let text = ''
  function walk(nodes: readonly HtmlNode[]) {
    for (const child of nodes) {
      if (DomUtils.isText(child)) text += child.data
      else if (isTag(child)) {
        if (tagName(child) === 'br') text += '\n'
        else walk(child.children)
      }
    }
  }
  walk(node.children)
  return text.replace(/\r\n?/g, '\n').replace(/^\n/, '').replace(/\s+$/, '')
}

function listItems(node: HtmlElement, level: number, context: Context): DraftItem[] {
  const items: DraftItem[] = []
  for (const child of node.children) {
    if (!isTag(child) || tagName(child) !== 'li') continue
    const collector = new InlineCollector()
    let paragraphStarted = false
    function collect(nodes: readonly HtmlNode[], style: Style) {
      for (const entry of nodes) {
        if (DomUtils.isText(entry)) {
          collector.appendText(entry.data, style)
          continue
        }
        if (!isTag(entry)) continue
        const tag = tagName(entry)
        if (tag === 'ul' || tag === 'ol') continue
        if (tag === 'p' || tag === 'div') {
          if (paragraphStarted) collector.appendBreak(style)
          paragraphStarted = true
          collect(entry.children, style)
          continue
        }
        if (tag === 'br') {
          collector.appendBreak(style)
          continue
        }
        if (tag === 'rt' || tag === 'rp') continue
        if (tag === 'ruby') {
          const base = new InlineCollector()
          collectRubyBase(entry.children, base, style, context, false)
          const annotation = rubyAnnotation(entry)
          for (const run of base.finish()) collector.appendRubyRun(run, annotation)
          continue
        }
        if (tag === 'img') {
          const alt = entry.attribs.alt?.trim()
          if (alt) collector.appendText(alt, style)
          continue
        }
        if (tag === 'figure') {
          const image = entry.children.find((candidate): candidate is HtmlElement =>
            isTag(candidate) && tagName(candidate) === 'img')
          const alt = image?.attribs.alt?.trim()
          if (alt) collector.appendText(alt, style)
          continue
        }
        collect(entry.children, styleFor(tag, style, entry))
      }
    }
    collect(child.children, emptyStyle)
    const runs = collector.finish()
    if (runs.length) items.push({ level, runs })
    for (const nested of child.children) {
      if (isTag(nested) && (tagName(nested) === 'ul' || tagName(nested) === 'ol')) {
        items.push(...listItems(nested, level + 1, context))
      }
    }
  }
  return items
}

function listBlock(node: HtmlElement, level: number, context: Context): DraftBlock {
  return {
    type: 'list',
    ordered: tagName(node) === 'ol',
    start: Math.max(1, Number(node.attribs.start) || 1),
    items: listItems(node, level, context),
  }
}

function spanAttribute(value: string | undefined) {
  if (!value) return undefined
  const span = Number(value)
  return Number.isInteger(span) && span > 1 ? Math.min(span, 12) : undefined
}

/**
 * Tables stay semantic: rows of cells that each carry inline runs. The native renderer draws them
 * in an attachment view so the body keeps its TextKit 2 layout, and the WebView keeps its own
 * scrolling table treatment. `<caption>` becomes the block's title.
 */
function tableBlock(node: HtmlElement, context: Context): DraftBlock | undefined {
  const captionNode = node.children.find((child): child is HtmlElement =>
    isTag(child) && tagName(child) === 'caption')
  const caption = captionNode ? inlineRuns(captionNode.children, context) : []
  const rows: DraftRow[] = []
  const collectRows = (nodes: readonly HtmlNode[]) => {
    for (const child of nodes) {
      if (!isTag(child)) continue
      const tag = tagName(child)
      if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
        collectRows(child.children)
        continue
      }
      if (tag !== 'tr') continue
      const cells: DraftCell[] = []
      for (const candidate of child.children) {
        if (!isTag(candidate)) continue
        const cellTag = tagName(candidate)
        if (cellTag !== 'td' && cellTag !== 'th') continue
        const colSpan = spanAttribute(candidate.attribs.colspan)
        const rowSpan = spanAttribute(candidate.attribs.rowspan)
        cells.push({
          runs: inlineRuns(candidate.children, context),
          ...(cellTag === 'th' ? { header: true } : {}),
          ...(colSpan ? { colSpan } : {}),
          ...(rowSpan ? { rowSpan } : {}),
        })
      }
      if (cells.length) rows.push({ cells })
    }
  }
  collectRows(node.children)
  if (!rows.length) return undefined
  return { type: 'table', rows, ...(caption.length ? { caption } : {}) }
}

function quoteParagraphs(node: HtmlElement, context: Context): DraftRun[][] {
  const paragraphs: DraftRun[][] = []
  let collector = new InlineCollector()
  const flush = () => {
    const runs = collector.finish()
    if (runs.length) paragraphs.push(runs)
    collector = new InlineCollector()
  }
  for (const child of node.children) {
    if (DomUtils.isText(child)) {
      collector.appendText(child.data, emptyStyle)
      continue
    }
    if (!isTag(child)) continue
    const tag = tagName(child)
    if (tag === 'p' || tag === 'div') {
      flush()
      const runs = inlineRuns(child.children, context)
      if (runs.length) paragraphs.push(runs)
    } else if (tag === 'br') {
      collector.appendBreak(emptyStyle)
    } else if (tag === 'ul' || tag === 'ol') {
      flush()
      const block = listBlock(child, 0, context)
      if (block.type === 'list') for (const item of block.items) {
        if (item.level === 0) paragraphs.push(item.runs)
      }
    } else if (tag === 'img') {
      flush()
      const alt = child.attribs.alt?.trim()
      if (alt) paragraphs.push([{ text: alt }])
    } else {
      collectInline([child], collector, emptyStyle, context)
    }
  }
  flush()
  return paragraphs
}

function paragraphFlow(nodes: readonly HtmlNode[], context: Context): DraftBlock[] {
  const blocks: DraftBlock[] = []
  let collector = new InlineCollector()
  const flush = () => {
    const runs = collector.finish()
    if (runs.length) blocks.push({ type: 'paragraph', runs })
    collector = new InlineCollector()
  }

  for (const node of nodes) {
    if (DomUtils.isText(node)) {
      collector.appendText(node.data, emptyStyle)
      continue
    }
    if (!isTag(node)) continue
    const tag = tagName(node)
    if (tag === 'br') {
      collector.appendBreak(emptyStyle)
      continue
    }
    if (tag === 'img' || tag === 'figure') {
      flush()
      const block = tag === 'figure' ? figureBlock(node, context) : imageBlock(node, undefined, context)
      if (block) blocks.push(block)
      continue
    }
    if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article') {
      flush()
      blocks.push(...paragraphFlow(node.children, context))
      continue
    }
    if (tag === 'ul' || tag === 'ol') {
      flush()
      blocks.push(listBlock(node, 0, context))
      continue
    }
    if (tag === 'blockquote') {
      flush()
      blocks.push({ type: 'quote', paragraphs: quoteParagraphs(node, context) })
      continue
    }
    if (tag === 'pre') {
      flush()
      const text = codeText(node)
      if (text) blocks.push({ type: 'code', text })
      continue
    }
    if (tag === 'hr') {
      flush()
      blocks.push({ type: 'rule' })
      continue
    }
    if (tag === 'table') {
      flush()
      const block = tableBlock(node, context)
      if (block) blocks.push(block)
      continue
    }
    if (tag === 'dl') {
      flush()
      blocks.push(...paragraphFlow(node.children, context))
      continue
    }
    if (tag === 'dd') {
      // Browsers indent descriptions by 40px; the native renderer mirrors that with a
      // hanging indent while keeping the paragraph in the normal reading flow.
      flush()
      const runs = inlineRuns(node.children, context)
      if (runs.length) blocks.push({ type: 'paragraph', runs, indent: 'definition' })
      continue
    }
    if (/^h[1-6]$/.test(tag)) {
      flush()
      const runs = inlineRuns(node.children, context)
      if (runs.length) blocks.push({ type: 'heading', level: tag === 'h1' || tag === 'h2' ? 2 : 3, runs })
      continue
    }
    if (tag === 'figcaption') continue
    if (inlineTags.has(tag) || !blockTags.has(tag)) {
      collectInline([node], collector, emptyStyle, context)
      continue
    }
    flush()
    blocks.push(...paragraphFlow(node.children, context))
  }
  flush()
  return blocks
}

function assignSources(blocks: DraftBlock[]): { blocks: ReaderBlock[]; text: string } {
  const parts: string[] = []
  let offset = 0
  let wroteUnit = false

  const separator = () => {
    if (!wroteUnit) return
    parts.push('\n')
    offset += 1
  }
  const appendRuns = (runs: DraftRun[]) => {
    for (const run of runs) {
      if (!run.text) continue
      ;(run as ReaderRun).source = offset
      offset += run.text.length
      parts.push(run.text)
    }
  }
  const unit = (runs: DraftRun[] | undefined) => {
    if (!runs?.length || runs.every((run) => !run.text)) return
    separator()
    appendRuns(runs)
    wroteUnit = true
  }

  const output: ReaderBlock[] = []
  for (const block of blocks) {
    switch (block.type) {
      case 'paragraph':
      case 'heading':
      case 'quote':
      case 'list':
      case 'image':
        if (block.type === 'paragraph' || block.type === 'heading') unit(block.runs)
        else if (block.type === 'quote') for (const paragraph of block.paragraphs) unit(paragraph)
        else if (block.type === 'list') for (const item of block.items) unit(item.runs)
        else unit(block.caption)
        output.push(block as ReaderBlock)
        break
      case 'table': {
        // The native table is one attachment with no selectable text, but keeping the cell text
        // in the document preserves the reading order for offsets, anchors and progress.
        unit(block.caption)
        for (const row of block.rows) {
          for (const cell of row.cells) unit(cell.runs)
        }
        output.push(block as ReaderBlock)
        break
      }
      case 'code': {
        if (!block.text) break
        separator()
        const source = offset
        offset += block.text.length
        parts.push(block.text)
        wroteUnit = true
        output.push({ type: 'code', text: block.text, source })
        break
      }
      case 'rule':
        output.push(block)
        break
    }
  }
  return { blocks: output, text: parts.join('') }
}

export function readerDocumentFromHtml(html: string, options: ReaderDocumentOptions = {}): ReaderDocumentResult {
  if (!html.trim()) return {}
  const context: Context = { imageSource: options.imageSource }
  const root = parseDocument(html)
  const blocks = paragraphFlow(root.children, context)
  if (!blocks.length) return {}
  const assigned = assignSources(blocks)
  if (!assigned.text.trim()) return {}
  return {
    document: { version: 1, text: assigned.text, blocks: assigned.blocks },
  }
}
