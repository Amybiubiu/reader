import { DomUtils, parseDocument } from 'htmlparser2'
import { marked } from 'marked'
import type { WebTranslationDisplay } from './reading-preferences'

type TextBlock = { tag: string; text: string }
export type TranslationBlock = { tag: string; original: string; translated: string }

const textTags = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'td', 'th', 'figcaption', 'dt', 'dd'])

function readTextBlocks(markdown: string): TextBlock[] | undefined {
  if (!markdown || markdown.length > 160_000) return
  const html = marked.parse(markdown, { async: false })
  const candidates = DomUtils.findAll((node) => textTags.has(node.name), parseDocument(html).children)
  const blocks: TextBlock[] = []
  for (const element of candidates) {
    // A loose list item can contain a paragraph. Translate that paragraph only once.
    if (DomUtils.findOne((node) => textTags.has(node.name), element.children)) continue
    const text = DomUtils.textContent(element).normalize('NFC').replace(/\s+/gu, ' ').trim()
    if (!text) continue
    if (blocks.length >= 160) return
    blocks.push({ tag: element.name.toUpperCase(), text })
  }
  return blocks.length ? blocks : undefined
}

export function alignPageTranslation(original: string, translated: string): TranslationBlock[] | undefined {
  const source = readTextBlocks(original)
  const target = readTextBlocks(translated)
  if (!source?.length || !target || source.length !== target.length
    || source.some((block, index) => block.tag !== target[index].tag)) return
  return source.map((block, index) => ({ tag: block.tag, original: block.text, translated: target[index].text }))
}

// Keep this as source text so that it can also be injected from Hermes bytecode builds.
const CHANGE_PAGE_TRANSLATION = String.raw`
function ({ id, url, blocks, display }) {
  const stateKey = '__reedInlineTranslation';
  const excluded = 'nav,aside,footer,form,button,dialog,[contenteditable],[inert],[translate="no"],[hidden],[aria-hidden="true"]';
  const textBlocks = 'h1,h2,h3,h4,h5,h6,p,li,td,th,figcaption,dt,dd';
  const normalize = (text) => text.normalize('NFC').replace(/\s+/gu, ' ').trim();
  function documentKey(url) {
    const address = new URL(url);
    address.hash = '';
    return address.href;
  }

  function keepScrollAnchor(entries, change) {
    const anchor = entries.find(({ element }) => {
      if (!element.isConnected) return false;
      const { bottom, top } = element.getBoundingClientRect();
      return bottom > 0 && top < window.innerHeight;
    })?.element;
    const top = anchor?.getBoundingClientRect().top;
    change();
    if (anchor && top !== undefined) window.scrollBy(0, anchor.getBoundingClientRect().top - top);
  }

  function matches() {
    const roots = document.querySelectorAll('article,main,[role="main"]');
    const sourceKeys = blocks.map((block) => block.tag + ':' + block.original);
    if (new Set(sourceKeys).size !== sourceKeys.length) return;
    const keys = new Set(sourceKeys);
    let match;
    for (const root of roots.length ? roots : [document.body]) {
      if (!root || root.closest(excluded)) continue;
      const elements = Array.from(root.querySelectorAll(textBlocks));
      if (elements.length > 600) continue;
      const byText = new Map();
      for (const element of elements) {
        if (element.closest(excluded) || element.querySelector(textBlocks)) continue;
        const key = element.tagName + ':' + normalize(element.textContent || '');
        if (!keys.has(key) || !element.getClientRects().length || getComputedStyle(element).visibility !== 'visible') continue;
        byText.set(key, byText.has(key) ? null : element);
      }
      const entries = sourceKeys.map((key) => byText.get(key));
      if (entries.some((element) => !element)) continue;
      if (match && match.some((element, index) => element !== entries[index])) return;
      match = entries;
    }
    return match;
  }

  function restore(state) {
    if (!state || state.id !== id) return;
    delete window[stateKey];
    if (!state.entries) return;
    keepScrollAnchor(state.entries, () => {
      for (const entry of state.entries) {
        for (const { node, original } of entry.replacedText || []) {
          // Preserve publisher changes made since the translation was applied.
          if (entry.element.contains(node) && node.data === '') node.data = original;
        }
        entry.translation?.remove();
      }
    });
  }

  function reply(applied) {
    window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'reed-page-translation', id, applied }));
  }

  if (window.top !== window) return;
  if (!blocks) {
    restore(window[stateKey]);
    return;
  }
  if (documentKey(url) !== documentKey(window.location.href) || window[stateKey]) {
    reply(false);
    return;
  }
  const state = { id };
  window[stateKey] = state;
  function apply() {
    if (window[stateKey] !== state) return;
    let applied = false;
    try {
      const elements = documentKey(url) === documentKey(window.location.href) ? matches() : null;
      if (!elements) return;
      state.entries = elements.map((element, index) => ({ element, text: blocks[index].translated }));
      keepScrollAnchor(state.entries, () => {
        for (const entry of state.entries) {
          const { element, text } = entry;
          const bilingual = display !== 'translation';
          let container = element;
          if (!bilingual) {
            const links = element.querySelectorAll('a[href]');
            const onlyLink = links.length === 1 && normalize(links[0].textContent) === normalize(element.textContent);
            if (onlyLink) container = links[0];
            const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
            entry.replacedText = [];
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (!node.data.trim() || node.parentElement.closest(excluded)
                || (!onlyLink && node.parentElement.closest('a[href]'))) continue;
              entry.replacedText.push({ node, original: node.data });
              node.data = '';
            }
          }
          const translation = document.createElement('span');
          translation.lang = 'zh-Hans';
          translation.dir = 'auto';
          translation.translate = false;
          if (bilingual) {
            translation.style.display = 'block';
            translation.style.marginBlockStart = '0.35em';
          }
          translation.textContent = text;
          entry.translation = translation;
          container.appendChild(translation);
        }
      });
      applied = true;
    } finally {
      if (!applied) restore(state);
      reply(applied);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply, { once: true });
  else apply();
}
`

export function pageTranslationScript(id: number, url?: string, blocks?: TranslationBlock[], display?: WebTranslationDisplay) {
  const payload = JSON.stringify({ id, url, blocks, display }).replace(/\u2028|\u2029/g, (separator) =>
    separator === '\u2028' ? '\\u2028' : '\\u2029')
  return `(${CHANGE_PAGE_TRANSLATION})(${payload}); true;`
}
