// Shared by rich and plain article WebViews. DOM text offsets are UTF-16 positions.
export const articleWordWebScript = String.raw`
  const wordPattern = /^[\p{L}\p{M}]+(?:['’‑-][\p{L}\p{M}]+)*$/u;
  const wordTokens = /[\p{L}\p{M}]+(?:['’‑-][\p{L}\p{M}]+)*/gu;
  const normalizeWord = (text) => text.normalize('NFC').toLowerCase().replace(/’/g, "'");
  let savedRanges = [];
  let savedMarks = [];
  const hasHighlights = globalThis.CSS?.highlights && typeof Highlight === 'function';
  window.setReaderSavedWords = (words) => {
    for (const mark of savedMarks) {
      const parent = mark.parentNode;
      mark.replaceWith(...mark.childNodes);
      parent?.normalize();
    }
    savedMarks = [];
    savedRanges = [];
    const saved = new Set(words);
    if (saved.size) {
      const nodes = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
        for (const match of node.data.matchAll(wordTokens)) {
          if (!saved.has(normalizeWord(match[0]))) continue;
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          savedRanges.push(range);
        }
      }
    }
    if (hasHighlights) {
      CSS.highlights.delete('reed-saved-word');
      if (savedRanges.length) CSS.highlights.set('reed-saved-word', new Highlight(...savedRanges));
    } else {
      for (const range of savedRanges.slice().reverse()) {
        const mark = document.createElement('mark');
        mark.className = 'reed-saved-word';
        range.surroundContents(mark);
        savedMarks.push(mark);
      }
    }
  };

  let sourceWord;
  let lastSourceOffset;
  const locateSourceWord = () => {
    if (!sourceWord) return;
    const nodes = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    let cursor = 0;
    let start;
    const end = sourceWord.character + sourceWord.word.length;
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      const next = cursor + node.length;
      if (!start && cursor <= sourceWord.character && sourceWord.character < next) {
        start = [node, sourceWord.character - cursor];
      }
      if (start && end <= next) {
        const range = document.createRange();
        range.setStart(...start);
        range.setEnd(node, end - cursor);
        if (normalizeWord(range.toString()) === normalizeWord(sourceWord.word)) return range;
        return;
      }
      cursor = next;
    }
  };
  const reportWordAnchor = () => {
    if (!canReport) return;
    const range = locateSourceWord();
    if (!range) return;
    if (hasHighlights) {
      CSS.highlights.set('reed-source-word', new Highlight(range));
    }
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
    globalThis.CSS?.highlights?.delete('reed-source-word');
    reportWordAnchor();
  };

  let reportedSelection = false;
  const clearWordSelection = () => {
    if (!reportedSelection) return;
    reportedSelection = false;
    send('wordSelection', null);
  };
  const wordHit = (range) => {
    if (!main.contains(range.startContainer) || !main.contains(range.endContainer)) return;
    const selectedText = range.toString();
    const word = selectedText.trim();
    if (word.length > 80 || !wordPattern.test(word)) return;
    const rect = range.getClientRects()[0];
    if (!rect) return;
    const preceding = document.createRange();
    preceding.selectNodeContents(main);
    preceding.setEnd(range.startContainer, range.startOffset);
    return {
      word, character: preceding.toString().length + selectedText.indexOf(word),
      offsetY: Math.max(0, rect.top - main.getBoundingClientRect().top),
      lineBottom: Math.max(0, rect.bottom - main.getBoundingClientRect().top),
    };
  };
  if (lookupEnabled) {
    let savedTap;
    document.addEventListener('selectionchange', () => {
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return;
      const hit = wordHit(selection.getRangeAt(0));
      if (!hit) { clearWordSelection(); return; }
      reportedSelection = true;
      send('wordSelection', hit);
    });
    main.addEventListener('pointerdown', () => {
      clearTimeout(savedTap);
      clearWordSelection();
    }, {passive:true});
    main.addEventListener('click', (event) => {
      if (!savedRanges.length || event.detail > 1 || event.target.closest('a,img,button,[role="button"]')
        || getSelection()?.isCollapsed === false) return;
      const { clientX: x, clientY: y } = event;
      const caret = document.caretRangeFromPoint?.(x,y);
      const range = caret && savedRanges.find((entry) =>
        entry.isPointInRange(caret.startContainer, caret.startOffset) && [...entry.getClientRects()].some((rect) =>
          x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom));
      const hit = range && wordHit(range);
      if (hit) savedTap = setTimeout(() => send('lookupSavedWord', hit), 350);
    });
  }
`
