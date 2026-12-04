import { DomUtils, parseDocument } from 'htmlparser2'

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const articlesTags = new Set([
  'article', 'section', 'div', 'span', 'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'sub', 'sup', 'mark', 'abbr', 'ruby', 'rt', 'rp',
  'a', 'blockquote', 'pre', 'code', 'ol', 'ul', 'li', 'dl', 'dt', 'dd', 'img', 'figure', 'figcaption',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
])
const discard = new Set(['script', 'style', 'iframe', 'video', 'audio', 'object', 'embed', 'canvas', 'form', 'input', 'button',
  'select', 'textarea', 'svg', 'math', 'noscript', 'template'])
const voidTags = new Set(['br', 'hr', 'img'])
const figureForbiddenParents = new Set(['li', 'ul', 'ol', 'blockquote', 'table', 'thead', 'tbody', 'tfoot',
  'tr', 'th', 'td', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'code', 'a', 'figure'])
const captionTags = new Set(['a', 'strong', 'em', 'br'])
type HtmlNode = ReturnType<typeof parseDocument>['children'][number]
type ElementNode = NonNullable<ReturnType<typeof DomUtils.findOne>>

export function looksLikeArticleHtml(value?: string | null) {
  return !!value && /<\/?[a-z][^>]*>/i.test(value)
}

export function escapeArticleHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => entities[character])
}

export function readerUrl(value: unknown, base?: string) {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const url = new URL(value, base)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
  } catch {}
}

export function prepareArticleBody(html: string, base: string, allowImages: boolean) {
  const images = new Set<string>()
  let hasText = false

  function imageSource(node: ElementNode) {
    const { src, width, height } = node.attribs
    const tooSmall = [width, height].some((dimension) => {
      const match = dimension?.match(/^\s*(\d{1,5})(?:px)?\s*$/i)
      return !!match && Number(match[1]) < 120
    })
    return tooSmall ? undefined : readerUrl(src, base)
  }

  function editorialFigureImage(figure: ElementNode) {
    if (!allowImages) return
    for (let parent = figure.parent; parent && DomUtils.isTag(parent); parent = parent.parent) {
      if (figureForbiddenParents.has(parent.name)) return
    }
    if (figure.children.some((child) => DomUtils.isText(child) && child.data.trim())) return
    let image: ElementNode | undefined
    let caption = false
    for (const child of figure.children) {
      if (!DomUtils.isTag(child)) continue
      if (child.name === 'figcaption') {
        if (caption || DomUtils.findOne((node) => !captionTags.has(node.name), child.children)) return
        caption = true
        continue
      }
      if (image) return
      if (child.name === 'img') image = child
      else if (child.name === 'a') {
        const elements = child.children.filter(DomUtils.isTag)
        const linked = elements[0]
        if (elements.length !== 1 || linked.name !== 'img'
          || child.children.some((node) => DomUtils.isText(node) && node.data.trim())) return
        const href = readerUrl(child.attribs.href, base)
        const src = imageSource(linked)
        if (!href || !src || new URL(href).hostname !== new URL(src).hostname) return
        image = linked
      } else return
    }
    return image && imageSource(image) ? image : undefined
  }

  function render(node: HtmlNode, editorialImage?: ElementNode): string {
    if (DomUtils.isText(node)) {
      if (node.data.trim()) hasText = true
      return escapeArticleHtml(node.data)
    }
    if (!DomUtils.isTag(node) || discard.has(node.name)) return ''
    const tag = node.name
    const attributes = node.attribs
    if (tag === 'figure') {
      editorialImage = editorialFigureImage(node)
      if (!editorialImage) return ''
    }
    if (tag === 'figcaption' && !editorialImage) return ''
    if (tag === 'img') {
      if (node !== editorialImage) return ''
      const src = imageSource(node)
      if (!src) return ''
      images.add(src)
      const numericDimensions = ['width', 'height'].filter((key) => /^\d{1,5}$/.test(attributes[key] || ''))
        .map((key) => ' ' + key + '="' + attributes[key] + '"').join('')
      return '<img src="' + escapeArticleHtml(src) + '" alt="' + escapeArticleHtml(attributes.alt?.trim().slice(0, 500) || '') + '"' + numericDimensions + '>'
    }
    const caption = tag === 'table' ? node.children.find((child) => DomUtils.isTag(child) && child.name === 'caption') : undefined
    const content = node.children.filter((child) => child !== caption).map((child) => render(child, editorialImage)).join('')
    if (!articlesTags.has(tag)) return content
    const href = tag === 'a' ? readerUrl(attributes.href, base) : undefined
    const numericKeys = tag === 'ol' ? ['start'] : tag === 'li' ? ['value'] : tag === 'th' || tag === 'td' ? ['rowspan', 'colspan'] : []
    const numeric = numericKeys.filter((key) => /^\d{1,4}$/.test(attributes[key] || ''))
      .map((key) => ' ' + key + '="' + attributes[key] + '"').join('')
    const open = '<' + tag + (href ? ' href="' + escapeArticleHtml(href) + '"' : '') + numeric + '>'
    if (voidTags.has(tag)) return open
    const element = open + content + '</' + tag + '>'
    if (tag !== 'table') return element
    const title = caption && DomUtils.isTag(caption) ? caption.children.map((child) => render(child)).join('') : ''
    const name = caption ? escapeArticleHtml(DomUtils.textContent(caption).trim()) : ''
    return '<div class="article-table-block">' + (title ? '<div class="article-table-title">' + title + '</div>' : '')
      + '<div class="article-table" tabindex="0"' + (name ? ' aria-label="' + name + '"' : '') + '>' + element + '</div></div>'
  }

  const document = parseDocument(html)
  const body = document.children.map((node) => render(node)).join('').trim()
  return { html: hasText || images.size ? body : '', images: [...images] }
}
