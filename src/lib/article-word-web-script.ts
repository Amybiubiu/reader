// Shared by rich and plain article WebViews. DOM text offsets are UTF-16 positions.
export const articleWordWebScript = String.raw`
  const wordPattern = /^[\p{L}\p{M}]+(?:['’‑-][\p{L}\p{M}]+)*$/u;
  const normalizeWord = (text) => text.normalize('NFC').toLowerCase().replace(/’/g, "'");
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
    if (globalThis.CSS?.highlights && typeof Highlight === 'function') {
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
  const publishSelection = (range) => {
    if (!main.contains(range.startContainer) || !main.contains(range.endContainer)) return;
    const word = range.toString();
    if (word.length > 80 || !wordPattern.test(word)) { clearWordSelection(); return; }
    const rect = range.getClientRects()[0];
    if (!rect) return;
    const preceding = document.createRange();
    preceding.selectNodeContents(main);
    preceding.setEnd(range.startContainer, range.startOffset);
    reportedSelection = true;
    send('wordSelection', {
      word, character: preceding.toString().length,
      offsetY: Math.max(0, rect.top - main.getBoundingClientRect().top),
      lineBottom: Math.max(0, rect.bottom - main.getBoundingClientRect().top),
    });
  };
  if (lookupEnabled) {
    document.addEventListener('selectionchange', () => {
      const selection = window.getSelection();
      if (selection?.rangeCount && !selection.isCollapsed) publishSelection(selection.getRangeAt(0));
    });
    main.addEventListener('pointerdown', clearWordSelection, {passive:true});
  }
`
