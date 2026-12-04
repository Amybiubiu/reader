import { DomUtils, parseDocument } from 'htmlparser2'

export function isEnglishArticle(language?: string) {
  return language === 'english' || /^en(?:[-_]|$)/i.test(language ?? '')
}

export function extractEnglishSummary(text?: string, sanitizedHtml?: string) {
  const document = sanitizedHtml ? parseDocument(sanitizedHtml) : undefined
  const paragraphs = document ? DomUtils.findAll((node) => node.name === 'p', document.children)
    .map((paragraph) => DomUtils.innerText(paragraph)) : []
  const source = paragraphs.length ? paragraphs
    : document ? [DomUtils.innerText(document)] : (text ?? '').split(/\r?\n{2,}/)
  const words = source.map((paragraph) => paragraph.trim().split(/\s+/).filter(Boolean)).filter((line) => line.length)
  const total = words.reduce((count, paragraph) => count + paragraph.length, 0)
  let remaining = Math.min(95, Math.max(18, Math.ceil(total / 2)))
  const lead = []
  for (const paragraph of words.slice(0, 2)) {
    if (!remaining) break
    if (paragraph.length > remaining) {
      let sentenceEnd = remaining
      while (sentenceEnd > 0 && !/[.!?]["'”’)]*$/.test(paragraph[sentenceEnd - 1])) sentenceEnd--
      if (sentenceEnd > 0) lead.push(paragraph.slice(0, sentenceEnd).join(' '))
      else if (!lead.length) lead.push(paragraph.slice(0, remaining).join(' ') + '…')
      break
    }
    lead.push(paragraph.join(' '))
    remaining = Math.max(0, remaining - paragraph.length)
  }
  return lead.join('\n\n')
}
