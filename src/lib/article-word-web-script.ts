// Shared by rich and plain article WebViews. DOM text offsets are UTF-16 positions.
export const articleWordWebScript = String.raw`
  const wordPattern = /^[A-Za-z]+(?:['’‑-][A-Za-z]+)*$/;
  const wordTokens = /[\p{L}\p{M}]+(?:['’‑-][\p{L}\p{M}]+)*/gu;
  const normalizeWord = (text) => text.normalize('NFC').toLowerCase().replace(/’/g, "'");
  let savedMarks = [];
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
        const spans = articleSpans ? articleSpans
          .filter(([start, end]) => start < offset && end > nodeStart)
          .map(([start, end]) => [Math.max(0, start - nodeStart), Math.min(node.length, end - nodeStart)])
          : excerptSpans(normalized, excerpts);
        for (const match of node.data.matchAll(wordTokens)) {
          const end = match.index + match[0].length;
          if (saved.has(normalizeWord(match[0])) && !spans.some(([start, stop]) => match.index < stop && end > start)) {
            spans.push([match.index, end]);
          }
        }
        for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
          if (end > node.length) continue;
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, end);
          ranges.push(range);
        }
      }
      for (const range of ranges.reverse()) {
        const mark = document.createElement('mark');
        mark.className = 'reed-saved-word';
        range.surroundContents(mark);
        savedMarks.push(mark);
      }
    }
  };

  let sourceWord;
  let lastSourceOffset;
  const locateWord = (word) => {
    if (!word) return;
    const nodes = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    let cursor = 0;
    let start;
    const end = word.character + word.word.length;
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      const next = cursor + node.length;
      if (!start && cursor <= word.character && word.character < next) {
        start = [node, word.character - cursor];
      }
      if (start && end <= next) {
        const range = document.createRange();
        range.setStart(...start);
        range.setEnd(node, end - cursor);
        if (normalizeWord(range.toString()) === normalizeWord(word.word)) return range;
        return;
      }
      cursor = next;
    }
  };
  const reportWordAnchor = () => {
    if (!canReport) return;
    const rect = locateWord(sourceWord)?.getClientRects()[0];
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

  if (lookupEnabled) {
    let lastSelection;
    let lastHit;
    let collapsedAt = 0;
    const readSelection = () => {
      const selection = getSelection();
      if (selection?.rangeCount === 1 && !selection.isCollapsed) {
        const range = selection.getRangeAt(0);
        const raw = range.toString();
        const text = raw.trim();
        const rect = range.getClientRects()[0];
        if (main.contains(range.startContainer) && main.contains(range.endContainer) &&
            text.length <= vocabularySelectionLimit && /[\p{L}\p{N}]/u.test(text) && rect) {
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
          const windowStart = Math.max(0, within - 1200);
          const contextText = contextRange.toString().slice(windowStart, within + text.length + 1200);
          return { word: text, character, offsetY: Math.max(0, rect.top - main.getBoundingClientRect().top),
            context: { text: contextText, character: blockStart + windowStart } };
        }
      }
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
