// Shared by rich and plain article WebViews. DOM text offsets are UTF-16 positions.
export const articleWordWebScript = String.raw`
  const wordPattern = /^[A-Za-z]+(?:['’‑-][A-Za-z]+)*$/;
  const wordTokens = /[\p{L}\p{M}]+(?:['’‑-][\p{L}\p{M}]+)*/gu;
  const normalizeWord = (text) => text.normalize('NFC').toLowerCase().replace(/’/g, "'");
  let savedMarks = [];
  const savedMarkSpans = new WeakMap();
  const unwrap = (mark) => {
    const parent = mark.parentNode;
    mark.replaceWith(...mark.childNodes);
    parent?.normalize();
  };
  const excerptSpans = (text, excerpts) => {
    const spans = [];
    for (const excerpt of excerpts) {
      for (let from = 0, index; (index = text.indexOf(excerpt, from)) !== -1; from = index + excerpt.length) {
        if (!spans.some(([start, end]) => index < end && index + excerpt.length > start)) {
          spans.push([index, index + excerpt.length]);
        }
      }
    }
    return spans;
  };
  window.setReaderSavedWords = (words) => {
    for (const mark of savedMarks) unwrap(mark);
    savedMarks = [];
    const saved = new Set(words.filter(Boolean));
    if (saved.size) {
      const ranges = [];
      const excerpts = [...saved].filter((word) => !wordPattern.test(word)).sort((a, b) => b.length - a.length);
      const raw = excerpts.length ? main.textContent : '';
      const normalizedArticle = raw.toLowerCase().replace(/’/g, "'");
      const articleSpans = normalizedArticle.length === raw.length ? excerptSpans(normalizedArticle, excerpts) : undefined;
      const nodes = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      let offset = 0;
      for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
        const nodeStart = offset;
        offset += node.length;
        const normalized = node.data.toLowerCase().replace(/’/g, "'");
        if (normalized.length !== node.length) continue;
        const excerptsAtNode = articleSpans ?? excerptSpans(normalized, excerpts)
          .map(([start, end]) => [nodeStart + start, nodeStart + end]);
        const spans = excerptsAtNode.filter(([start, end]) => start < offset && end > nodeStart)
          .map(([sourceStart, sourceEnd]) => ({
            start: Math.max(0, sourceStart - nodeStart), end: Math.min(node.length, sourceEnd - nodeStart),
            sourceStart, sourceEnd,
          }));
        for (const match of node.data.matchAll(wordTokens)) {
          const start = match.index;
          const end = match.index + match[0].length;
          if (saved.has(normalizeWord(match[0])) && !spans.some((span) => start < span.end && end > span.start)) {
            spans.push({ start, end, sourceStart: nodeStart + start, sourceEnd: nodeStart + end });
          }
        }
        for (const { start, end, sourceStart, sourceEnd } of spans.sort((a, b) => a.start - b.start)) {
          if (end > node.length) continue;
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, end);
          ranges.push({ range, sourceStart, sourceEnd });
        }
      }
      for (const { range, sourceStart, sourceEnd } of ranges.reverse()) {
        const mark = document.createElement('mark');
        mark.className = 'reed-saved-word';
        range.surroundContents(mark);
        savedMarkSpans.set(mark, [sourceStart, sourceEnd]);
        savedMarks.push(mark);
      }
    }
  };

  let sourceWord;
  let lastSourceOffset;
  const locateReaderRange = (startOffset, endOffset) => {
    const nodes = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    let cursor = 0;
    let start;
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      const next = cursor + node.length;
      if (!start && cursor <= startOffset && startOffset < next) {
        start = [node, startOffset - cursor];
      }
      if (start && endOffset <= next) {
        const range = document.createRange();
        range.setStart(...start);
        range.setEnd(node, endOffset - cursor);
        return range;
      }
      cursor = next;
    }
  };
  const reportWordAnchor = () => {
    if (!canReport || !sourceWord) return;
    const range = locateReaderRange(sourceWord.character, sourceWord.character + sourceWord.word.length);
    if (!range || normalizeWord(range.toString()) !== normalizeWord(sourceWord.word)) return;
    const rect = range.getClientRects()[0];
    if (!rect) return;
    const offset = Math.max(0, rect.top - main.getBoundingClientRect().top);
    if (offset !== lastSourceOffset) {
      lastSourceOffset = offset;
      send('wordAnchorOffset', offset);
    }
  };
  window.setReaderWordAnchor = (anchor) => {
    sourceWord = anchor;
    lastSourceOffset = undefined;
    reportWordAnchor();
  };

  const hitForRange = (range) => {
    if (!main.contains(range.startContainer) || !main.contains(range.endContainer)) return;
    const raw = range.toString();
    const text = raw.trim();
    const rect = range.getClientRects()[0];
    if (text.length > vocabularySelectionLimit || !/[\p{L}\p{N}]/u.test(text) || !rect) return;
    const preceding = document.createRange();
    preceding.selectNodeContents(main);
    preceding.setEnd(range.startContainer, range.startOffset);
    const character = preceding.toString().length + raw.length - raw.trimStart().length;
    const blockTag = 'p,li,blockquote,pre,h1,h2,h3,h4,h5,h6,figcaption,td,th';
    const firstBlock = range.startContainer.parentElement?.closest(blockTag) ?? main;
    const lastBlock = range.endContainer.parentElement?.closest(blockTag) ?? main;
    const contextRange = document.createRange();
    contextRange.setStart(firstBlock, 0);
    contextRange.setEnd(lastBlock, lastBlock.childNodes.length);
    preceding.setEnd(firstBlock, 0);
    const blockStart = preceding.toString().length;
    const within = character - blockStart;
    const windowStart = Math.max(0, within - vocabularyContextPadding);
    // Source HTML often wraps a single sentence onto multiple lines.
    const contextText = contextRange.toString().slice(windowStart, within + text.length + vocabularyContextPadding)
      .replace(/\r/g, ' ').replace(/\n/g, '\u2028');
    return { word: text, character, offsetY: Math.max(0, rect.top - main.getBoundingClientRect().top),
      context: { text: contextText, character: blockStart + windowStart } };
  };
  const lookupSavedMark = (target) => {
    const span = savedMarkSpans.get(target.closest('mark.reed-saved-word'));
    if (!span) return false;
    const range = locateReaderRange(...span);
    const hit = range && hitForRange(range);
    if (!hit) return false;
    send('vocabularyLookup', hit);
    return true;
  };

  if (lookupEnabled) {
    let lastSelection;
    let lastHit;
    let collapsedAt = 0;
    const readSelection = () => {
      const selection = getSelection();
      if (selection?.rangeCount === 1 && !selection.isCollapsed) return hitForRange(selection.getRangeAt(0));
    };
    document.addEventListener('selectionchange', () => {
      const hit = readSelection();
      if (systemVocabularyMenu) {
        if (hit || !getSelection()?.isCollapsed) {
          lastHit = hit;
          collapsedAt = 0;
        } else if (!collapsedAt) {
          collapsedAt = Date.now();
        }
        return;
      }
      const key = hit ? JSON.stringify(hit) : null;
      if (key !== lastSelection) {
        lastSelection = key;
        send('vocabularySelection', hit ?? null);
      }
    });
    if (systemVocabularyMenu) {
      window.reedLookUpSelection = () => {
        // WebKit can dismiss the selection just before it dispatches the menu action.
        const hit = readSelection() ?? (getSelection()?.isCollapsed && Date.now() - collapsedAt < 500 ? lastHit : undefined);
        if (!hit) return;
        lastHit = undefined;
        getSelection()?.removeAllRanges();
        send('vocabularyLookup', hit);
      };
    }
  }
`
