// Shared by rich and plain article WebViews. DOM text offsets are UTF-16 positions.
export const articleWordWebScript = String.raw`
  const wordPattern = /^[\p{L}\p{M}]+(?:['’‑-][\p{L}\p{M}]+)*$/u;
  const wordTokens = /[\p{L}\p{M}]+(?:['’‑-][\p{L}\p{M}]+)*/gu;
  const normalizeWord = (text) => text.normalize('NFC').toLowerCase().replace(/’/g, "'");
  let savedMarks = [];
  window.setReaderSavedWords = (words) => {
    for (const mark of savedMarks) {
      const parent = mark.parentNode;
      mark.replaceWith(...mark.childNodes);
      parent?.normalize();
    }
    savedMarks = [];
    const saved = new Set(words);
    if (saved.size) {
      const ranges = [];
      const nodes = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
        for (const match of node.data.matchAll(wordTokens)) {
          if (!saved.has(normalizeWord(match[0]))) continue;
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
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
    const rect = locateSourceWord()?.getClientRects()[0];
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

  const wordHit = (range) => {
    const word = range.toString();
    if (word.length > 80 || !wordPattern.test(word)) return;
    const rect = range.getClientRects()[0];
    if (!rect) return;
    const preceding = document.createRange();
    preceding.selectNodeContents(main);
    preceding.setEnd(range.startContainer, range.startOffset);
    return { word, character: preceding.toString().length, offsetY: Math.max(0, rect.top - main.getBoundingClientRect().top) };
  };
  const containsPoint = (range, x, y) => [...range.getClientRects()].some((rect) =>
    x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
  const hitInText = (node, x, y, offset) => {
    const range = document.createRange();
    for (const match of node.data.matchAll(wordTokens)) {
      if (offset !== undefined && (offset < match.index || offset > match.index + match[0].length)) continue;
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      if (containsPoint(range, x, y)) return wordHit(range);
    }
  };
  const hitAt = (target, x, y) => {
    const position = document.caretPositionFromPoint?.(x, y);
    const caret = position ? undefined : document.caretRangeFromPoint?.(x, y);
    const node = position?.offsetNode ?? caret?.startContainer;
    if (node?.nodeType === Node.TEXT_NODE && main.contains(node)) {
      const hit = hitInText(node, x, y, position?.offset ?? caret?.startOffset);
      if (hit) return hit;
    }
    // WebKit can return an element instead of a caret in non-selectable text.
    if (target === main) return;
    const bounds = document.createRange();
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      bounds.selectNodeContents(text);
      if (!containsPoint(bounds, x, y)) continue;
      const hit = hitInText(text, x, y);
      if (hit) return hit;
    }
  };
  if (lookupEnabled) {
    let touch;
    let savedTap;
    let openedOnPress = false;
    const interactive = 'img,button,[role="button"],pre,code';
    const cancelPress = () => {
      clearTimeout(touch?.timer);
      touch = undefined;
    };
    main.addEventListener('pointerdown', (event) => {
      cancelPress();
      clearTimeout(savedTap);
      openedOnPress = false;
      if (!event.isPrimary || event.button !== 0 || event.target.closest(interactive)) return;
      const { clientX: x, clientY: y, pointerId: id } = event;
      const hit = hitAt(event.target, x, y);
      if (!hit) return;
      touch = { id, x, y, timer: setTimeout(() => {
        openedOnPress = true;
        getSelection()?.removeAllRanges();
        send('lookupWord', hit);
      }, 450) };
    }, {passive: true});
    main.addEventListener('pointermove', (event) => {
      if (touch?.id === event.pointerId && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 10) cancelPress();
    }, {passive: true});
    addEventListener('pointerup', cancelPress, {passive: true});
    addEventListener('pointercancel', cancelPress, {passive: true});
    main.addEventListener('contextmenu', (event) => {
      if ((touch || openedOnPress) && !event.target.closest(interactive)) event.preventDefault();
    });
    main.addEventListener('click', (event) => {
      if (openedOnPress) {
        openedOnPress = false;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (event.detail > 1 || event.target.closest('a,' + interactive) || !event.target.closest('mark.reed-saved-word')) return;
      const hit = hitAt(event.target, event.clientX, event.clientY);
      if (hit) savedTap = setTimeout(() => send('lookupWord', hit), 350);
    }, true);
  }
`
