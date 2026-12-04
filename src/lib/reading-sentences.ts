import { DomUtils, parseDocument } from 'htmlparser2'
import { escapeArticleHtml } from './article-body'

const segmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : undefined
const abbreviation = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr|etc|vs|e\.g|i\.e)|\b[A-Z])\.$/
const endsWithSentence = /[。！？!?…]+[”’"')）】」』》\]}]*\s*|\.+[”’"')）】」』》\]}]*[ \t]+/gu

function sentenceStarts(text: string) {
  const positions = segmenter
    ? Array.from(segmenter.segment(text), ({ index }) => index).slice(1)
    : Array.from(text.matchAll(endsWithSentence), (match) => match.index + match[0].length)
  return positions.filter((offset) => offset > 0 && offset < text.length
    && !abbreviation.test(text.slice(Math.max(0, offset - 12), offset).trimEnd()))
}

function insertBreaks(text: string, positions: readonly number[], join: string) {
  return [0, ...positions].map((start, index) => text.slice(start, positions[index])).join(join)
}

export function formatReadingSentences(text: string) {
  return text.split(/(\r\n?|\n)/).map((line, index) => index % 2 === 0
    ? insertBreaks(line, sentenceStarts(line), '\n') : line).join('')
}

const readingBlocks = new Set(['p', 'div', 'li', 'blockquote', 'dd'])
const indivisible = new Set(['br', 'img', 'pre', 'code', 'table', 'figure', 'ol', 'ul', 'ruby',
  'article', 'section', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const excludedParents = new Set(['pre', 'table', 'figure'])
type Node = ReturnType<typeof parseDocument>['children'][number]

export function formatReadingHtml(html: string) {
  const document = parseDocument(html)
  let changed = false
  for (const block of DomUtils.findAll((node) => readingBlocks.has(node.name), document.children)) {
    let skip = false
    for (let parent = block.parent; parent && DomUtils.isTag(parent); parent = parent.parent) {
      if (excludedParents.has(parent.name)) { skip = true; break }
    }
    if (skip) continue
    let run: { node: Node; data: string }[] = []
    function flush() {
      const positions = sentenceStarts(run.map(({ data }) => data).join(''))
      let offset = 0
      let index = 0
      for (const { node, data } of run) {
        const end = offset + data.length
        const local: number[] = []
        for (; index < positions.length && positions[index] < end; index++) local.push(positions[index] - offset)
        if (local.length) {
          const segments = [0, ...local].map((start, i) => escapeArticleHtml(data.slice(start, local[i])))
          for (const replacement of parseDocument(segments.join('<br>')).children.slice()) DomUtils.prepend(node, replacement)
          DomUtils.removeElement(node)
          changed = true
        }
        offset = end
      }
      run = []
    }
    function collect(node: Node) {
      if (DomUtils.isText(node)) run.push({ node, data: node.data })
      else if (DomUtils.isTag(node)) {
        if (readingBlocks.has(node.name) || indivisible.has(node.name)) flush()
        else node.children.slice().forEach(collect)
      }
    }
    block.children.slice().forEach(collect)
    flush()
  }
  return changed ? DomUtils.getOuterHTML(document) : html
}
